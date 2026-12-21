'use client';
/* eslint-disable @next/next/no-img-element -- private, in-memory images must never hit the optimizer */
import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import Link from 'next/link';
import { Camera, Check, ArrowUpLeft, Trash2 } from 'lucide-react';
import {
  buyerEndpoints,
  type PrivateGalleryItems,
  betaEndpoints,
  type BetaOptions,
  type BetaState,
} from '@stylist/contracts';
import { useAdmin } from '../../../lib/admin';
import { currentAccessToken, messageOf } from '../../../lib/api';

const modes = {
  tryon: 'پروی شخصی',
  layers: 'ست دو تکه',
  studio: 'عکس محصول',
  shoot: 'عکاسی با مدل',
};
const categories = {
  'top.shirt': 'پیراهن',
  'top.tshirt': 'تی‌شرت',
  'outer.jacket': 'کت و ژاکت',
  'bottom.trousers': 'شلوار',
};
const models = ['nano-banana-3', 'gpt-image-2.6-flare'] as const;
const names = ['Nano Banana 3', 'GPT Flare'];
const feedback = {
  good: 'عالی',
  face: 'ایراد چهره',
  garment: 'ایراد لباس',
  pose: 'حالت بدن',
  other: 'سایر',
};
const errors: Record<string, string> = {
  budget: 'بودجهٔ امروز برای این انتخاب کافی نیست.',
  reserve:
    'حساب با موجودی کافی پیدا نشد یا استعلام موجودی در دسترس نبود. سهمیهٔ روزانه جداست. تصویری ساخته نشد.',
  photo: 'عکس‌ها تأیید نشدند. عکس واضح از روبه‌رو و لباس متناسب با دسته انتخاب کن.',
  review_unavailable: 'سرویس بررسی اولیه در دسترس نبود. تصویر ساخته نشد.',
  full_body: 'برای پروی شلوار، عکس تمام‌قد لازم است.',
  FACE_SMALL: 'صورت کوچک است. از فاصلهٔ نزدیک‌تر عکس بگیر.',
  FACE_LIGHT: 'نور صورت مناسب نیست.',
  FACE_BLUR: 'عکس صورت تار است.',
  NOT_FACING: 'مستقیم به دوربین نگاه کن.',
  ONE_FACE_REQUIRED: 'فقط یک چهره باید در تصویر باشد.',
  quality: 'کیفیت کافی نبود و تصویر نمایش داده نشد.',
  failed: 'مدل تصویر قابل استفاده‌ای برنگرداند.',
  error: 'پردازش تصویر کامل نشد. ماندهٔ امروز را بررسی کن.',
  TIMEOUT: 'زمان پاسخ مدل تمام شد. پیش از تلاش دوباره مانده را بررسی کن.',
  PROVIDER_5XX: 'سرویس ساخت تصویر موقتاً در دسترس نبود.',
  RATE_LIMITED: 'سقف درخواست‌های سرویس تکمیل شده است.',
  CONTENT_REFUSED: 'مدل ساخت این تصویر را نپذیرفت.',
  blocked: 'تصویر تأیید نشد.',
};
// Fixed codes of the worker (ai_worker.private_beta): why a request or an attempt stopped.
const stages: Record<string, string> = {
  input: 'بررسی محلی عکس',
  reserve: 'انتخاب حساب و موجودی',
  review: 'بررسی اولیهٔ رایگان',
};
const codes: Record<string, string> = {
  POOL_UNAVAILABLE: 'سرویس انتخاب حساب پاسخ نداد',
  LOW_BALANCE: 'موجودی حساب کمتر از حد مجاز',
  TIMEOUT: 'پایان مهلت پاسخ',
  PROVIDER_5XX: 'خطای موقت سرویس',
  RATE_LIMITED: 'محدودیت تعداد درخواست',
  MALFORMED_OUTPUT: 'پاسخ ساختار معتبر نداشت',
  CONTENT_REFUSED: 'سرویس درخواست را نپذیرفت',
  PROVIDER_ERROR: 'خطای سرویس',
  INVALID_ANSWER: 'پاسخ ناقص',
  FREE_QUOTA_EXHAUSTED: 'سهمیهٔ رایگان تمام شد',
  ACCOUNT_LIMIT: 'محدودیت حساب',
  GARMENT_NOT_ALLOWED: 'لباس با دستهٔ انتخابی یا قوانین سازگار نبود',
  PERSON_NOT_ACCEPTED: 'شخص بزرگسال، تنها و روبه‌رو تشخیص داده نشد',
  FRAMING: 'کادر عکس کافی نبود',
  CONTENT_BLOCKED: 'کنترل ایمنی عکس را رد کرد',
};
const checkNames: Record<string, string> = {
  face_preservation: 'شباهت چهره',
  face_appearance: 'ظاهر چهره',
  color_delta_e: 'رنگ لباس',
  lower_color_delta_e: 'رنگ شلوار پس از لایهٔ دوم',
  garment_similarity: 'شباهت لباس',
  garment_change: 'تعویض لباس',
  outfit_context: 'حفظ بقیهٔ پوشش و قاب',
  output_valid: 'اندازه و قالب خروجی',
  safety: 'ایمنی',
  top_length: 'قد بالاتنه',
  leg_shape: 'فرم پاچه',
  logo_text: 'نوشته و لوگو',
};
const signerNames: Record<string, string> = {
  openai: 'OpenAI',
  google: 'Google',
  bytedance: 'ByteDance',
  unknown: 'نامشخص',
  none: 'بدون امضا',
};
const checkLabel = (code: string) => {
  const [, name = code, suffix] = /^(.*?)(_borderline|_missing)?$/.exec(code) ?? [];
  const base = checkNames[name] ?? name;
  return suffix === '_borderline'
    ? `${base} (مرزی)`
    : suffix === '_missing'
      ? `${base} (اجرا نشد)`
      : base;
};
type Field = 'person' | 'garment' | 'upper';
type Photo = { file: Blob; preview: string; product?: string };
type Look = { title: string; url: string; slot: string };
const fa = (n: number) => n.toLocaleString('fa-IR', { maximumFractionDigits: 3 });
const pill =
  'rounded-full border px-3 py-2 text-sm min-h-11 disabled:opacity-50 aria-pressed:bg-[#542536] aria-pressed:text-white';
