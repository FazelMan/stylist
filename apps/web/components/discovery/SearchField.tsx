'use client';
import { voiceEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api, messageOf } from '../../lib/api';
import { SEARCH_IDEAS, useIdea } from '../../lib/ideas';
import { type Recording, canRecord, record, voiceAvailable } from '../../lib/voice';

type VoiceState =
  | { kind: 'idle' }
  | { kind: 'listening' }
  | { kind: 'working' }
  | { kind: 'error'; message: string };

/**
 * The search field of SearchBox, with a changing idea as its placeholder and, where the browser
 * and the site offer it, a microphone (ADR 0086). What was said opens as a normal search whose
 * text stays in the field to correct.
 */
export function SearchField({ q }: { q: string }) {
  const [value, setValue] = useState(q);
  const [mic, setMic] = useState(false);
  const [voice, setVoice] = useState<VoiceState>({ kind: 'idle' });
  const recording = useRef<Recording | null>(null);
  const left = useRef(false);
  const router = useRouter();
  const idea = useIdea(SEARCH_IDEAS, value === '');

  useEffect(() => {
    left.current = false;
    if (canRecord()) {
      void voiceAvailable().then((on) => {
        if (!left.current) setMic(on);
      });
    }
    return () => {
      left.current = true;
      recording.current?.cancel();
    };
  }, []);

  /** The shopper went to another page meanwhile. */
  const gone = () => left.current;

  async function speak() {
    if (voice.kind === 'listening') {
      recording.current?.stop();
      return;
    }
    if (voice.kind === 'working') return;
    setVoice({ kind: 'working' });
    try {
      const r = await record();
      recording.current = r;
      if (gone()) {
        r.cancel();
        return;
      }
      setVoice({ kind: 'listening' });
      const file = await r.done;
      recording.current = null;
      if (!file || gone()) return;
      setVoice({ kind: 'working' });
      const heard = await api.call(voiceEndpoints.search, undefined, {
        file,
        headers: { 'idempotency-key': crypto.randomUUID() },
      });
      if (gone()) return;
      setValue(heard.text);
      setVoice({ kind: 'idle' });
      router.push(`/search?${new URLSearchParams({ q: heard.text, voice: heard.language })}`);
    } catch (err) {
      recording.current = null;
      if (!gone()) setVoice({ kind: 'error', message: reason(err) });
    }
  }

  const listening = voice.kind === 'listening';
  return (
    <>
      <div className="relative min-w-0 flex-1">
        <input
          id="discovery-q"
          name="q"
          type="search"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
          }}
          placeholder={t('discovery.ideaPrefix', { idea })}
          maxLength={200}
          enterKeyHint="search"
          className={`h-11 w-full rounded-lg border border-gray-300 px-3 text-base focus:border-brand-600 focus:outline-none ${mic ? 'pe-12' : ''}`}
          data-testid="discovery-q"
        />
        {mic && (
          <button
            type="button"
            onClick={() => void speak()}
            disabled={voice.kind === 'working'}
            aria-pressed={listening}
            aria-label={listening ? t('discovery.voiceStop') : t('discovery.voiceStart')}
            title={listening ? t('discovery.voiceStop') : t('discovery.voiceStart')}
            className={`absolute inset-y-0 end-0 flex w-11 items-center justify-center rounded-lg disabled:opacity-50 ${
              listening
                ? 'bg-brand-600 text-white motion-safe:animate-pulse'
                : 'text-gray-600 hover:text-gray-900'
            }`}
            data-testid="voice-search"
          >
            <svg
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              aria-hidden
            >
              {listening ? (
                <rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" />
              ) : (
                <>
                  <rect x="9" y="3" width="6" height="11" rx="3" />
                  <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
                </>
              )}
            </svg>
          </button>
        )}
      </div>
      {/* Always in the page, so screen readers announce what appears in it. */}
      <p
        role="status"
        className={`order-last basis-full text-xs ${voice.kind === 'error' ? 'text-red-700' : 'text-gray-600'} ${voice.kind === 'idle' ? 'sr-only' : ''}`}
        data-testid="voice-status"
      >
        {listening && t('discovery.voiceListening')}
        {voice.kind === 'working' && t('discovery.voiceWorking')}
        {voice.kind === 'error' && voice.message}
      </p>
    </>
  );
}

/** getUserMedia throws DOMExceptions; everything else carries its own Persian message. */
function reason(err: unknown): string {
  if (err instanceof DOMException) {
    if (err.name === 'NotAllowedError') return t('discovery.voiceDenied');
    if (err.name === 'NotFoundError') return t('discovery.voiceNoMic');
    return t('errors.VOICE_AUDIO_INVALID');
  }
  return messageOf(err);
}
