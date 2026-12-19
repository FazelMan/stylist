'use client';
import {
  ApiError,
  FEEDBACK_REASONS,
  type PhotoRejectReason,
  type PublicProduct,
  REPORT_REASONS,
  type ShopperPhotoView,
  type SizeCheck,
  type TryonJobView,
  type TryonPersona,
  adviseSize,
  outfitEndpoints,
  reportEndpoints,
  toAsciiDigits,
  tryonEndpoints as ep,
} from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Modal, Select, cn, toFaDigits } from '@stylist/ui';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, authedCall, messageOf } from '../../lib/api';
import { track } from '../../lib/analytics';
import { LegalLinks } from '../LegalLinks';
import { PreviewToggle, useClearPreviews } from '../discovery/CompareFits';
import { PortraitPreview } from './PortraitPreview';
import { loadProfile } from './SizeAdvisor';

type Step =
  | { kind: 'consent' }
  | { kind: 'upload'; photos: ShopperPhotoView[] }
  | { kind: 'preview'; file: File; photos: ShopperPhotoView[] }
  | { kind: 'lookalike' }
  | { kind: 'checking'; note: 'uploading' | 'checking' }
  | { kind: 'rejected'; reason: PhotoRejectReason | null }
  | { kind: 'processing'; job: TryonJobView }
  | { kind: 'result'; job: TryonJobView }
  | { kind: 'failed'; job: TryonJobView | null; message: string; login?: boolean };

