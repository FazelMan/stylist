'use client';
import {
  VOICE_CONTENT_TYPE,
  VOICE_MAX_SECONDS,
  VOICE_SAMPLE_RATE,
  voiceEndpoints,
} from '@stylist/contracts';
import { api } from './api';

// Recording for voice search (ADR 0086): the browser records, finds the end of the sentence and
// sends one small WAV file. Nothing is recorded before the shopper presses the microphone.

const TICK_MS = 100;
/** [پیکربندی] Silence that ends the recording once something was said. */
const END_SILENCE_MS = 1_300;
/** [پیکربندی] Nothing said for this long ends it too. */
const NO_SPEECH_MS = 6_000;
/** Loudness (RMS) that counts as speech, and how far above the room's own noise it must be. */
const MIN_LEVEL = 0.01;
const OVER_NOISE = 3;

export function canRecord(): boolean {
  return (
    typeof window !== 'undefined' &&
    // Missing on plain http (except localhost) and in old browsers.
    'mediaDevices' in navigator &&
    typeof MediaRecorder !== 'undefined' &&
    typeof OfflineAudioContext !== 'undefined'
  );
}

let status: Promise<boolean> | null = null;
/** Whether the site offers voice search now; asked once per page load. */
export function voiceAvailable(): Promise<boolean> {
  status ??= api
    .call(voiceEndpoints.status)
    .then((s) => s.available)
    .catch(() => false);
  return status;
}

/** Decides when the shopper has finished, from the loudness every TICK_MS. */
export function endOfSpeech(): (rms: number) => boolean {
  let noise = Infinity;
  let spoke = false;
  let quiet = 0;
  let elapsed = 0;
  return (rms) => {
    elapsed += TICK_MS;
    // A muted first block (0) says nothing about the room.
    if (rms > 0) noise = Math.min(noise, rms);
    if (rms >= Math.max(MIN_LEVEL, noise * OVER_NOISE)) {
      spoke = true;
      quiet = 0;
    } else quiet += TICK_MS;
    if (elapsed >= VOICE_MAX_SECONDS * 1000) return true;
    return spoke ? quiet >= END_SILENCE_MS : elapsed >= NO_SPEECH_MS;
  };
}

export function wavOf(samples: Float32Array): Blob {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i));
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, VOICE_SAMPLE_RATE, true);
  view.setUint32(28, VOICE_SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => {
    view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, s)) * 32767), true);
  });
  return new Blob([view], { type: VOICE_CONTENT_TYPE });
}

export interface Recording {
  /** The recording as WAV once it ended; null when cancelled. */
  done: Promise<Blob | null>;
  stop: () => void;
  /** Ends without a result (the page is left). */
  cancel: () => void;
}

/** Starts recording; throws the DOMException of getUserMedia (denied, no microphone). */
export async function record(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 2048;
  context.createMediaStreamSource(stream).connect(analyser);
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  let cancelled = false;
  const block = new Float32Array(analyser.fftSize);
  const ended = endOfSpeech();
  const stop = () => {
    if (recorder.state !== 'inactive') recorder.stop();
  };
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(block);
    if (ended(Math.sqrt(block.reduce((sum, x) => sum + x * x, 0) / block.length))) stop();
  }, TICK_MS);

  const done = new Promise<void>((resolve) => {
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.onstop = () => {
      resolve();
    };
  }).then(async () => {
    clearInterval(timer);
    // Turns the browser's recording sign off before anything else.
    for (const track of stream.getTracks()) track.stop();
    try {
      if (cancelled) return null;
      const audio = await context.decodeAudioData(await new Blob(chunks).arrayBuffer());
      const seconds = Math.min(audio.duration, VOICE_MAX_SECONDS + 0.5);
      const offline = new OfflineAudioContext(
        1,
        Math.max(1, Math.floor(seconds * VOICE_SAMPLE_RATE)),
        VOICE_SAMPLE_RATE,
      );
      const source = offline.createBufferSource();
      source.buffer = audio;
      source.connect(offline.destination);
      source.start();
      return wavOf((await offline.startRendering()).getChannelData(0));
    } finally {
      void context.close();
    }
  });
  recorder.start();
  return {
    done,
    stop,
    cancel: () => {
      cancelled = true;
      stop();
    },
  };
}