async function prepare(file: Blob): Promise<Photo> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  try {
    const ratio = Math.min(1, 1560 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.round(bitmap.width * ratio);
    canvas.height = Math.round(bitmap.height * ratio);
    if (Math.min(canvas.width, canvas.height) < 512) throw Error();
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error();
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }
  for (const q of [0.9, 0.79, 0.65, 0.5]) {
    const data = canvas.toDataURL('image/jpeg', q);
    const file = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(Error());
        },
        'image/jpeg',
        q,
      );
    });
    if (file.size < 325000) return { file, preview: data };
  }
  throw Error();
}
function Compare({ before, after }: { before: string; after: string }) {
  const [position, setPosition] = useState(50);
  return (
    <figure className="space-y-1">
      <div dir="ltr" className="relative overflow-hidden rounded-2xl bg-stone-100">
        <img alt="بعد از ویرایش" src={after} className="max-h-[58dvh] w-full object-contain" />
        <img
          alt="قبل از ویرایش"
          src={before}
          style={{ clipPath: 'inset(0 ' + String(100 - position) + '% 0 0)' }}
          className="absolute inset-0 size-full bg-stone-100 object-contain"
        />
        <span
          className="absolute inset-y-0 w-0.5 bg-white shadow"
          style={{ left: String(position) + '%' }}
        />
        <input
          type="range"
          min={0}
          max={100}
          value={position}
          onChange={(e) => {
            setPosition(e.target.valueAsNumber);
          }}
          aria-label="مقایسهٔ قبل و بعد"
          aria-valuetext={fa(position) + ' درصد عکس اصلی'}
          className="absolute inset-0 m-0 size-full cursor-ew-resize opacity-0 focus-visible:opacity-70"
        />
        <span
          className="pointer-events-none absolute top-1/2 grid size-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-xl shadow"
          style={{ left: 'clamp(20px,' + String(position) + '%,100% - 20px)' }}
          aria-hidden
        >
          ↔
        </span>
      </div>
      <figcaption className="flex items-center justify-between text-xs">
        <span>بعد</span>
        <span>برای مقایسه بکش</span>
        <span>قبل</span>
      </figcaption>
    </figure>
  );
}
function PrivatePreview({
  before,
  image,
  label,
  portrait = false,
  full = false,
  locked = false,
}: {
  image: string;
  label: string;
  before?: string | undefined;
  portrait?: boolean;
  full?: boolean;
  /** A refused output for labelling only: viewable, never downloadable. */
  locked?: boolean;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const localUrl = useRef('');
  const [download, setDownload] = useState('');
  function release() {
    if (localUrl.current) URL.revokeObjectURL(localUrl.current);
    localUrl.current = '';
  }
  useEffect(
    () => () => {
      release();
    },
    [],
  );
  const extension = image.startsWith('data:image/png')
    ? 'png'
    : image.startsWith('data:image/jpeg')
      ? 'jpg'
      : 'webp';
  function show() {
    release();
    const [head, encoded] = image.split(',');
    if (!head || !encoded) return;
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
    localUrl.current = URL.createObjectURL(
      new Blob([bytes], { type: head.slice(5).split(';')[0] ?? '' }),
    );
    setDownload(localUrl.current);
    modal.current?.showModal();
  }
  return (
    <>
      <button
        type="button"
        className="block w-full"
        aria-label={'نمایش بزرگ و دانلود ' + label}
        onClick={show}
      >
        <img
          className={
            full
              ? 'w-full rounded-xl'
              : 'aspect-[3/4] w-full rounded-2xl bg-stone-100 object-contain'
          }
          src={image}
          alt={label}
        />
      </button>
      <dialog
        aria-label={label}
        ref={modal}
        onClose={() => {
          release();
          setDownload('');
        }}
        className="fixed inset-0 m-auto max-h-[94dvh] w-[94vw] max-w-xl rounded-3xl bg-[#fcfaf7] p-3 text-[#322529] backdrop:bg-black/70"
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <button type="button" className={pill} onClick={() => modal.current?.close()}>
            بستن
          </button>
          {download && !locked && (
            <a
              className="rounded-full bg-[#542536] px-5 py-3 text-sm text-white"
              href={download}
              download={(portrait ? 'portrait.' : 'style.') + extension}
            >
              دانلود عکس
            </a>
          )}
        </div>
        {download &&
          (before ? (
            <Compare before={before} after={download} />
          ) : (
            <img
              alt={label}
              src={download}
              className="max-h-[72dvh] w-full rounded-2xl object-contain"
            />
          ))}
        <p className="pt-2 text-center text-sm">{label}</p>
      </dialog>
    </>
  );
}

export default function PrivateBeta() {
  const { call, me } = useAdmin();
  const [state, setState] = useState<BetaState>();
  const [error, setError] = useState('');
  const activeId = useRef<string | undefined>(undefined);
  const [refresh, setRefresh] = useState(0);
  const [reference, setReference] = useState<{ id: string; photo: string }>();
  const [pending, setPending] = useState('');
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<BetaOptions['mode']>('tryon');
  const [category, setCategory] = useState<BetaOptions['category']>('top.shirt');
  const [files, setFiles] = useState<Partial<Record<Field, Photo>>>({});
  const [height, setHeight] = useState('');
  const [choice, setChoice] = useState(0);
  const [consent, setConsent] = useState(false);
  const [look, setLook] = useState<Look[]>();
  const [gallery, setGallery] = useState<PrivateGalleryItems>([]);
  const portrait = gallery.find((x) => x.id === 'portrait');
  const styles = gallery.filter((x) => x.id !== 'portrait');
  const [removeId, setRemoveId] = useState('');
  useEffect(() => {
    let live = true;
    void call(betaEndpoints.gallery)
      .then((items) => {
        if (live) setGallery(items);
      })
      .catch((err: unknown) => {
        if (live) setError(messageOf(err));
      });
    void call(buyerEndpoints.sizeProfile)
      .then((info) => {
        const cm = info.profile?.heightCm;
        if (live && cm) setHeight((old) => old || String(cm));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [call]);
  async function openStyle(id: string) {
    setBusy(true);
    setError('');
    try {
      const data = await call(betaEndpoints.openStyle, { id });
      setGallery((old) => old.map((x) => (x.id === id ? { ...x, image: data.image } : x)));
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }
  async function archive(key: string, index?: number) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (index !== undefined) {
        const updated = await call(betaEndpoints.keep, { id: key, index });
        setGallery(
          updated.map(
            (item) =>
              gallery.find((x) => x.id === item.id) ?? {
                ...item,
                image: state?.results?.[index]?.image ?? '',
              },
          ),
        );
      } else {
        const remaining = await call(betaEndpoints.forget, { id: key });
        setGallery(remaining.map((item) => gallery.find((x) => x.id === item.id) ?? item));
        if (key === 'portrait') {
          setFiles((old) => ({ ...old, person: undefined }));
          setConsent(false);
        }
        setRemoveId('');
      }
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }
  function selectPortrait() {
    if (!portrait) return;
    const data = portrait.image.split(',')[1];
    if (!data) return;
    const file = new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], {
      type: 'image/jpeg',
    });
    setFiles((old) => ({ ...old, person: { file, preview: portrait.image } }));
    setConsent(false);
  }
  const layered = mode === 'layers';
  const personal = mode === 'tryon' || layered;
  const fields: Field[] = personal
    ? layered
      ? ['person', 'upper', 'garment']
      : ['person', 'garment']
    : ['garment'];
  const labels = { person: 'عکس خودت', upper: 'بالاتنه', garment: layered ? 'شلوار' : 'عکس لباس' };
  const estimate = 1 + (layered ? 2 : 1) * (choice >= 2 ? 8 : choice === 1 ? 5 : 3);
  const running = state?.status === 'running' || !!pending;
  useEffect(() => {
    let live = true;
    let timer: number;
    let polls = 0;
    let failures = 0;
    async function read() {
      try {
        const data = await call(betaEndpoints.state);
        if (!live) return;
        if (pending && data.id !== pending && ++polls < 10) {
          timer = window.setTimeout(() => {
            void read();
          }, 1500);
          return;
        }
        failures = 0;
        if (activeId.current && activeId.current !== data.id) {
          setError(
            'نتیجهٔ درخواست قبلی در دسترس نیست. قبل از ارسال دوباره، ماندهٔ امروز را بررسی کن.',
          );
        } else if (activeId.current || pending) setError('');
        activeId.current = data.status === 'running' ? data.id : undefined;
        setState(data);
        setPending('');
        if (pending && data.id !== pending)
          setError('ثبت درخواست تأیید نشد. پیش از تلاش دوباره وضعیت را بررسی کن.');
        if (data.status === 'running')
          timer = window.setTimeout(() => {
            void read();
          }, 4500);
        else if (data.expires)
          timer = window.setTimeout(
            () => {
              void read();
            },
            Math.max(1000, data.expires - Date.now() + 500),
          );
        try {
          const raw = sessionStorage.getItem('beta-look');
          if (raw) {
            sessionStorage.removeItem('beta-look');
            const items = JSON.parse(raw) as Look[];
            setLook(
              items.filter((item) => {
                const url = new URL(item.url, location.origin);
                return (
                  url.origin === location.origin &&
                  url.pathname.startsWith('/public-media/') &&
                  url.pathname.endsWith('/w1200.webp')
                );
              }),
            );
          }
        } catch {
          /* uploads work without browser storage */
        }
      } catch (err) {
        if (live) {
          if ((pending || activeId.current) && ++failures <= 3) {
            timer = window.setTimeout(() => {
              void read();
            }, failures * 2500);
            return;
          }
          setError(messageOf(err));
          setState(undefined);
        }
      }
    }
    void read();
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [call, pending, refresh]);
  const suggestedTop = look?.find((x) => ['TOP', 'OUTER'].includes(x.slot));
  const suggestedBottom = look?.find((x) => x.slot === 'BOTTOM');
  async function selectOutfit() {
    if (!suggestedTop || !suggestedBottom) return;
    setBusy(true);
    setError('');
    setConsent(false);
    try {
      const [upper, garment] = await Promise.all(
        [suggestedTop, suggestedBottom].map(async (item) => {
          const url = new URL(item.url, location.origin);
          if (url.origin !== location.origin || !url.pathname.endsWith('/w1200.webp'))
            throw Error();
          const response = await fetch(url, {
            credentials: 'omit',
            redirect: 'error',
            referrerPolicy: 'no-referrer',
          });
          if (!response.ok) throw Error();
          return { ...(await prepare(await response.blob())), product: item.url };
        }),
      );
      if (!upper || !garment) throw Error();
      setMode('layers');
      setCategory(
        suggestedTop.slot === 'OUTER'
          ? 'outer.jacket'
          : /تی[‌ ]?شرت|پولو[‌ ]?شرت|تیشرت|t-shirt/i.test(suggestedTop.title)
            ? 'top.tshirt'
            : 'top.shirt',
      );
      setFiles((old) => ({ ...old, upper, garment }));
      if (!files.person && portrait) selectPortrait();
    } catch {
      setError('دریافت ست کامل نشد. لباس‌ها را جداگانه انتخاب کن.');
    } finally {
      setBusy(false);
    }
  }
  async function pick(field: Field, source: File | string, item?: Look) {
    setBusy(true);
    setError('');
    setConsent(false);
    setFiles((old) => ({ ...old, [field]: undefined }));
    try {
      let blob: Blob;
      if (typeof source === 'string') {
        const url = new URL(source, location.origin);
        if (url.origin !== location.origin || !url.pathname.endsWith('/w1200.webp')) throw Error();
        const response = await fetch(url, {
          credentials: 'omit',
          redirect: 'error',
          referrerPolicy: 'no-referrer',
        });
        if (!response.ok) throw Error();
        blob = await response.blob();
      } else blob = source;
      const photo = await prepare(blob);
      if (item && (!layered || field === 'upper'))
        setCategory(
          item.slot === 'BOTTOM'
            ? 'bottom.trousers'
            : item.slot === 'OUTER'
              ? 'outer.jacket'
              : /تی[‌ ]?شرت|پولو[‌ ]?شرت|تیشرت|t-shirt/i.test(item.title)
                ? 'top.tshirt'
                : 'top.shirt',
        );
      setFiles((old) => ({ ...old, [field]: item ? { ...photo, product: item.url } : photo }));
      setConsent(false);
    } catch {
      setError('عکس را دستی انتخاب کن. هر ضلع باید حداقل ۵۱۲ پیکسل باشد.');
    } finally {
      setBusy(false);
    }
  }
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!consent || busy || running) return;
    setBusy(true);
    setError('');
    try {
      const body = new FormData();
      for (const field of fields) {
        const photo = files[field];
        if (!photo) return;
        body.append(field, photo.file, field + '.jpg');
      }
      const { id } = await call(betaEndpoints.prepare, {
        mode,
        category,
        height: personal && height ? Number(height) : null,
        models: choice >= 2 ? [...models] : [models[choice === 1 ? 1 : 0]],
        ...(choice === 3 ? { fallback: true } : {}),
        consent: true,
      });
      const token = currentAccessToken();
      if (!token) throw Error();
      const sent = await fetch('/v1/admin/private-beta/upload/' + id, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token },
        body,
        cache: 'no-store',
      });
      if (!sent.ok) {
        setError(
          sent.status === 413
            ? 'حجم عکس زیاد است. یک عکس سبک‌تر انتخاب کن.'
            : sent.status === 429
              ? 'یک درخواست در حال پردازش است. کمی صبر کن.'
              : 'آپلود انجام نشد. اتصال و وضعیت ورود را بررسی کن.',
        );
        return;
      }
      // Reuse inputs in this tab only. Each new request requires fresh consent.

      setConsent(false);
      const original = personal ? files.person : files.garment;
      setReference(original ? { id, photo: original.preview } : undefined);
      setPending(id);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }
  async function update(index?: number, value?: keyof typeof feedback) {
    if (!state?.id || busy) return;
    setBusy(true);
    setError('');
    try {
      if (index !== undefined && value) {
        await call(betaEndpoints.feedback, { id: state.id, index, value });
        setState({
          ...state,
          results: state.results?.map((row, i) => (i === index ? { ...row, rating: value } : row)),
        });
      } else {
        await call(betaEndpoints.clear, { id: state.id });
        setReference(undefined);
        setState({ ...state, id: undefined, results: undefined, status: 'idle' });
      }
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }
  if (!state)
    return (
      <p role="status" className="p-6">
        {error || 'در حال بررسی دسترسی…'}
        {error && (
          <button
            className={pill}
            onClick={() => {
              setError('');
              setRefresh((n) => n + 1);
            }}
          >
            بررسی دوبارهٔ وضعیت
          </button>
        )}
      </p>
    );
  return (
    <main className="mx-auto max-w-3xl space-y-6 pb-32 leading-7 text-[#322529]" dir="rtl">
      <header className="space-y-4 rounded-3xl bg-[#f6f1eb] p-5 sm:p-8">
        <div className="flex items-center justify-between text-xs text-[#72394b]">
          <span>بتای خصوصی</span>
          <span className="tracking-widest">APINEX</span>
        </div>
        <h1 className="text-3xl font-bold">اتاق پرو</h1>
        {me.betaUntil && (
          <p className="text-sm leading-6">
            ورود اتاق پرو در این مرورگر تا{' '}
            {new Date(me.betaUntil).toLocaleDateString('fa-IR', {
              day: 'numeric',
              month: 'long',
              year: 'numeric',
              timeZone: 'Asia/Tehran',
            })}{' '}
            معتبر است. برای لغو، از کنسول خارج شو.
          </p>
        )}
        <Link
          href="/stylist"
          className="inline-flex items-center gap-2 text-sm underline underline-offset-4"
        >
          امروز چی بپوشم؟ <ArrowUpLeft size={17} />
        </Link>
        <div className="border-t border-black/10 pt-3 text-sm">
          سهمیهٔ امروز تا نیمه‌شب تهران · {fa(state.remaining)} از {fa(state.cap)} سنت
          <div className="mt-2 h-1 rounded-full bg-black/10">
            <div
              className="h-full rounded-full bg-[#74394f]"
              style={{ width: String((100 * state.remaining) / state.cap) + '%' }}
            />
          </div>
        </div>
      </header>
      {gallery.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-bold">آلبوم خصوصی من</h2>
          {styles.length >= 24 && (
            <p className="text-sm text-stone-600">
              هر ۲۴ جای آلبوم پر است. برای نگه‌داشتن نتیجهٔ جدید، قبل از درخواست بعدی آن را دانلود
              کن.
            </p>
          )}
          <div className="flex snap-x gap-3 overflow-x-auto pb-2">
            {[...(portrait ? [portrait] : []), ...styles].map((item) => (
              <article key={item.id} className="w-44 shrink-0 snap-start space-y-2 text-sm">
                {item.image ? (
                  <PrivatePreview
                    key={item.id}
                    image={item.image}
                    label={item.label}
                    portrait={item.id === 'portrait'}
                  />
                ) : (
                  <button
                    type="button"
                    className="flex aspect-[3/4] w-full flex-col items-center justify-center gap-3 rounded-2xl bg-[#f6f1eb] p-3"
                    disabled={busy}
                    onClick={() => void openStyle(item.id)}
                  >
                    <Camera size={24} />
                    <span>مشاهدهٔ عکس</span>
                  </button>
                )}
                <div className="flex items-center justify-between gap-1">
                  <span>{item.label}</span>
                  <button
                    type="button"
                    className="p-2"
                    aria-label={'حذف ' + item.label}
                    disabled={busy}
                    onClick={() => {
                      setRemoveId(item.id);
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
                {removeId === item.id && (
                  <div className="space-y-2">
                    <p>برای همیشه حذف شود؟</p>
                    <button className={pill} disabled={busy} onClick={() => void archive(item.id)}>
                      حذف
                    </button>
                    <button
                      className={pill}
                      onClick={() => {
                        setRemoveId('');
                      }}
                    >
                      انصراف
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
          <p className="text-xs text-stone-600">
            فقط برای تو · تا زمان حذف می‌ماند.{' '}
            {reference && reference.id === state.id
              ? 'برای مقایسهٔ قبل و بعد و دانلود روی عکس بزن.'
              : 'برای بزرگ‌نمایی و دانلود روی عکس بزن.'}
          </p>
        </section>
      )}
      {running ? (
        <p role="status" className="rounded-2xl bg-stone-100 p-4">
          در حال بررسی و ساخت تصویر… ممکن است چند دقیقه طول بکشد. درخواست را تکرار نکن.
        </p>
      ) : (
        state.id && (
          <section aria-live="polite" className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold">نتیجهٔ آخرین درخواست</h2>
              <button
                className="flex items-center gap-1 text-sm"
                disabled={busy}
                onClick={() => void update()}
              >
                <Trash2 size={16} /> حذف نتیجهٔ موقت
              </button>
            </div>
            {state.status !== 'done' && <p>{errors[state.status] ?? 'پردازش انجام نشد.'}</p>}
            {state.reason && (
              <p className="text-xs leading-6 text-neutral-600">
                مرحله: {stages[state.reason.stage] ?? state.reason.stage} · علت:{' '}
                {codes[state.reason.error] ?? <bdi dir="ltr">{state.reason.error}</bdi>}
                {state.reason.detail && (
                  <>
                    {' '}
                    (<bdi dir="ltr">{state.reason.detail}</bdi>)
                  </>
                )}
                {state.reason.tries !== undefined && <> · {fa(state.reason.tries)} تلاش</>}
                {state.reason.seconds !== undefined && <> · {fa(state.reason.seconds)} ثانیه</>}
                {state.reason.paid && <> · بررسی پولی</>}
              </p>
            )}
            <div
              className={
                state.results?.length === 2 ? 'grid gap-4 sm:grid-cols-2' : 'mx-auto max-w-md'
              }
            >
              {state.results?.map((row, i) => (
                <article key={row.model} className="space-y-3 rounded-2xl border p-3 text-sm">
                  <h3 className="font-bold" dir="ltr">
                    {row.model}
                  </h3>
                  {row.image ? (
                    <>
                      {row.status !== 'pass' && (
                        <p
                          role="status"
                          className="rounded-xl bg-amber-50 p-3 leading-7 text-amber-950"
                        >
                          {row.review_only
                            ? 'کنترل خودکار این تصویر را رد کرد. فقط برای داوری تو نمایش داده می‌شود: با دکمه‌های بازخورد بگو چهره یا لباس واقعاً ایراد دارد یا رد اشتباه بوده.'
                            : row.status === 'detail'
                              ? 'پیش‌نمایش تأییدنشده · احتمال تغییر طرح یا دوخت لباس وجود دارد.'
                              : 'پیش‌نمایش تأییدنشده · سرویس بررسی جزئیات پاسخ معتبر نداد.'}{' '}
                          {row.review_only
                            ? 'این عکس تحویل یا ذخیره نمی‌شود.'
                            : 'قبل از انتشار با مرجع مقایسه کن. این عکس در آلبوم ذخیره نمی‌شود.'}
                        </p>
                      )}
                      <PrivatePreview
                        key={state.id}
                        before={
                          reference && reference.id === state.id ? reference.photo : undefined
                        }
                        image={row.image}
                        label="نتیجهٔ ساخته‌شده با هوش مصنوعی"
                        full
                        locked={row.review_only}
                      />
                      <p>
                        ساخته‌شده با هوش مصنوعی ·{' '}
                        {reference && reference.id === state.id
                          ? row.review_only
                            ? 'برای مقایسهٔ قبل و بعد روی عکس بزن.'
                            : 'برای مقایسهٔ قبل و بعد و دانلود روی عکس بزن.'
                          : row.review_only
                            ? 'برای بزرگ‌نمایی روی عکس بزن.'
                            : 'برای بزرگ‌نمایی و دانلود روی عکس بزن.'}
                      </p>
                    </>
                  ) : (
                    <p>{errors[row.status] ?? 'مدل خروجی قابل نمایش نداد.'}</p>
                  )}
                  <p>
                    {fa(row.seconds)} ثانیه · حدود {fa(row.cents)} سنت برای تصویر
                  </p>
                  {row.face !== null && (
                    <p>
                      امتیاز شباهت چهره · <bdi>{fa(row.face)}</bdi> (بیشتر بهتر)
                    </p>
                  )}
                  {row.color !== null && <p>اختلاف رنگ (کمتر بهتر) ‌ {fa(row.color)}</p>}
                  {!!row.failed?.length && (
                    <p className="text-xs leading-6 text-neutral-600">
                      کنترل‌های ردکننده: {row.failed.map(checkLabel).join('، ')}
                    </p>
                  )}
                  {!!row.signers?.length && (
                    <p className="text-xs leading-6 text-neutral-600">
                      امضای منشأ فایل: {row.signers.map((s) => signerNames[s] ?? s).join('، ')}
                      {row.model === 'nano-banana-3' && row.signers.includes('openai') && (
                        <> · سرویس به‌جای مدل درخواستی مدل دیگری را اجرا کرده است</>
                      )}
                    </p>
                  )}
                  {row.detail && (
                    <p className="text-xs text-neutral-600">
                      کد سرویس: <bdi dir="ltr">{row.detail}</bdi>
                    </p>
                  )}
                  {row.image && (
                    <div className="flex flex-wrap gap-1">
                      <button
                        className={pill}
                        disabled={
                          busy ||
                          row.status !== 'pass' ||
                          styles.length >= 24 ||
                          styles.some((x) => x.image === row.image)
                        }
                        onClick={() => {
                          if (state.id) void archive(state.id, i);
                        }}
                      >
                        {row.status !== 'pass'
                          ? 'تأیید نشده'
                          : styles.some((x) => x.image === row.image)
                            ? 'ذخیره شد'
                            : styles.length >= 24
                              ? 'آلبوم پر است'
                              : 'ذخیره در آلبوم'}
                      </button>
                      {(Object.keys(feedback) as (keyof typeof feedback)[]).map((k) => (
                        <button
                          key={k}
                          className={pill}
                          disabled={busy}
                          aria-pressed={row.rating === k}
                          onClick={() => void update(i, k)}
                        >
                          {feedback[k]}
                        </button>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>
          </section>
        )
      )}
      {!running && (
        <form
          onSubmit={(e) => {
            void submit(e);
          }}
          className="space-y-6"
        >
          <fieldset disabled={busy} className="space-y-5">
            <legend className="mb-3 font-bold">چه تصویری می‌خواهی؟</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(Object.keys(modes) as BetaOptions['mode'][]).map((m) => (
                <button
                  key={m}
                  type="button"
                  className={pill}
                  aria-pressed={mode === m}
                  onClick={() => {
                    if (m === mode) return;
                    setMode(m);
                    if (m === 'layers' && category === 'bottom.trousers') setCategory('top.shirt');
                    setConsent(false);
                    setFiles((old) => {
                      const next: Partial<Record<Field, Photo>> = {};
                      if ((m === 'tryon' || m === 'layers') && old.person) next.person = old.person;
                      if (m === 'layers') {
                        if (old.garment)
                          next[category === 'bottom.trousers' ? 'garment' : 'upper'] = old.garment;
                      } else {
                        const product = layered ? old.upper : old.garment;
                        if (product) next.garment = product;
                      }
                      return next;
                    });
                  }}
                >
                  {modes[m]}
                </button>
              ))}
            </div>
            <p className="text-sm text-stone-600">
              {personal
                ? layered || category === 'bottom.trousers'
                  ? 'عکس تمام‌قد خودت از روبه‌رو، از سر تا کفش.'
                  : 'یک عکس از روبه‌رو، با نور طبیعی و چهرهٔ واضح.'
                : mode === 'shoot'
                  ? 'لباس روی یک مدل بزرگسال خیالی نمایش داده می‌شود.'
                  : 'عکس تمیز محصول با پس‌زمینهٔ ساده.'}{' '}
              لباس را کامل و با جزئیات واضح نشان بده.
            </p>
            <label className="block text-sm">
              {layered ? 'نوع لباس بالاتنه' : 'نوع لباس'}
              <select
                className="mt-1 block w-full rounded-xl border bg-white p-3"
                value={category}
                onChange={(e) => {
                  setConsent(false);
                  setCategory(e.target.value as BetaOptions['category']);
                }}
              >
                {Object.entries(categories)
                  .filter(([k]) => !layered || k !== 'bottom.trousers')
                  .map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
              </select>
            </label>
            {personal && portrait && (
              <button
                type="button"
                className="flex w-full items-center gap-3 rounded-2xl border p-3 text-sm text-[#542536]"
                onClick={selectPortrait}
              >
                <img className="h-16 w-12 rounded-lg object-cover" src={portrait.image} alt="" />
                {files.person?.preview === portrait.image
                  ? 'عکس من انتخاب شد ✓'
                  : 'استفاده از عکس ذخیره‌شدهٔ من'}
              </button>
            )}
            {look && (
              <div className="space-y-2 text-sm">
                <p>از پیشنهاد استایلیست انتخاب کن. نوع لباس را هم بررسی کن.</p>
                {look.length === 0 && <p>عکس قابل انتقال پیدا نشد. لباس را از گالری اضافه کن.</p>}
                {suggestedTop && suggestedBottom && (
                  <button
                    type="button"
                    className="block rounded-full bg-[#542536] px-5 py-3 text-white"
                    onClick={() => void selectOutfit()}
                  >
                    آماده‌سازی پروی ست دوتکه
                  </button>
                )}
                {look.map((item, i) => (
                  <button
                    type="button"
                    className={pill}
                    key={i}
                    aria-pressed={
                      files.garment?.product === item.url || files.upper?.product === item.url
                    }
                    onClick={() => {
                      void pick(
                        layered && item.slot !== 'BOTTOM' ? 'upper' : 'garment',
                        item.url,
                        item,
                      );
                    }}
                  >
                    <img
                      alt=""
                      className="inline-block h-9 w-8 rounded-xl object-cover me-2"
                      src={item.url}
                      referrerPolicy="no-referrer"
                    />
                    {item.title}
                  </button>
                ))}
              </div>
            )}
            <div
              className={
                'grid gap-2 ' + (layered ? 'grid-cols-3' : personal ? 'grid-cols-2' : 'grid-cols-1')
              }
            >
              {fields.map((field) => (
                <label
                  key={field}
                  className="relative flex min-h-36 cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl border border-dashed bg-stone-50 p-2 text-center text-sm focus-within:ring-2"
                >
                  {files[field] ? (
                    <img
                      src={files[field].preview}
                      alt=""
                      className="h-36 w-full rounded-xl object-contain"
                    />
                  ) : (
                    <Camera size={24} strokeWidth={1.4} />
                  )}
                  {labels[field]}
                  {files[field] && <Check size={16} />}
                  <input
                    className="absolute inset-0 w-full cursor-pointer opacity-0"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void pick(field, file);
                      e.target.value = '';
                    }}
                  />
                </label>
              ))}
            </div>
            {personal && (
              <label className="flex items-center justify-between gap-3 text-sm">
                قد به سانتی‌متر (اختیاری)
                <input
                  className="w-24 rounded-xl border p-2"
                  value={height}
                  onChange={(e) => {
                    setHeight(e.target.value);
                    setConsent(false);
                  }}
                  type="number"
                  inputMode="numeric"
                  min="130"
                  max="220"
                />
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              {[...names, 'مقایسهٔ هر دو', 'خودکار · نانو سپس فلر'].map((name, i) => (
                <button
                  type="button"
                  key={name}
                  className={pill}
                  aria-pressed={choice === i}
                  onClick={() => {
                    if (choice !== i) setConsent(false);
                    setChoice(i);
                  }}
                >
                  {name}
                </button>
              ))}
            </div>
            <p className="text-xs leading-6 text-stone-600">
              {choice === 3 && (
                <strong className="mb-2 block text-[#542536]">
                  اول نانو اجرا می‌شود. فقط اگر کیفیت تصویر کافی نباشد، فلر با عکس اصلی امتحان
                  می‌شود. در صورت خطای اتصال یا رد ایمنی، تلاش دوم انجام نمی‌شود. سقف این درخواست{' '}
                  {fa(estimate)} سنت است.
                </strong>
              )}
              سهمیهٔ روزانه سقف هزینه است. برای این درخواست باید دست‌کم {fa(estimate + 50)} سنت در
              APINEX موجود باشد. برای بررسی اولیه تا ۱ سنت کنار گذاشته می‌شود. خروجی ردشده هم ممکن
              است هزینه داشته باشد. نتیجه تا ۲۰ دقیقه یا تا درخواست بعدی در این صفحه می‌ماند.
            </p>
            <label className="flex items-start gap-3 text-sm leading-7">
              <input
                className="mt-1 size-5 shrink-0 accent-[#542536]"
                type="checkbox"
                checked={consent}
                onChange={(e) => {
                  setConsent(e.target.checked);
                }}
              />
              بزرگسالم، اجازهٔ استفاده از عکس‌ها را دارم و با ارسال آن‌ها به APINEX برای این درخواست
              موافقم.
            </label>
            <button
              type="submit"
              className="w-full rounded-full bg-[#542536] p-4 font-bold text-white disabled:opacity-50"
              disabled={
                busy || !consent || fields.some((f) => !files[f]) || estimate > state.remaining
              }
            >
              {estimate > state.remaining ? 'بودجه کافی نیست' : 'ساخت تصویر'} · حدود {fa(estimate)}{' '}
              سنت
            </button>
          </fieldset>
        </form>
      )}
      {error && (
        <p role="alert" className="text-red-800">
          {error}
        </p>
      )}
    </main>
  );
}