const BODY_SHAPES = ['SLIM', 'AVERAGE', 'ATHLETIC', 'CURVY', 'PLUS'] as const;
/** Reasons a shopper can judge on a try-on (the others are for studio and model identity). */
const SHOPPER_REASONS = FEEDBACK_REASONS.filter((r) =>
  [
    'FACE_CHANGED',
    'SHAPE_CHANGED',
    'LENGTH_CHANGED',
    'COLOR_WRONG',
    'DETAIL_LOST',
    'TEXTURE_SCALE',
    'LOOKS_AI',
    'SLOW',
    'OTHER',
  ].includes(r),
);
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
/** The height a try-on accepts (createTryonJobBody); outside it the height is not used. */
function heightOf(text: string): number | null {
  const h = Number(toAsciiDigits(text).trim());
  return text.trim() !== '' && Number.isInteger(h) && h >= 140 && h <= 210 ? h : null;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const storeKey = (slug: string, productId: string) => `tryon.job.${slug}.${productId}`;

function remember(slug: string, productId: string, jobId: string | null): void {
  try {
    if (jobId) window.sessionStorage.setItem(storeKey(slug, productId), jobId);
    else window.sessionStorage.removeItem(storeKey(slug, productId));
  } catch {
    // storage blocked: the shopper simply cannot come back to a running job
  }
}

function remembered(slug: string, productId: string): string | null {
  try {
    return window.sessionStorage.getItem(storeKey(slug, productId));
  } catch {
    return null;
  }
}

/** The public persona closest to the chosen shape and height («مدل شبیه من», docs/04 §4.4). */
export function closestPersona(
  list: TryonPersona[],
  gender: TryonPersona['gender'],
  shape: TryonPersona['bodyShape'],
  heightCm: number,
): TryonPersona | null {
  const pool = list.filter((p) => p.gender === gender);
  const score = (p: TryonPersona) =>
    (p.bodyShape === shape ? 0 : 1000) + Math.abs(p.heightCm - heightCm);
  return [...pool].sort((a, b) => score(a) - score(b))[0] ?? null;
}

/**
 * «امتحانش کن روی خودت» (M1.9): the button (only when the shop offers a try-on of this product)
 * and the five-step sheet: consent, photo or «مدل شبیه من», the free check, processing with a real
 * ETA (closable), and the result with before/after, labels, order, download, delete and report;
 * the one-click survey comes after the result, never on it.
 */
export function TryOn({
  slug,
  product,
  color,
  orderButtons,
  look,
  embedded = false,
  adviceHidden = false,
  privacyUrl = null,
}: {
  slug: string;
  product: PublicProduct;
  color: string | null;
  /** The shop's order buttons, recording `afterTryOn=true`. */
  orderButtons: ReactNode;
  /** The WooCommerce widget (iframe): the sheet is the whole page, open at once. */
  embedded?: boolean;
  look?: {
    size: string;
    height: string;
    max: number;
    extra: { productId: string; shopSlug: string; colorName: string; size: string }[];
  };
  /** M3.3 (ADR 0031): the control group of the size-advice test sees no size advice here either. */
  adviceHidden?: boolean;
  /** M3.5 (ADR 0033): a White Label shop links its own privacy page in the consent. */
  privacyUrl?: string | null;
}) {
  const clearPreviews = useClearPreviews();
  const posting = useRef(false);
  const [available, setAvailable] = useState(false);
  const [count, setCount] = useState<number | null>(null);
  const [aiDown, setAiDown] = useState(false);
  // M3.4 (ADR 0032): layered try-on, only where the shop offers it (research or after the gate).
  const [multi, setMulti] = useState(false);
  const [extra, setExtra] = useState<{ productId: string; colorName: string }[]>([]);
  const [lastLayered, setLastLayered] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>({ kind: 'consent' });
  const [photoId, setPhotoId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // M3.2 (ADR 0030): the height and size of this try-on. The height is typed here (prefilled from
  // the profile on this device) and sent with this one job only.
  const [height, setHeight] = useState(look?.height ?? '');
  const [size, setSize] = useState<string>(
    look?.size ?? product.modelWearsSize ?? product.sizes[0] ?? '',
  );
  const alive = useRef(true);
  const cameraInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    alive.current = true;
    api
      .call(ep.availability, undefined, { params: { shopSlug: slug, productId: product.id } })
      .then((a) => {
        setAvailable(a.available);
        setCount(a.count);
        setAiDown(a.aiDown);
        setMulti(a.multi);
      })
      .catch(() => {
        setAvailable(false);
      });
    return () => {
      alive.current = false;
    };
  }, [slug, product.id]);

  const follow = useCallback(
    async (jobId: string) => {
      for (;;) {
        if (!alive.current) return;
        let job: TryonJobView;
        try {
          job = await api.call(ep.get, undefined, { params: { jobId } });
        } catch (err) {
          remember(slug, product.id, null);
          setStep({ kind: 'failed', job: null, message: messageOf(err) });
          return;
        }
        if (job.status === 'SUCCEEDED') {
          setStep({ kind: 'result', job });
          return;
        }
        if (job.status === 'FAILED') {
          remember(slug, product.id, null);
          setStep({ kind: 'failed', job, message: job.errorMessage ?? t('tryon.failedBody') });
          return;
        }
        setStep({ kind: 'processing', job });
        await sleep(2000);
      }
    },
    [slug, product.id],
  );

  /** Session and step to show; also the first thing the embedded widget does. */
  const isLook = !!look;
  const begin = useCallback(async () => {
    // Prefill the height from the profile on this device (never sent unless a try-on is made).
    const h = loadProfile().heightCm;
    if (h !== undefined) setHeight((prev) => prev || toFaDigits(String(h)));
    const running = isLook ? null : remembered(slug, product.id);
    if (running) {
      void follow(running);
      return;
    }
    try {
      const s = await api.call(ep.session, { shopSlug: slug, consent: false });
      setStep(s.consented ? { kind: 'upload', photos: s.photos } : { kind: 'consent' });
    } catch (err) {
      setError(messageOf(err));
    }
  }, [slug, product.id, follow, isLook]);

  function start() {
    // M4.5: a try-on open is a demand signal of the product (counts only).
    track('tryon.opened', slug, { productId: product.id });
    setOpen(true);
    setError(null);
    void begin();
  }

  useEffect(() => {
    if (!embedded) return;
    const timer = setTimeout(() => void begin(), 0);
    return () => {
      clearTimeout(timer);
    };
  }, [embedded, begin]);

  async function consent() {
    setError(null);
    try {
      const s = await api.call(ep.session, { shopSlug: slug, consent: true });
      setStep({ kind: 'upload', photos: s.photos });
    } catch (err) {
      setError(messageOf(err));
    }
  }

  async function create(body: { photoId: string | null; personaId: string | null }) {
    if (posting.current) return;
    posting.current = true;
    setError(null);
    try {
      const heightCm = body.photoId !== null ? heightOf(height) : null;
      const submit = look ? authedCall : api.call.bind(api);
      const job = await submit(
        look ? ep.buyerCreate : ep.create,
        {
          shopSlug: slug,
          productId: product.id,
          colorName: color,
          ...body,
          heightCm,
          size: size || null,
          extra: body.photoId !== null ? (look?.extra ?? extra) : [],
          ...(look ? { buyerMaxCredits: look.max } : {}),
          // A layered retry keeps the pieces it shares with the last one (only the rest is made).
          startFromJobId: body.photoId !== null && extra.length > 0 ? lastLayered : null,
        },
        { headers: { 'Idempotency-Key': crypto.randomUUID() } },
      );
      if (job.pieces.length > 0) setLastLayered(job.id);
      remember(slug, product.id, job.id);
      setStep({ kind: 'processing', job });
      void follow(job.id);
    } catch (err) {
      // Under the USER payer policies the shopper pays from their own wallet (docs/07 §3, Q129).
      const login = err instanceof ApiError && err.code === 'TRYON_LOGIN_REQUIRED';
      setStep({ kind: 'failed', job: null, message: messageOf(err), login });
    } finally {
      posting.current = false;
    }
  }

  async function upload(file: File) {
    setError(null);
    if (!PHOTO_TYPES.includes(file.type)) {
      setStep({ kind: 'rejected', reason: 'TYPE' });
      return;
    }
    setStep({ kind: 'checking', note: 'uploading' });
    try {
      const signed = await api.call(ep.uploadUrl, {
        shopSlug: slug,
        contentType: file.type as 'image/jpeg',
        bytes: file.size,
      });
      const put = await fetch(signed.uploadUrl, {
        method: 'PUT',
        headers: signed.headers,
        body: file,
      });
      if (!put.ok) throw new ApiError('TRYON_PHOTO_NOT_UPLOADED', '', put.status);
      setStep({ kind: 'checking', note: 'checking' });
      let photo = await api.call(ep.check, undefined, { params: { photoId: signed.photoId } });
      while (photo.status === 'CHECKING' || photo.status === 'UPLOADING') {
        if (!alive.current) return;
        await sleep(1500);
        photo = await api.call(ep.check, undefined, { params: { photoId: signed.photoId } });
      }
      if (photo.status === 'REJECTED') {
        setStep({ kind: 'rejected', reason: photo.rejectReason });
        return;
      }
      setPhotoId(photo.id);
      await create({ photoId: photo.id, personaId: null });
    } catch (err) {
      setStep({ kind: 'upload', photos: [] });
      setError(messageOf(err));
    }
  }

  async function deletePhoto() {
    if (!photoId) return;
    try {
      await api.call(ep.deletePhoto, undefined, { params: { photoId } });
      remember(slug, product.id, null);
      setPhotoId(null);
      setStep({ kind: 'upload', photos: [] });
      clearPreviews?.();
      setError(t('tryon.deleted'));
    } catch (err) {
      setError(messageOf(err));
    }
  }

  const sheet = (
    <div className="flex max-h-[75dvh] flex-col gap-3 overflow-y-auto" data-testid="tryon-sheet">
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
      {step.kind === 'consent' ? (
        <Consent onAgree={() => void consent()} privacyUrl={privacyUrl} />
      ) : null}
      {step.kind === 'preview' && open ? (
        <PortraitPreview
          file={step.file}
          onCancel={() => {
            setStep({ kind: 'upload', photos: step.photos });
          }}
          onSubmit={() => void upload(step.file)}
        />
      ) : null}
      {step.kind === 'upload' ? (
        <div className="flex flex-col gap-3" data-testid="tryon-upload">
          <h3 className="font-bold">{t('tryon.uploadTitle')}</h3>
          <ul className="grid grid-cols-2 gap-2 text-sm" aria-label={t('tryon.uploadTitle')}>
            {(['guideFull', 'guideFront', 'guideLight', 'guideClothes'] as const).map((k) => (
              <li key={k} className="rounded-lg bg-gray-100 px-3 py-2">
                ✓ {t(`tryon.${k}`)}
              </li>
            ))}
          </ul>
          <input
            ref={fileInput}
            type="file"
            accept={PHOTO_TYPES.join(',')}
            className="sr-only"
            data-testid="tryon-file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) setStep({ kind: 'preview', file, photos: step.photos });
            }}
          />
          <input
            ref={cameraInput}
            type="file"
            capture="user"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            aria-label={t('tryon.camera')}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) setStep({ kind: 'preview', file, photos: step.photos });
            }}
          />
          <FitInputs
            sizes={product.sizes}
            size={size}
            onSize={setSize}
            height={height}
            onHeight={setHeight}
          />
          <Button className="h-12" onClick={() => fileInput.current?.click()}>
            {t('tryon.pickPhoto')}
          </Button>
          <Button
            variant="secondary"
            className="h-12 sm:hidden"
            onClick={() => cameraInput.current?.click()}
          >
            {t('tryon.camera')}
          </Button>
          {step.photos.length > 0 ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">{t('tryon.previousPhotos')}</p>
              <ul className="flex gap-2 overflow-x-auto">
                {step.photos.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      aria-label={t('tryon.usePhoto')}
                      data-testid="tryon-previous"
                      className="block h-24 w-18 overflow-hidden rounded-lg border border-gray-300"
                      onClick={() => {
                        setPhotoId(p.id);
                        void create({ photoId: p.id, personaId: null });
                      }}
                    >
                      {p.previewUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL
                        <img src={p.previewUrl} alt="" className="size-full object-cover" />
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {!look?.extra.length && (
            <Button
              variant="ghost"
              onClick={() => {
                setStep({ kind: 'lookalike' });
              }}
              data-testid="tryon-lookalike"
            >
              {t('tryon.lookalike')}
            </Button>
          )}
        </div>
      ) : null}
      {step.kind === 'lookalike' ? (
        <Lookalike
          productGender={product.gender}
          onBack={() => {
            setStep({ kind: 'upload', photos: [] });
          }}
          onPick={(personaId) => {
            setPhotoId(null);
            void create({ photoId: null, personaId });
          }}
        />
      ) : null}
      {step.kind === 'checking' ? (
        <p role="status" className="py-6 text-center text-sm" data-testid="tryon-checking">
          {t(step.note === 'uploading' ? 'tryon.uploading' : 'tryon.checking')}
        </p>
      ) : null}
      {step.kind === 'rejected' ? (
        <div className="flex flex-col gap-3" data-testid="tryon-rejected">
          <h3 className="font-bold">{t('tryon.rejectedTitle')}</h3>
          <p className="text-sm">{t(`tryon.reject.${step.reason ?? 'CHECK_FAILED'}`)}</p>
          <Button
            onClick={() => {
              setStep({ kind: 'upload', photos: [] });
            }}
          >
            {t('tryon.tryAnother')}
          </Button>
        </div>
      ) : null}
      {step.kind === 'processing' ? (
        <div className="flex flex-col gap-2 py-4 text-center" data-testid="tryon-processing">
          <p role="status" className="font-medium">
            {t('tryon.processing')}
          </p>
          {step.job.etaSeconds !== null ? (
            <p className="text-sm text-gray-700">
              {t('tryon.eta', { s: toFaDigits(step.job.etaSeconds) })}
            </p>
          ) : null}
          <p className="text-xs text-gray-600">{t('tryon.canClose')}</p>
        </div>
      ) : null}
      {step.kind === 'failed' ? (
        <div className="flex flex-col gap-3" data-testid="tryon-failed">
          <h3 className="font-bold">{t('tryon.failedTitle')}</h3>
          <p className="text-sm">{step.message}</p>
          <p className="text-sm text-gray-600">{t('tryon.failedBody')}</p>
          {step.login ? (
            <a
              href={`/login?next=${encodeURIComponent(window.location.pathname)}`}
              className="inline-flex h-12 items-center justify-center rounded-lg bg-gray-900 px-4 text-sm font-medium text-white"
              data-testid="tryon-login"
            >
              {t('tryon.login')}
            </a>
          ) : null}
          <Button
            onClick={() => {
              setStep({ kind: 'upload', photos: [] });
            }}
          >
            {t('tryon.retry')}
          </Button>
        </div>
      ) : null}
      {step.kind === 'result' ? (
        <Result
          slug={slug}
          product={product}
          height={height}
          job={step.job}
          canDelete={photoId !== null}
          onDelete={() => void deletePhoto()}
          orderButtons={orderButtons}
          adviceHidden={adviceHidden}
          layers={
            !look && multi && photoId !== null ? (
              <Layers
                slug={slug}
                productId={product.id}
                color={color}
                picked={extra}
                onPick={setExtra}
                onRun={() => void create({ photoId, personaId: null })}
              />
            ) : null
          }
        />
      ) : null}
    </div>
  );

  if (embedded) return sheet;
  if (aiDown) {
    return (
      <div className="flex flex-col gap-1">
        <Button variant="secondary" className="h-12" disabled data-testid="tryon-open">
          {t('tryon.button')}
        </Button>
        <p className="text-xs text-amber-800" role="status" data-testid="tryon-ai-down">
          {t('tryon.aiDown')}
        </p>
      </div>
    );
  }
  if (!available) return null;

  return (
    <div className="flex flex-col gap-1">
      <Button variant="secondary" className="h-12" onClick={start} data-testid="tryon-open">
        {t('tryon.button')}
      </Button>
      {count !== null && count > 0 ? (
        <p className="text-xs text-gray-600" data-testid="tryon-count">
          {t('tryon.count', { n: toFaDigits(count) })}
        </p>
      ) : null}
      <Modal
        open={open}
        title={t('tryon.title')}
        closeLabel={t('tryon.close')}
        onClose={() => {
          if (step.kind === 'preview') setStep({ kind: 'upload', photos: step.photos });
          setOpen(false);
        }}
      >
        {sheet}
      </Modal>
    </div>
  );
}

