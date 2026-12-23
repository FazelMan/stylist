'use client';
import { type VoiceLanguage, type VoicePartial, voiceEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { api, messageOf } from '../../lib/api';
import { SEARCH_IDEAS, useIdea } from '../../lib/ideas';
import { type Recording, canRecord, record, typeAlong, voiceAvailable } from '../../lib/voice';

type VoiceState =
  | { kind: 'idle' }
  | { kind: 'starting' }
  | { kind: 'listening' }
  | { kind: 'working' }
  | { kind: 'ready' }
  | { kind: 'error'; message: string };

/** One press of the microphone, until its text is final. */
interface Dictation {
  recording: Recording | null;
  /** The search button was pressed meanwhile: search as soon as the text is final. */
  search: boolean;
}

/**
 * The search field of SearchBox, with a changing idea as its placeholder and, where the browser
 * and the site offer it, a microphone (ADR 0086). What is said is written into the field while the
 * shopper speaks; only the search button (or Enter) searches.
 */
export function SearchField({ q }: { q: string }) {
  const [value, setValue] = useState(q);
  const [mic, setMic] = useState(false);
  const [voice, setVoice] = useState<VoiceState>({ kind: 'idle' });
  /** Set while the text comes from the microphone: the results then ask if it was heard right. */
  const [spoken, setSpoken] = useState<VoiceLanguage | null>(null);
  /** What was said does not fit in the field (phones): it is shown in full below. */
  const [cut, setCut] = useState(false);
  const current = useRef<Dictation | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const idea = useIdea(SEARCH_IDEAS, value === '');

  useEffect(() => {
    let left = false;
    if (canRecord()) {
      void voiceAvailable().then((on) => {
        if (!left) setMic(on);
      });
    }
    const form = input.current?.form;
    const onSubmit = (e: SubmitEvent) => {
      const d = current.current;
      // A second press does not wait for the last words.
      if (!d?.recording || d.search) return;
      e.preventDefault();
      d.search = true;
      d.recording.stop();
    };
    form?.addEventListener('submit', onSubmit);
    return () => {
      left = true;
      form?.removeEventListener('submit', onSubmit);
      current.current?.recording?.cancel();
      current.current = null;
    };
  }, []);

  // The newest words stay in sight when the text is longer than the field.
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    setCut(el.scrollWidth > el.clientWidth);
    if (voice.kind !== 'listening') return;
    el.scrollLeft = getComputedStyle(el).direction === 'rtl' ? -el.scrollWidth : el.scrollWidth;
  }, [value, voice.kind]);

  function type(text: string) {
    // Typing takes over from the microphone.
    current.current?.recording?.cancel();
    current.current = null;
    setValue(text);
    if (text === '') setSpoken(null);
    setVoice({ kind: 'idle' });
  }

  async function speak() {
    if (current.current) {
      current.current.recording?.stop();
      return;
    }
    const me: Dictation = { recording: null, search: false };
    current.current = me;
    /** The shopper typed, or went to another page. */
    const over = () => current.current !== me;
    let heard = false;
    const write = (h: VoicePartial) => {
      if (over()) return;
      heard = true;
      setValue(h.text);
      setSpoken(h.language);
    };
    let failure: string | null = null;
    setVoice({ kind: 'starting' });
    try {
      const recording = await record();
      if (over()) {
        recording.cancel();
        return;
      }
      me.recording = recording;
      setVoice({ kind: 'listening' });
      void typeAlong(recording, write);
      const file = await recording.done;
      if (!file || over()) return;
      setVoice({ kind: 'working' });
      write(
        await api.call(voiceEndpoints.search, undefined, {
          file,
          headers: { 'idempotency-key': crypto.randomUUID() },
        }),
      );
    } catch (err) {
      failure = reason(err);
    }
    if (over()) return;
    current.current = null;
    // Words already on screen stay there even when the last reading failed.
    flushSync(() => {
      setVoice(
        failure !== null && !heard ? { kind: 'error', message: failure } : { kind: 'ready' },
      );
    });
    if (me.search && input.current?.value) input.current.form?.requestSubmit();
  }

  const listening = voice.kind === 'listening';
  return (
    <>
      <div className="relative min-w-0 flex-1">
        <input
          ref={input}
          id="discovery-q"
          name="q"
          type="search"
          value={value}
          onChange={(e) => {
            type(e.target.value);
          }}
          placeholder={t('discovery.ideaPrefix', { idea })}
          maxLength={200}
          enterKeyHint="search"
          className={`h-11 w-full rounded-lg border border-gray-300 px-3 text-base focus:border-brand-600 focus:outline-none ${mic ? 'pe-12' : ''}`}
          data-testid="discovery-q"
        />
        {spoken && <input type="hidden" name="voice" value={spoken} />}
        {mic && (
          <button
            type="button"
            onClick={() => void speak()}
            disabled={voice.kind === 'starting' || voice.kind === 'working'}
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
      {cut && ['listening', 'working', 'ready'].includes(voice.kind) && (
        <p
          className="order-last basis-full text-sm font-medium"
          dir="auto"
          aria-hidden
          data-testid="voice-text"
        >
          {value}
        </p>
      )}
      {/* Always in the page, so screen readers announce what appears in it. */}
      <p
        role="status"
        className={`order-last basis-full text-xs ${voice.kind === 'error' ? 'text-red-700' : 'text-gray-600'} ${voice.kind === 'idle' || voice.kind === 'starting' ? 'sr-only' : ''}`}
        data-testid="voice-status"
      >
        {listening && t('discovery.voiceListening')}
        {voice.kind === 'working' && t('discovery.voiceWorking')}
        {voice.kind === 'ready' && t('discovery.voiceReady')}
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
