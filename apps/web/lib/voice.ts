'use client';
import {
  VOICE_CONTENT_TYPE,
  VOICE_MAX_SECONDS,
  VOICE_SAMPLE_RATE,
  type VoicePartial,
  voiceEndpoints,
} from '@stylist/contracts';
import { api } from './api';

// Recording for voice search (ADR 0086): the browser records, the text so far is asked for again and
// again while the shopper speaks, and the whole recording is read once more at the end. Each is one
// small WAV file. Nothing is recorded before the shopper presses the microphone.

/** One block of the recorder (`public/voice-recorder.js`). */
const TICK_MS = 100;
/** [پیکربندی] Silence that ends the recording once something was said: room for a breath. */
const END_SILENCE_MS = 2_500;
/** [پیکربندی] Nothing said for this long ends it too. */
const NO_SPEECH_MS = 6_000;
/** The first quiet blocks after a word still belong to it. */
const WORD_END_MS = 300;
/** Shorter recordings hold no word (the API refuses them). */
const MIN_TICKS = 5;
/** Wait after a text that did not come. */
const RETRY_MS = 1_000;
/** Loudness (RMS) that counts as speech, and how far above the room's own noise it must be. */
const MIN_LEVEL = 0.01;
const OVER_NOISE = 3;

export function canRecord(): boolean {
  return (
    typeof window !== 'undefined' &&
    // Missing on plain http (except localhost) and in old browsers.
    'mediaDevices' in navigator &&
    typeof AudioWorkletNode !== 'undefined' &&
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

/** Follows the loudness of every TICK_MS: is something being said, and has the shopper finished. */
export function speechMeter(): (rms: number) => { speaking: boolean; ended: boolean } {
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
    return {
      speaking: spoke && quiet <= WORD_END_MS,
      ended:
        elapsed >= VOICE_MAX_SECONDS * 1000 ||
        (spoke ? quiet >= END_SILENCE_MS : elapsed >= NO_SPEECH_MS),
    };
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

/** The blocks as one WAV file at the rate the recognizer reads. */
async function wavFrom(blocks: readonly Float32Array[], rate: number): Promise<Blob> {
  const length = blocks.reduce((sum, b) => sum + b.length, 0);
  if (length === 0) return wavOf(new Float32Array(0));
  const audio = new AudioBuffer({ length, sampleRate: rate, numberOfChannels: 1 });
  let at = 0;
  for (const b of blocks) {
    audio.getChannelData(0).set(b, at);
    at += b.length;
  }
  const offline = new OfflineAudioContext(
    1,
    Math.max(1, Math.floor(audio.duration * VOICE_SAMPLE_RATE)),
    VOICE_SAMPLE_RATE,
  );
  const source = offline.createBufferSource();
  source.buffer = audio;
  source.connect(offline.destination);
  source.start();
  return wavOf((await offline.startRendering()).getChannelData(0));
}

export interface Recording {
  /** The whole recording as WAV once it ended; null when cancelled. */
  done: Promise<Blob | null>;
  /** The recording until now; null when nothing was said since the last call. */
  soFar: () => Promise<Blob | null>;
  stop: () => void;
  /** Ends without a result (the page is left, or the shopper types instead). */
  cancel: () => void;
}

/** Starts recording; throws the DOMException of getUserMedia (denied, no microphone). */
export async function record(): Promise<Recording> {
  // Made inside the press of the button: browsers start audio only then.
  const context = new AudioContext();
  let stream: MediaStream | null = null;
  const release = () => {
    // Turns the browser's recording sign off.
    for (const track of stream?.getTracks() ?? []) track.stop();
    void context.close();
  };
  try {
    [stream] = await Promise.all([
      navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      }),
      context.audioWorklet.addModule('/voice-recorder.js'),
    ]);
    await context.resume();
  } catch (err) {
    release();
    throw err;
  }

  const blocks: Float32Array[] = [];
  const meter = speechMeter();
  let unread = false;
  let end: (keep: boolean) => void = () => undefined;
  const ended = new Promise<boolean>((resolve) => {
    end = resolve;
  });
  const recorder = new AudioWorkletNode(context, 'voice-recorder', {
    channelCount: 1,
    channelCountMode: 'explicit',
  });
  recorder.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
    blocks.push(data);
    const now = meter(Math.sqrt(data.reduce((sum, x) => sum + x * x, 0) / data.length));
    unread ||= now.speaking;
    if (now.ended) end(true);
  };
  context.createMediaStreamSource(stream).connect(recorder);
  // Its output stays silent; connected, every browser keeps it running.
  recorder.connect(context.destination);

  return {
    done: ended.then((keep) => {
      recorder.port.onmessage = null;
      release();
      return keep ? wavFrom(blocks, context.sampleRate) : null;
    }),
    soFar: async () => {
      if (!unread || blocks.length < MIN_TICKS) return null;
      unread = false;
      return wavFrom(blocks, context.sampleRate);
    },
    stop: () => {
      end(true);
    },
    cancel: () => {
      end(false);
    },
  };
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Shows the text while the shopper speaks: one request at a time, so a slow connection only makes
 * it less often. It is a preview; whatever fails here, the whole recording is still read at the end.
 */
export async function typeAlong(
  recording: Recording,
  show: (heard: VoicePartial) => void,
): Promise<void> {
  const over = new AbortController();
  const abort = () => {
    over.abort();
  };
  recording.done.then(abort, abort);
  const ended = () => over.signal.aborted;
  while (!ended()) {
    const file = await recording.soFar();
    if (!file) {
      await wait(TICK_MS);
      continue;
    }
    try {
      const heard = await api.call(voiceEndpoints.partial, undefined, {
        file,
        signal: over.signal,
      });
      // The recording may have ended while the answer was on its way.
      if (!ended() && heard.text) show(heard);
    } catch {
      await wait(RETRY_MS);
    }
  }
}