function Consent({ onAgree, privacyUrl }: { onAgree: () => void; privacyUrl: string | null }) {
  const [own, setOwn] = useState(false);
  const [agree, setAgree] = useState(false);
  return (
    <div className="flex flex-col gap-3" data-testid="tryon-consent">
      <h3 className="font-bold">{t('tryon.consentTitle')}</h3>
      <p className="text-sm leading-7">{t('tryon.consentBody')}</p>
      {privacyUrl ? (
        <a href={privacyUrl} rel="noopener" className="text-sm underline">
          {t('legal.links.privacy')}
        </a>
      ) : (
        <LegalLinks only={['privacy']} className="text-sm" />
      )}
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-5"
          checked={own}
          onChange={(e) => {
            setOwn(e.target.checked);
          }}
          data-testid="tryon-consent-own"
        />
        {t('tryon.consentOwn')}
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-5"
          checked={agree}
          onChange={(e) => {
            setAgree(e.target.checked);
          }}
          data-testid="tryon-consent-agree"
        />
        {t('tryon.consentAgree')}
      </label>
      <Button disabled={!own || !agree} onClick={onAgree} data-testid="tryon-consent-continue">
        {t('tryon.continue')}
      </Button>
    </div>
  );
}

function Lookalike({
  productGender,
  onBack,
  onPick,
}: {
  productGender: PublicProduct['gender'];
  onBack: () => void;
  onPick: (personaId: string) => void;
}) {
  const [list, setList] = useState<TryonPersona[]>([]);
  const [gender, setGender] = useState<TryonPersona['gender']>(
    productGender === 'MALE' ? 'MALE' : 'FEMALE',
  );
  const [shape, setShape] = useState<TryonPersona['bodyShape']>('AVERAGE');
  const [height, setHeight] = useState(gender === 'MALE' ? 176 : 164);
  useEffect(() => {
    api
      .call(ep.personas)
      .then(setList)
      .catch(() => {
        setList([]);
      });
  }, []);
  const pick = closestPersona(list, gender, shape, height);
  return (
    <div className="flex flex-col gap-3" data-testid="tryon-lookalike-form">
      <h3 className="font-bold">{t('tryon.lookalikeTitle')}</h3>
      <p className="text-sm text-gray-700">{t('tryon.lookalikeHint')}</p>
      {productGender === 'UNISEX' ? (
        <Select
          label={t('tryon.gender')}
          value={gender}
          onChange={(e) => {
            setGender(e.target.value === 'MALE' ? 'MALE' : 'FEMALE');
          }}
          options={(['FEMALE', 'MALE'] as const).map((g) => ({
            value: g,
            label: t(`tryon.genders.${g}`),
          }))}
        />
      ) : null}
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">
          {t('tryon.height')}: {toFaDigits(height)}
        </span>
        <input
          type="range"
          min={150}
          max={200}
          value={height}
          onChange={(e) => {
            setHeight(Number(e.target.value));
          }}
          data-testid="tryon-height"
        />
      </label>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{t('tryon.bodyShape')}</legend>
        <div className="flex flex-wrap gap-2">
          {BODY_SHAPES.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={s === shape}
              onClick={() => {
                setShape(s);
              }}
              className={cn(
                'min-h-11 rounded-lg border px-3 text-sm',
                s === shape ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-300',
              )}
            >
              {t(`tryon.bodyShapes.${s}`)}
            </button>
          ))}
        </div>
      </fieldset>
      <Button
        disabled={!pick}
        onClick={() => {
          if (pick) onPick(pick.id);
        }}
        data-testid="tryon-lookalike-go"
      >
        {t('tryon.tryLookalike')}
      </Button>
      <Button variant="ghost" onClick={onBack}>
        {t('tryon.back')}
      </Button>
    </div>
  );
}

