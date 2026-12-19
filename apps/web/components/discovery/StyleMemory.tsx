'use client';
import {
  inspectStyle,
  visionKeys,
  visionGroups,
  visionTitles,
  type StyleVision,
  memoryEndpoints,
  type StyleMemory,
  type StylistOutfit,
} from '@stylist/contracts';
import Image from 'next/image';
import { useEffect, useState } from 'react';
import { authedCall } from '../../lib/api';
import { blankMemory, hues, recordVote, signals, styleTags } from '../../lib/style-memory';
import { Button, toFaDigits } from '@stylist/ui';
import Link from 'next/link';

const swatches = [
  '#1b191b',
  '#fff',
  '#878789',
  '#eadac2',
  '#714735',
  '#202d48',
  '#5588c8',
  '#367c59',
  '#bb3937',
  '#e599b2',
  '#83509b',
  '#e1b932',
  '#de762c',
  '#acadb0',
  '#cebd9f',
  '#81803e',
  '#8b243c',
];
const palette = [
  [25, 25, 25],
  [243, 243, 243],
  [130, 130, 130],
  [224, 205, 172],
  [113, 72, 48],
  [32, 46, 78],
  [65, 135, 202],
  [57, 124, 80],
  [190, 47, 44],
  [231, 146, 170],
  [132, 74, 148],
  [221, 180, 51],
  [224, 117, 43],
];
async function example(file: File) {
  if (!['image/jpeg', 'image/webp', 'image/png'].includes(file.type) || file.size > 12000000)
    throw Error();
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 280 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw Error();
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const counts = palette.map(() => 0);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let y = Math.floor(canvas.height * 0.27); y < canvas.height * 0.84; y += 4)
      for (let x = Math.floor(canvas.width * 0.3); x < canvas.width * 0.7; x += 4) {
        const idx = (y * canvas.width + x) * 4;
        const distances = palette.map((rgb) =>
          rgb.reduce((sum, c, i) => sum + (c - (pixels[idx + i] ?? 0)) ** 2, 0),
        );
        const k = distances.indexOf(Math.min(...distances));
        counts[k] = (counts[k] ?? 0) + 1;
      }
    const colors = hues
      .slice(0, palette.length)
      .map((name, i) => ({ name, count: counts[i] ?? 0 }))
      .filter((x) => x.count > counts.reduce((sum, n) => sum + n, 0) * 0.09)
      .sort((a, b) => b.count - a.count)
      .slice(0, 2)
      .map((x) => x.name);
    for (const q of [0.78, 0.62, 0.44, 0.28]) {
      const image = canvas.toDataURL('image/jpeg', q);
      if (image.length <= 18000) return { image, caption: '', palette: colors };
    }
    throw Error();
  } finally {
    bitmap.close();
  }
}
export function useStyleMemory(signed: boolean) {
  const [saved, setSaved] = useState<StyleMemory>(blankMemory);
  const [draft, setDraft] = useState<StyleMemory>(blankMemory);
  const [revision, setRevision] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [enabled, setEnabled] = useState(true);
  useEffect(() => {
    if (!signed) return;
    let live = true;
    void authedCall(memoryEndpoints.read)
      .then((r) => {
        if (!live) return;
        setSaved(r.profile ?? blankMemory);
        setDraft(r.profile ?? blankMemory);
        setRevision(r.revision);
        setReady(true);
      })
      .catch(() => {
        if (live) setMessage('خواندن سلیقه ممکن نشد. صفحه را دوباره باز کن.');
      });
    return () => {
      live = false;
    };
  }, [signed]);
  async function persist(profile: StyleMemory | null) {
    if (!ready || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const result = await authedCall(memoryEndpoints.save, { profile, revision });
      if (result.conflict) {
        setMessage('سلیقه در دستگاه دیگری تغییر کرده. صفحه را تازه کن.');
        return;
      }
      setSaved(result.profile ?? blankMemory);
      setDraft(result.profile ?? blankMemory);
      setRevision(result.revision);
      setMessage(
        profile ? 'در حسابت ذخیره شد. از پیشنهاد بعدی اثر می‌گذارد.' : 'سلیقه و سابقه پاک شدند.',
      );
    } catch {
      setMessage('ذخیره انجام نشد. اتصال را بررسی کن.');
    } finally {
      setBusy(false);
    }
  }
  async function vote(o: StylistOutfit, like: boolean) {
    if (!saved.learning || !enabled) return;
    if (saved !== draft) {
      setMessage('اول تغییرات سلیقه را ذخیره کن.');
      return;
    }
    await persist(recordVote(saved, o, like));
  }
  return {
    saved,
    draft,
    setDraft,
    ready,
    busy,
    message,
    setMessage,
    persist,
    vote,
    revision,
    enabled,
    setEnabled,
  };
}
const chip =
  'min-h-11 rounded-full border border-stone-300 px-3 py-2 text-sm aria-pressed:bg-[#542536] aria-pressed:text-white';
