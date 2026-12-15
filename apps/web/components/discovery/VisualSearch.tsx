'use client';
import {
  ApiError,
  VISUAL_PHOTO_CONTENT_TYPES,
  VISUAL_PHOTO_MAX_BYTES,
  type VisualGarment,
  type VisualResults,
  visualEndpoints,
} from '@stylist/contracts';
import Link from 'next/link';
import { t } from '@stylist/i18n';
import { toFaDigits } from '@stylist/ui';
import { useEffect, useRef, useState } from 'react';
import { api, messageOf } from '../../lib/api';
import { HitCard } from './HitCard';
import { VisualFeedback } from './VisualFeedback';

type Step =
  | { kind: 'pick'; error: string | null }
  | { kind: 'busy'; note: 'uploading' | 'checking' }
  | { kind: 'done'; id: string; garments: VisualGarment[] };

const POLL_MS = 700;
const POLL_LIMIT_MS = 45_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const TOMAN = 10n;

/**
 * Search with a photo (M2.2): upload through a short signed URL, wait for the worker to find the
 * garments, pick one, see the nearest products. The photo itself never leaves this page again:
 * the preview is a local object URL, and the server deletes its copy right after the check.
 */
export function VisualSearch() {
  const [step, setStep] = useState<Step>({ kind: 'pick', error: null });
  const [preview, setPreview] = useState<string | null>(null);
  const [garment, setGarment] = useState(0);
  const [category, setCategory] = useState<string | undefined>(undefined);
  const [maxToman, setMaxToman] = useState('');
  const [results, setResults] = useState<VisualResults | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Answers of an older request (another garment, another photo) are ignored.
  const latest = useRef(0);

  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );

  /** Results of one garment; `cat` undefined = the garment's estimate, '' = any category. */
  async function load(id: string, g: number, cat: string | undefined, max: string) {
    const ticket = ++latest.current;
    setLoading(true);
    setError(null);
    const query: Record<string, string> = { garment: String(g) };
    if (cat !== undefined) query.category = cat;
    const digits = toAscii(max).replace(/\D/g, '');
    if (digits) query.max = String(BigInt(digits) * TOMAN);
    try {
      const r = await api.call(visualEndpoints.results, undefined, { params: { id }, query });
      if (ticket === latest.current) setResults(r);
    } catch (err) {
      if (ticket === latest.current) setError(messageOf(err));
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }

  async function start(file: File) {
    if (!(VISUAL_PHOTO_CONTENT_TYPES as readonly string[]).includes(file.type)) {
      setStep({ kind: 'pick', error: t('discovery.visualBadType') });
      return;
    }
    if (file.size > VISUAL_PHOTO_MAX_BYTES) {
      setStep({ kind: 'pick', error: t('discovery.visualTooLarge') });
      return;
    }
    setPreview(URL.createObjectURL(file));
    setResults(null);
    setGarment(0);
    setCategory(undefined);
    setStep({ kind: 'busy', note: 'uploading' });
    try {
      const signed = await api.call(visualEndpoints.upload, {
        contentType: file.type as (typeof VISUAL_PHOTO_CONTENT_TYPES)[number],
        bytes: file.size,
      });
      const put = await fetch(signed.uploadUrl, {
        method: 'PUT',
        headers: signed.headers,
        body: file,
      });
      if (!put.ok) throw new ApiError('VISUAL_PHOTO_NOT_UPLOADED', '', put.status);
      setStep({ kind: 'busy', note: 'checking' });
      const params = { id: signed.id };
      let v = await api.call(visualEndpoints.submit, undefined, { params });
      const end = Date.now() + POLL_LIMIT_MS;
      while (v.status === 'QUEUED' || v.status === 'RUNNING') {
        if (Date.now() > end) throw new Error('timeout');
        await sleep(POLL_MS);
        v = await api.call(visualEndpoints.get, undefined, { params });
      }
      if (v.status === 'FAILED') {
        setStep({ kind: 'pick', error: v.errorMessage ?? t('errors.VISUAL_SEARCH_FAILED') });
        return;
      }
      setStep({ kind: 'done', id: v.id, garments: v.garments });
      await load(v.id, 0, undefined, maxToman);
    } catch (err) {
      const message =
        err instanceof Error && err.message === 'timeout'
          ? t('discovery.visualTimeout')
          : messageOf(err);
      setStep({ kind: 'pick', error: message });
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-3 px-4">
        <p className="text-sm text-gray-700">{t('discovery.visualIntro')}</p>
        <input
          type="file"
          accept={VISUAL_PHOTO_CONTENT_TYPES.join(',')}
          className="sr-only"
          id="visual-file"
          data-testid="visual-file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void start(f);
          }}
        />
        <label
          htmlFor="visual-file"
          className="flex h-11 cursor-pointer items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700"
        >
          {step.kind === 'done' ? t('discovery.visualAgain') : t('discovery.visualPick')}
        </label>
        <p className="text-xs text-gray-500">{t('discovery.visualPrivacy')}</p>
        {step.kind === 'pick' && step.error ? (
          <p role="alert" className="text-sm text-red-700">
            {step.error}
          </p>
        ) : null}
        {step.kind === 'busy' ? (
          <p role="status" className="text-sm text-gray-700" data-testid="visual-busy">
            {step.note === 'uploading'
              ? t('discovery.visualUploading')
              : t('discovery.visualChecking')}
          </p>
        ) : null}
      </section>

      {preview && step.kind !== 'pick' ? (
        <div className="relative mx-4 w-40 self-start overflow-hidden rounded-lg bg-gray-100">
          {/* eslint-disable-next-line @next/next/no-img-element -- local object URL, never uploaded again */}
          <img src={preview} alt="" className="block w-full" />
          {step.kind === 'done'
            ? step.garments.map((g) => (
                <span
                  key={g.index}
                  aria-hidden
                  className={`absolute border-2 ${g.index === garment ? 'border-brand-600' : 'border-white/70'}`}
                  style={{
                    left: `${g.box[0] * 100}%`,
                    top: `${g.box[1] * 100}%`,
                    width: `${(g.box[2] - g.box[0]) * 100}%`,
                    height: `${(g.box[3] - g.box[1]) * 100}%`,
                  }}
                />
              ))
            : null}
        </div>
      ) : null}

      {step.kind === 'done' ? (
        <section className="flex flex-col gap-3">
          {step.garments.length > 1 ? (
            <div className="flex flex-col gap-2 px-4">
              <p className="text-sm font-medium">{t('discovery.visualGarments')}</p>
              <div className="flex flex-wrap gap-2" data-testid="visual-garments">
                {step.garments.map((g) => (
                  <button
                    key={g.index}
                    type="button"
                    aria-pressed={g.index === garment}
                    onClick={() => {
                      setGarment(g.index);
                      setCategory(undefined);
                      void load(step.id, g.index, undefined, maxToman);
                    }}
                    className={`rounded-full border px-3 py-1 text-xs ${
                      g.index === garment
                        ? 'border-brand-600 bg-brand-50 text-brand-700'
                        : 'border-gray-200 bg-white'
                    }`}
                  >
                    {g.categoryName
                      ? t('discovery.visualEstimated', { name: g.categoryName })
                      : t('discovery.visualGarment', { n: toFaDigits(g.index + 1) })}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          <Filters
            categoryName={results?.categoryName ?? null}
            filtered={category !== ''}
            hasEstimate={!!step.garments[garment]?.category}
            onAnyCategory={() => {
              setCategory('');
              void load(step.id, garment, '', maxToman);
            }}
            onEstimated={() => {
              setCategory(undefined);
              void load(step.id, garment, undefined, maxToman);
            }}
            maxToman={maxToman}
            setMaxToman={setMaxToman}
            onApply={() => {
              void load(step.id, garment, category, maxToman);
            }}
          />
          <h2 className="px-4 font-bold">{t('discovery.visualResults')}</h2>
          <p className="px-4 text-xs text-gray-500">{t('discovery.visualNote')}</p>
          {error ? (
            <p role="alert" className="px-4 text-sm text-red-700">
              {error}
            </p>
          ) : null}
          {loading && !results ? (
            <p role="status" className="px-4 text-sm text-gray-600">
              {t('discovery.visualChecking')}
            </p>
          ) : null}
          {results && results.items.length === 0 ? (
            <p className="px-4 text-sm text-gray-600">{t('discovery.visualEmpty')}</p>
          ) : null}
          {results && results.items.length > 0 ? (
            <ul
              className="grid grid-cols-2 gap-3 px-4 md:grid-cols-4"
              data-testid="visual-results"
              aria-busy={loading}
            >
              {results.items.map((hit, i) => (
                <li className="flex min-w-0 flex-col gap-2" key={hit.productId}>
                  <ul>
                    <HitCard hit={hit} position={i + 1} logId={null} />
                  </ul>
                  {hit.kind === 'PRODUCT' && (
                    <Link
                      className="inline-flex min-h-11 items-center justify-center rounded-full bg-brand-50 text-xs font-semibold text-brand-700"
                      href={
                        '/stylist?' +
                        new URLSearchParams({ shop: hit.shopSlug, piece: hit.productId }).toString()
                      }
                    >
                      {t('fitting.complete')}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
          {results ? <VisualFeedback mode="photo" searchId={step.id} /> : null}
        </section>
      ) : null}
    </div>
  );
}

function toAscii(s: string): string {
  return s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

function Filters({
  categoryName,
  filtered,
  hasEstimate,
  onAnyCategory,
  onEstimated,
  maxToman,
  setMaxToman,
  onApply,
}: {
  /** Name of the category filter in force (the garment's estimate, at its top level). */
  categoryName: string | null;
  filtered: boolean;
  hasEstimate: boolean;
  onAnyCategory: () => void;
  onEstimated: () => void;
  maxToman: string;
  setMaxToman: (v: string) => void;
  onApply: () => void;
}) {
  return (
    <div className="flex flex-wrap items-end gap-2 px-4">
      {hasEstimate ? (
        <button
          type="button"
          aria-pressed={filtered}
          onClick={filtered ? onAnyCategory : onEstimated}
          className={`rounded-full border px-3 py-1 text-xs ${
            filtered ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-gray-200 bg-white'
          }`}
          data-testid="visual-category"
        >
          {filtered && categoryName
            ? t('discovery.visualEstimated', { name: categoryName })
            : t('discovery.visualAnyCategory')}
        </button>
      ) : null}
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          onApply();
        }}
      >
        <label className="flex flex-col gap-1 text-xs text-gray-600">
          {t('discovery.visualMaxPrice')}
          <input
            inputMode="numeric"
            value={maxToman}
            onChange={(e) => {
              setMaxToman(e.target.value);
            }}
            className="h-9 w-32 rounded-lg border border-gray-300 px-2 text-sm"
          />
        </label>
        <button
          type="submit"
          className="h-9 rounded-lg border border-gray-300 bg-white px-3 text-sm"
        >
          {t('discovery.visualApply')}
        </button>
      </form>
    </div>
  );
}