/** Height (optional) and the size to try (M3.2): the size's real length is drawn. */
function FitInputs({
  sizes,
  size,
  onSize,
  height,
  onHeight,
}: {
  sizes: string[];
  size: string;
  onSize: (s: string) => void;
  height: string;
  onHeight: (h: string) => void;
}) {
  return (
    <fieldset className="grid grid-cols-2 gap-2 text-sm" data-testid="tryon-fit">
      <legend className="mb-1 font-medium">{t('tryon.fitInput.title')}</legend>
      <label className="flex flex-col gap-1">
        <span>{t('tryon.fitInput.height')}</span>
        <input
          inputMode="numeric"
          maxLength={3}
          value={height}
          onChange={(e) => {
            onHeight(e.target.value);
          }}
          className="h-10 rounded-lg border border-gray-300 p-2"
          data-testid="tryon-fit-height"
          aria-invalid={height.trim() !== '' && heightOf(height) === null}
        />
        {height.trim() !== '' && heightOf(height) === null ? (
          <span className="text-xs text-red-700" role="alert" data-testid="tryon-height-error">
            {t('tryon.fitInput.heightRange')}
          </span>
        ) : null}
      </label>
      {sizes.length > 0 ? (
        <Select
          label={t('tryon.fitInput.size')}
          value={size}
          onChange={(e) => {
            onSize(e.target.value);
          }}
          options={sizes.map((s) => ({ value: s, label: toFaDigits(s) }))}
          data-testid="tryon-size"
        />
      ) : null}
      <p className="col-span-2 text-xs text-gray-600">{t('tryon.fitInput.hint')}</p>
    </fieldset>
  );
}