function OutfitReader({
  photo,
  onChange,
  working,
}: {
  photo: StyleMemory['examples'][number];
  onChange: (vision: StyleVision | undefined) => void;
  working: (flag: boolean) => void;
}) {
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState('');
  const [review, setReview] = useState<StyleVision>();
  const [consent, setConsent] = useState(false);
  async function analyze() {
    if (!consent || pending) return;
    setPending(true);
    working(true);
    setStatus('');
    try {
      const result = await authedCall(inspectStyle, { image: photo.image, consent: true });
      if (result.status === 'ok') {
        setReview(result.vision);
        setStatus(
          Object.keys(result.vision).length < 3
            ? 'فقط بخشی از ویژگی‌ها مشخص بود. گروه‌های دیگر را دستی کامل کن.'
            : 'برداشت اولیه آماده است. فقط ویژگی‌هایی را نگه دار که برای خودت می‌پسندی.',
        );
      } else
        setStatus(
          result.status === 'empty'
            ? 'لباس مشخصی پیدا نشد. عکسی با نور بهتر و نمای کامل انتخاب کن.'
            : result.status === 'invalid'
              ? 'عکس قابل خواندن نیست. دوباره اضافه کن.'
              : 'تحلیل رایگان فعلاً در دسترس نیست. می‌توانی ویژگی‌ها را دستی انتخاب کنی.',
        );
    } catch {
      setStatus('تحلیل انجام نشد. اتصال یا محدودیت درخواست را بررسی کن.');
    } finally {
      setPending(false);
      working(false);
      setConsent(false);
    }
  }
  return (
    <div className="mt-4 space-y-3 border-t border-stone-200 pt-4">
      <h4 className="font-bold">خوانش استایل از روی عکس</h4>
      {photo.vision && !review && (
        <div className="space-y-2 rounded-xl bg-[#f7f2eb] p-3">
          {visionKeys.map((k) =>
            photo.vision?.[k]?.length ? (
              <p key={k}>
                <strong>{visionTitles[k]}</strong> · {photo.vision[k].join('، ')}
              </p>
            ) : null,
          )}
        </div>
      )}
      {!review && (
        <>
          <label className="flex items-start gap-2 text-xs leading-6">
            <input
              className="mt-1 size-4 shrink-0 accent-[#542536]"
              type="checkbox"
              checked={consent}
              onChange={(e) => {
                setConsent(e.target.checked);
              }}
            />
            اجازه می‌دهم نسخهٔ کوچک همین عکس برای این تحلیل به APINEX ارسال شود. فقط عکس مجاز و بدون
            اطلاعات خصوصی انتخاب می‌کنم.
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={!consent || pending} onClick={() => void analyze()}>
              {pending ? 'در حال بررسی عکس…' : photo.vision ? 'تحلیل دوباره' : 'تحلیل رایگان عکس'}
            </Button>
            <button
              type="button"
              className={chip}
              onClick={() => {
                setStatus('');
                setReview(photo.vision ?? {});
              }}
            >
              {photo.vision ? 'اصلاح ویژگی‌ها' : 'انتخاب دستی'}
            </button>
            {photo.vision && (
              <button
                type="button"
                className="min-h-11 text-red-800"
                onClick={() => {
                  onChange(undefined);
                  setStatus('تحلیل از پیش‌نویس حذف شد.');
                }}
              >
                حذف تحلیل
              </button>
            )}
          </div>
        </>
      )}
      {status && (
        <p role="status" className="text-sm text-[#704354]">
          {status}
        </p>
      )}
      {review && (
        <div className="divide-y divide-stone-100">
          {visionKeys.map((k) => {
            const values = review[k] ?? [];
            return (
              <details key={k} className="py-2">
                <summary className="min-h-11 cursor-pointer py-2">
                  <strong>{visionTitles[k]}</strong>
                  <span className="block text-stone-600">
                    {values.join('، ') || 'انتخاب ویژگی'}
                  </span>
                </summary>
                <div className="flex flex-wrap gap-2 pb-3">
                  {visionGroups[k].map((word) => (
                    <button
                      type="button"
                      key={word}
                      className={chip}
                      aria-pressed={values.includes(word)}
                      disabled={!values.includes(word) && values.length >= 8}
                      onClick={() => {
                        setReview({
                          ...review,
                          [k]: values.includes(word)
                            ? values.filter((v) => v !== word)
                            : [...values, word],
                        });
                      }}
                    >
                      {word}
                    </button>
                  ))}
                </div>
              </details>
            );
          })}
          <p className="my-2 text-xs leading-6">
            جنس و فصل تخمینی‌اند. پس از تأیید، «ذخیره در حساب» را هم بزن.
          </p>
          <div className="flex flex-wrap gap-2 pt-3">
            <Button
              type="button"
              disabled={!Object.values(review).some((v) => v.length)}
              onClick={() => {
                onChange(review);
                setReview(undefined);
                setStatus('به پیش‌نویس اضافه شد. برای استفاده، دفتر را ذخیره کن.');
              }}
            >
              تأیید ویژگی‌ها
            </Button>
            <button
              className={chip}
              type="button"
              onClick={() => {
                setReview(undefined);
                setStatus('');
              }}
            >
              انصراف
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
export function StyleBook({
  memory: m,
  signed,
}: {
  memory: ReturnType<typeof useStyleMemory>;
  signed: boolean;
}) {
  const p = m.draft;
  const [working, setWorking] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const { positive, negative } = signals(p);
  const patch = (changes: Partial<StyleMemory>) => {
    m.setDraft({ ...p, ...changes });
    m.setMessage('');
  };
  const toggle = (values: string[], v: string) =>
    values.includes(v) ? values.filter((x) => x !== v) : [...values, v].slice(0, 8);
  const update = (i: number, changes: Partial<StyleMemory['examples'][number]>) => {
    patch({ examples: p.examples.map((e, j) => (i === j ? { ...e, ...changes } : e)) });
  };
  async function upload(file: File) {
    setWorking(true);
    try {
      patch({ examples: [...p.examples, await example(file)] });
    } catch {
      m.setMessage('یک عکس کوچک‌تر با فرمت JPG، PNG یا WebP انتخاب کن.');
    } finally {
      setWorking(false);
    }
  }
  return (
    <section
      id="taste"
      className="scroll-mt-24 rounded-3xl border border-[#e6ded6] bg-[#fcfaf7] p-4 text-sm leading-7 text-[#37292f] sm:p-6"
    >
      <details
        ref={(node) => {
          if (node && location.hash === '#taste' && !node.dataset.opened) {
            node.open = true;
            node.dataset.opened = '1';
          }
        }}
      >
        <summary className="cursor-pointer text-lg font-bold">
          دفتر سلیقهٔ من
          <span className="mt-1 block text-sm font-normal text-stone-600">
            {m.saved.tags.join(' · ') || 'سبک همیشگی، رنگ‌ها و عکس‌های الهام‌بخش'}
          </span>
        </summary>
        {!signed ? (
          <Link className="block py-4 font-bold underline" href="/login?next=%2Fstylist%23taste">
            برای ذخیرهٔ سلیقه وارد شو
          </Link>
        ) : !m.ready ? (
          <p>{m.message || 'در حال دریافت…'}</p>
        ) : (
          <fieldset disabled={m.busy || working} className="mt-5 space-y-6">
            <label className="block font-bold">
              چه چیزهایی را در استایلت دوست داری؟
              <textarea
                className="mt-2 block min-h-28 w-full rounded-2xl border bg-white p-3 font-normal"
                value={p.note}
                maxLength={350}
                placeholder="مثلاً برای روزمره شلوار راسته و پیراهن لینن آزاد دوست دارم. لوگوی بزرگ نمی‌پسندم."
                onChange={(e) => {
                  patch({ note: e.target.value });
                }}
              />
            </label>
            {(['tags', 'likes', 'avoids'] as const).map((k) => (
              <div key={k}>
                <h3 className="mb-2 font-bold">
                  {
                    {
                      tags: 'سبک و برش',
                      likes: 'رنگ‌های محبوب',
                      avoids: 'رنگ‌هایی که کمتر می‌خواهم',
                    }[k]
                  }{' '}
                  · {toFaDigits(String(p[k].length))} از ۸
                </h3>
                <div className="flex flex-wrap gap-2">
                  {(k === 'tags' ? styleTags : hues).map((x) => (
                    <button
                      type="button"
                      className={chip}
                      key={x}
                      aria-pressed={p[k].includes(x)}
                      disabled={!p[k].includes(x) && p[k].length >= 8}
                      onClick={() => {
                        patch({
                          [k]: toggle(p[k], x),
                          ...(k === 'tags'
                            ? {}
                            : k === 'likes'
                              ? { avoids: p.avoids.filter((y) => x !== y) }
                              : { likes: p.likes.filter((y) => x !== y) }),
                        });
                      }}
                    >
                      {k !== 'tags' && (
                        <span
                          aria-hidden
                          className="ml-2 inline-block size-3.5 rounded-full border border-stone-300 align-middle"
                          style={{ backgroundColor: swatches[hues.indexOf(x)] }}
                        />
                      )}
                      {x}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <div className="space-y-3">
              <h3 className="font-bold">سه تصویر برای الهام</h3>
              <p>
                رنگ‌های پیشنهادی از مرکز عکس روی دستگاهت استخراج می‌شوند. روی رنگ اشتباه بزن تا حذف
                شود. تحلیل پیشرفته اختیاری است. می‌توانی رنگ، برش، لباس‌ها، جزئیات دوخت و شیوهٔ
                ترکیبشان را پیش از ذخیره اصلاح کنی.
              </p>
              {p.examples.map((e, i) => (
                <div key={String(i) + e.image} className="rounded-2xl bg-white p-3">
                  <div className="flex gap-3">
                    <Image
                      unoptimized
                      width={210}
                      height={280}
                      src={e.image}
                      alt={'نمونهٔ ' + String(i + 1)}
                      className="h-36 w-1/3 rounded-xl object-contain"
                    />
                    <div className="min-w-0 flex-1 space-y-2">
                      <input
                        maxLength={90}
                        aria-label="ویژگی دلخواه این عکس"
                        placeholder="چه چیزی را دوست داری؟"
                        className="w-full rounded-xl border p-2"
                        value={e.caption}
                        onChange={(event) => {
                          update(i, { caption: event.target.value });
                        }}
                      />
                      <div className="flex flex-wrap gap-1">
                        {e.palette.map((c) => (
                          <button
                            type="button"
                            className={chip}
                            key={c}
                            onClick={() => {
                              update(i, { palette: e.palette.filter((v) => v !== c) });
                            }}
                          >
                            {c} ×
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        className="min-h-11 text-red-800"
                        onClick={() => {
                          patch({ examples: p.examples.filter((_, j) => i !== j) });
                        }}
                      >
                        حذف عکس
                      </button>
                    </div>
                  </div>
                  <OutfitReader
                    photo={e}
                    working={setWorking}
                    onChange={(vision) => {
                      update(i, { vision });
                    }}
                  />
                </div>
              ))}
              {p.examples.length < 3 && (
                <label className="block cursor-pointer rounded-2xl border border-dashed border-stone-400 p-4 text-center focus-within:ring">
                  {' '}
                  {working ? 'در حال بررسی…' : '+ افزودن عکس استایل'}
                  <input
                    type="file"
                    className="sr-only"
                    accept="image/jpeg,image/webp,image/png"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) void upload(file);
                    }}
                  />
                </label>
              )}
            </div>
            <div className="space-y-2 border-t pt-4">
              <label className="flex items-center gap-2 font-bold">
                <input
                  className="size-5 accent-[#542536]"
                  type="checkbox"
                  checked={p.learning}
                  onChange={(e) => {
                    patch({ learning: e.target.checked });
                  }}
                />
                از بازخوردهایم یاد بگیر
              </label>
              <p>
                ۱۶ ست آخر را به خاطر می‌سپارم. یک پسند برای تقویت و دو رأی منفی خالص برای کاهش یک
                ویژگی لازم است. با تکرار رأی روی همان ست، رأی قبلی پاک می‌شود. با توقف یادگیری،
                سابقه روی پیشنهادها اثر ندارد.
              </p>
              {positive.length > 0 && <p>بیشتر پیشنهاد شود · {positive.join('، ')}</p>}
              {negative.length > 0 && <p>کمتر پیشنهاد شود · {negative.join('، ')}</p>}
              {p.votes.length > 0 && (
                <details className="rounded-2xl bg-white px-3">
                  <summary className="cursor-pointer py-3">مرور بازخوردها و اصلاح یادگیری</summary>
                  {p.votes.map((vote, i) => (
                    <div
                      key={vote.id}
                      className="flex items-center justify-between gap-2 border-t py-2"
                    >
                      <div>
                        <p className="font-bold">
                          {vote.positive ? 'پسندیدم' : 'نپسندیدم'} · {toFaDigits(String(i + 1))}
                        </p>
                        <p>
                          {[...vote.colors, ...vote.terms].join('، ') || 'بدون ویژگی قابل تشخیص'}
                        </p>
                      </div>
                      <button
                        className="min-h-11 shrink-0 text-red-800"
                        type="button"
                        onClick={() => {
                          patch({ votes: p.votes.filter((v) => v.id !== vote.id) });
                        }}
                      >
                        حذف رأی
                      </button>
                    </div>
                  ))}
                </details>
              )}
              {p.votes.length > 0 && (
                <button
                  type="button"
                  className={chip}
                  onClick={() => {
                    patch({ votes: [] });
                  }}
                >
                  پاک کردن {toFaDigits(String(p.votes.length))} بازخورد
                </button>
              )}
            </div>
            <p className="text-xs leading-6">
              با ذخیره، این اطلاعات به حسابت متصل می‌شود. متن و توضیح نمونه‌ها ممکن است همراه
              درخواست تحلیل برای APINEX ارسال شود. اطلاعات هویتی ننویس.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" disabled={p === m.saved} onClick={() => void m.persist(p)}>
                ذخیره در حساب
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  m.setDraft(m.saved);
                  setConfirm(false);
                }}
              >
                انصراف
              </Button>
              {m.revision && (
                <button
                  type="button"
                  className="min-h-11 px-2 text-red-800"
                  onClick={() => {
                    if (confirm) {
                      void m.persist(null);
                      setConfirm(false);
                    } else setConfirm(true);
                  }}
                >
                  {confirm ? 'تأیید حذف کامل' : 'حذف دفتر'}
                </button>
              )}
            </div>
          </fieldset>
        )}
      </details>
      {signed && m.revision && (
        <label className="mt-3 flex items-center gap-2 border-t pt-3">
          <input
            type="checkbox"
            className="size-5 accent-[#542536]"
            checked={m.enabled}
            onChange={(e) => {
              m.setEnabled(e.target.checked);
            }}
          />
          اعمال سلیقه در پیشنهادهای این صفحه
        </label>
      )}
      {signed && m.message && (
        <p role="status" className="mt-2 font-medium">
          {m.message}
        </p>
      )}
    </section>
  );
}