/**
 * Ease of the tried size against the shopper's body, as numbers beside the image (M3.2 item 4):
 * computed on this device from the profile; tightness is never drawn into the picture.
 */
function Ease({
  product,
  size,
  height,
}: {
  product: PublicProduct;
  size: string | null;
  height: string;
}) {
  const checks = useMemo((): SizeCheck[] => {
    if (!size) return [];
    const h = heightOf(height);
    const advice = adviseSize(product, {
      ...loadProfile(),
      ...(h !== null ? { heightCm: h } : {}),
    });
    if (!advice.ok || advice.mode !== 'BODY') return [];
    return advice.sizes.find((v) => v.size === size)?.checks ?? [];
  }, [product, size, height]);
  if (!size || checks.length === 0) return null;
  return (
    <div className="rounded-lg bg-gray-50 p-3 text-sm" data-testid="tryon-ease">
      <p className="font-medium">{t('tryon.ease.title', { size: toFaDigits(size) })}</p>
      <ul className="mt-1 flex flex-col gap-0.5">
        {checks.map((c) => (
          <li key={c.key} data-testid="tryon-ease-row">
            {t('tryon.ease.row', {
              key: t(`sizing.bodyKeys.${c.key as 'chest'}`),
              diff: toFaDigits(Math.abs(c.diffCm)),
              direction: t(c.diffCm >= 0 ? 'sizing.bigger' : 'sizing.smaller'),
              low: toFaDigits(c.lowCm),
              high: toFaDigits(c.highCm),
            })}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-gray-600">{t('tryon.ease.note')}</p>
    </div>
  );
}

function Result({
  slug,
  product,
  height,
  job,
  canDelete,
  onDelete,
  orderButtons,
  adviceHidden,
  layers,
}: {
  slug: string;
  product: PublicProduct;
  height: string;
  job: TryonJobView;
  canDelete: boolean;
  onDelete: () => void;
  orderButtons: ReactNode;
  adviceHidden: boolean;
  /** M3.4: wear it with other pieces of the shop (research until proven). */
  layers: ReactNode;
}) {
  const [split, setSplit] = useState(50);
  const [reported, setReported] = useState(false);
  const [reason, setReason] = useState<(typeof REPORT_REASONS)[number]>('OFFENSIVE');
  return (
    <div className="flex flex-col gap-3" data-testid="tryon-result">
      <div className="relative aspect-[3/4] overflow-hidden rounded-xl bg-gray-100">
        {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
        <img
          src={job.resultUrl ?? ''}
          alt={t('tryon.after')}
          className="absolute inset-0 size-full object-cover"
          data-testid="tryon-after"
        />
        {job.beforeUrl ? (
          <div
            className="absolute inset-y-0 start-0 overflow-hidden"
            style={{ width: `${String(split)}%` }}
            aria-hidden="true"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
            <img
              src={job.beforeUrl}
              alt=""
              className="absolute inset-y-0 start-0 h-full max-w-none object-cover"
              style={{ width: `${String(10000 / Math.max(split, 1))}%` }}
            />
          </div>
        ) : null}
        <span
          className="absolute bottom-2 start-2 rounded-full bg-black/70 px-2.5 py-1 text-xs text-white"
          data-testid="tryon-ai-badge"
        >
          {t('tryon.aiBadge')}
        </span>
      </div>
      {job.beforeUrl ? (
        <label className="flex flex-col gap-1 text-sm">
          <span className="flex justify-between text-xs text-gray-600">
            <span>{t('tryon.before')}</span>
            <span>{t('tryon.after')}</span>
          </span>
          <input
            type="range"
            min={0}
            max={100}
            value={split}
            aria-label={t('tryon.compare')}
            onChange={(e) => {
              setSplit(Number(e.target.value));
            }}
          />
        </label>
      ) : null}
      {adviceHidden ? null : <Ease product={product} size={job.size} height={height} />}
      {layers}
      <ul className="flex flex-col gap-1" data-testid="tryon-labels">
        {job.labels.map((l) => (
          <li key={l} className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {t(`tryon.labels.${l}`)}
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-2" aria-label={t('tryon.order')}>
        <PreviewToggle job={job} />
        {orderButtons}
      </div>
      <div className="flex flex-wrap gap-2">
        <a
          href={job.resultUrl ?? '#'}
          download
          target="_blank"
          rel="noopener"
          className="inline-flex min-h-11 items-center rounded-lg border border-gray-300 px-3 text-sm"
        >
          {t('tryon.download')}
        </a>
        {canDelete ? (
          <Button variant="ghost" onClick={onDelete} data-testid="tryon-delete">
            {t('tryon.deletePhoto')}
          </Button>
        ) : null}
      </div>
      <Survey job={job} />
      {reported ? (
        <p role="status" className="text-sm text-green-700" data-testid="tryon-reported">
          {t('tryon.reported')}
        </p>
      ) : (
        <details className="text-sm">
          <summary className="cursor-pointer text-gray-600 underline" data-testid="tryon-report">
            {t('tryon.report')}
          </summary>
          <div className="mt-2 flex flex-col gap-2">
            <Select
              label={t('report.reason')}
              value={reason}
              onChange={(e) => {
                const r = REPORT_REASONS.find((x) => x === e.target.value);
                if (r) setReason(r);
              }}
              options={REPORT_REASONS.map((r) => ({
                value: r,
                label: t(`admin.reports.reason${r}` as MessageKey),
              }))}
            />
            <Button
              variant="secondary"
              data-testid="tryon-report-send"
              onClick={() =>
                void api
                  .call(reportEndpoints.create, {
                    shopSlug: slug,
                    targetType: 'TRYON_RESULT',
                    targetId: job.id,
                    reason,
                  })
                  .then(() => {
                    setReported(true);
                  })
                  .catch(() => undefined)
              }
            >
              {t('report.send')}
            </Button>
          </div>
        </details>
      )}
    </div>
  );
}

/** One-click survey under the result (docs/06 §3): rating, coded reasons, retain consent. */
function Survey({ job }: { job: TryonJobView }) {
  const [done, setDone] = useState(job.feedbackGiven);
  const [rating, setRating] = useState<number | null>(null);
  const [reasons, setReasons] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [retain, setRetain] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (done) {
    return (
      <p role="status" className="text-sm text-green-700" data-testid="tryon-thanks">
        {t('tryon.thanks')}
      </p>
    );
  }
  async function send() {
    if (rating === null) return;
    try {
      await api.call(
        ep.feedback,
        {
          rating,
          reasons: reasons as (typeof SHOPPER_REASONS)[number][],
          comment: comment.trim() || null,
          retainConsent: retain,
        },
        { params: { jobId: job.id } },
      );
      setDone(true);
    } catch (err) {
      setError(messageOf(err));
    }
  }
  return (
    <section
      className="flex flex-col gap-2 border-t border-gray-200 pt-3"
      aria-label={t('tryon.surveyTitle')}
      data-testid="tryon-survey"
    >
      <h3 className="text-sm font-bold">{t('tryon.surveyTitle')}</h3>
      <div className="flex gap-2">
        {([1, 2, 3, 4] as const).map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={rating === r}
            onClick={() => {
              setRating(r);
            }}
            className={cn(
              'min-h-11 flex-1 rounded-lg border text-sm',
              rating === r ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-300',
            )}
            data-testid={`tryon-rating-${String(r)}`}
          >
            {t(`tryon.rating.${String(r)}` as MessageKey)}
          </button>
        ))}
      </div>
      {rating !== null && rating <= 2 ? (
        <fieldset className="flex flex-col gap-1">
          <legend className="text-sm">{t('tryon.reasons')}</legend>
          <div className="flex flex-wrap gap-2">
            {SHOPPER_REASONS.map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={reasons.includes(r)}
                onClick={() => {
                  setReasons((xs) => (xs.includes(r) ? xs.filter((x) => x !== r) : [...xs, r]));
                }}
                className={cn(
                  'min-h-9 rounded-full border px-3 text-xs',
                  reasons.includes(r)
                    ? 'border-gray-900 bg-gray-900 text-white'
                    : 'border-gray-300',
                )}
              >
                {t(`feedbackReasons.${r}`)}
              </button>
            ))}
          </div>
        </fieldset>
      ) : null}
      {rating !== null ? (
        <>
          <label className="flex flex-col gap-1 text-sm">
            <span>{t('tryon.comment')}</span>
            <textarea
              value={comment}
              maxLength={500}
              rows={2}
              onChange={(e) => {
                setComment(e.target.value);
              }}
              className="rounded-lg border border-gray-300 p-2"
            />
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-5"
              checked={retain}
              onChange={(e) => {
                setRetain(e.target.checked);
              }}
            />
            {t('tryon.retain')}
          </label>
          {error ? (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          ) : null}
          <Button variant="secondary" onClick={() => void send()} data-testid="tryon-survey-send">
            {t('tryon.send')}
          </Button>
        </>
      ) : null}
    </section>
  );
}

/**
 * M3.4 (ADR 0032): pick up to two other pieces of this shop (from its outfit suggestions) to wear
 * with this one. Changing one piece and trying again keeps the pieces under it as they were.
 */
function Layers({
  slug,
  productId,
  color,
  picked,
  onPick,
  onRun,
}: {
  slug: string;
  productId: string;
  color: string | null;
  picked: { productId: string; colorName: string }[];
  onPick: (next: { productId: string; colorName: string }[]) => void;
  onRun: () => void;
}) {
  const [items, setItems] = useState<{ productId: string; title: string; color: string }[] | null>(
    null,
  );
  useEffect(() => {
    let live = true;
    api
      .call(outfitEndpoints.list, undefined, {
        params: { slug, productId },
        query: color ? { color } : {},
      })
      .then((r) => {
        if (!live) return;
        const seen = new Map<string, { productId: string; title: string; color: string }>();
        for (const o of r.outfits) {
          for (const i of o.items) {
            if (i.productId !== productId && !seen.has(i.productId)) {
              seen.set(i.productId, { productId: i.productId, title: i.title, color: i.color });
            }
          }
        }
        setItems([...seen.values()]);
      })
      .catch(() => {
        if (live) setItems([]);
      });
    return () => {
      live = false;
    };
  }, [slug, productId, color]);
  if (!items || items.length === 0) return null;
  const on = (id: string) => picked.some((p) => p.productId === id);
  return (
    <section
      className="flex flex-col gap-2 rounded-xl border border-gray-200 p-3"
      data-testid="tryon-layers"
    >
      <h3 className="text-sm font-bold">{t('tryon.layers.title')}</h3>
      <p className="text-xs text-gray-600">{t('tryon.layers.hint')}</p>
      <ul className="flex flex-col gap-1">
        {items.map((i) => (
          <li key={i.productId}>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={on(i.productId)}
                disabled={!on(i.productId) && picked.length >= 2}
                data-testid="tryon-layer-pick"
                onChange={() => {
                  onPick(
                    on(i.productId)
                      ? picked.filter((p) => p.productId !== i.productId)
                      : [...picked, { productId: i.productId, colorName: i.color }],
                  );
                }}
              />
              {i.title} ({i.color})
            </label>
          </li>
        ))}
      </ul>
      <Button
        variant="secondary"
        disabled={picked.length === 0}
        onClick={onRun}
        data-testid="tryon-layers-run"
      >
        {t('tryon.layers.run')}
      </Button>
      <p className="text-xs text-gray-500">{t('tryon.layers.research')}</p>
    </section>
  );
}
