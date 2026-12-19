'use client';
import { StyleBook, useStyleMemory } from './StyleMemory';
import { signals, outfitId, semanticTraits } from '../../lib/style-memory';
import {
  buyerEndpoints,
  stylistNeedSchema,
  stylistOutfitSchema,
  storefrontEndpoints,
  slotForCategory,
  STYLIST_OCCASIONS,
  type StylistNeed,
  type StylistSlot,
  type StylistOutfit,
  type StylistResponse,
  STYLIST_FEEDBACK_REASONS,
  agentEndpoints,
  stylistEndpoints,
  stylistExpertEndpoints,
} from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Modal, formatToman, toFaDigits } from '@stylist/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSignedIn } from '../../lib/buyer';
import { useWallet } from '../../lib/credits';
import { loadOffline, saveOffline } from '../../lib/offline';
import { LookFitting } from './LookFitting';
import { PreviewStrip } from './CompareFits';
import { Today } from './Today';
import { Album } from './Album';
import { Camera, Wallet, Bookmark, Shirt, SlidersHorizontal } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, authedCall, hasSignedInHint, messageOf } from '../../lib/api';
import { STYLIST_IDEAS, STYLIST_SAMPLES, useIdea } from '../../lib/ideas';

const TOMAN = 10n;
const toAscii = (s: string) =>
  s
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const label = (key: string, params?: Record<string, string>) =>
  t(`stylist.${key}` as MessageKey, params);

function canTransfer(item: StylistOutfit['items'][number]) {
  return (
    !item.external &&
    item.image?.colorName === item.color &&
    ['TOP', 'BOTTOM', 'OUTER'].includes(item.slot)
  );
}

function factText(f: StylistOutfit['facts'][number]): string {
  const p: Record<string, string> = {};
  for (const [k, v] of Object.entries(f.params)) {
    if (k.endsWith('Rial')) p[k] = formatToman(BigInt(v));
    else if (k === 'slots')
      p[k] = v
        .split(',')
        .map((s) => label(`slots.${s}`))
        .join('، ');
    else p[k] = toFaDigits(v);
  }
  return label(`facts.${f.code}`, p);
}

/**
 * The multi-shop stylist (M3.1, ADR 0029): the shopper writes what they need. The form holds only
 * what the shopper chose there (and the swap / «این را دارم» / cheaper buttons); what the server
 * understood from the text is shown on its own line and never sent back as a choice, so the next
 * request is read from its own text (owner, 1405/09/23: after «شال دخترونه» every request came
 * back empty because «women's + shawl» stuck to the form). Only the text is required (owner, 1405/09/22); every other field is optional. Each answer is checked on the server (price,
 * stock, size, budget) before it is shown; nothing here computes a price.
 */
const emptyOwned: StylistSlot[] = [];
const same = (a: StylistOutfit, b: StylistOutfit) =>
  a.items.map((i) => i.variantId).join(':') === b.items.map((i) => i.variantId).join(':');
export function Stylist({ owned = emptyOwned }: { owned?: StylistSlot[] } = {}) {
  const signed = useSignedIn();
  const memory = useStyleMemory(!!signed);
  const [beta, setBeta] = useState(false);
  const { wallet, reload } = useWallet(signed ? 'me' : null);
  const [quote, setQuote] = useState<number | null>(null);
  const [receipt, setReceipt] = useState<number | null>(null);
  const [album, setAlbum] = useState<StylistOutfit[]>([]);
  const [height, setHeight] = useState('');
  useEffect(() => {
    if (!signed) return;
    let live = true;
    void authedCall(buyerEndpoints.sizeProfile)
      .then((data) => {
        if (!live) return;
        setBeta(data.privateFitting === true);
        if (data.privateFitting && data.profile?.heightCm)
          setHeight((old) => old || String(data.profile?.heightCm));
      })
      .catch(() => {
        if (live) setBeta(false);
      });
    return () => {
      live = false;
    };
  }, [signed]);
  const [style, setStyle] = useState('');
  const [notice, setNotice] = useState('');
  const [anchorName, setAnchorName] = useState('');
  const retry = useRef<{ signature: string; key: string } | null>(null);
  const [review, setReview] = useState<number | null>(null);
  const settings = useRef<HTMLDetailsElement>(null);
  const answer = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  // M4.2: slots the buyer's closet already fills (from /account/closet); only the rest is offered.
  const [need, setNeed] = useState<Partial<StylistNeed>>(owned.length ? { owned } : {});
  const [budget, setBudget] = useState('');
  // The text of the last answer: a new text drops the swaps and «این را دارم» of the old one.
  const [asked, setAsked] = useState('');
  const [res, setRes] = useState<StylistResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const [buying, setBuying] = useState<number | null>(null);
  // An idea in the empty field, changing (owner, 1405/09/23: «هر داستانی رو ممکنه بنویسه»).
  const idea = useIdea(STYLIST_IDEAS, text === '');

  useEffect(() => {
    let live = true;
    void api
      .call(stylistEndpoints.quote)
      .then((q) => {
        if (live && q.enabled && q.credits > 0) setQuote(q.credits);
      })
      .catch(() => undefined);
    const saved = loadOffline<{
      need: Partial<StylistNeed>;
      style: string;
      budget: string;
      height: string;
    }>('preferences')?.value;
    const stored = stylistOutfitSchema.array().max(3).safeParse(loadOffline('looks')?.value);
    const params = new URLSearchParams(location.search);
    const slug = params.get('shop'),
      productId = params.get('piece'),
      color = params.get('color');
    const timer = setTimeout(() => {
      if (stored.success) setAlbum(stored.data);
      try {
        const pending = sessionStorage.getItem('room.return');
        if (pending) {
          const restored = stylistOutfitSchema.safeParse(JSON.parse(pending));
          if (restored.success)
            setAlbum((prev) =>
              [restored.data, ...prev.filter((o) => !same(o, restored.data))].slice(0, 3),
            );
          sessionStorage.removeItem('room.return');
        }
      } catch {
        /* Private browsing */
      }
      const parsed = stylistNeedSchema.partial().safeParse(saved?.need);
      if (saved && parsed.success) {
        setNeed({ ...parsed.data, owned });
        setBudget(saved.budget);
        setStyle(saved.style);
        if (saved.height) setHeight(saved.height);
      }
      if (slug && productId)
        void api
          .call(storefrontEndpoints.product, undefined, { params: { slug, productId } })
          .then((p) => {
            if (!live) return;
            const slot = slotForCategory(p.categoryId);
            if (!slot) {
              setError(t('fitting.noStyle'));
              return;
            }
            setAnchorName(p.title);
            setText(t('fitting.based'));
            setNeed((prev) => ({
              ...prev,
              items: [p.categoryId],
              anchor: { slot, productId, ...(color ? { color } : {}) },
              ...(p.gender === 'MALE' || p.gender === 'FEMALE' ? { gender: p.gender } : {}),
            }));
          })
          .catch((err: unknown) => {
            if (live) setError(messageOf(err));
          });
    }, 0);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [owned]);
  function save() {
    if (height && (!/^\d{3}$/.test(height) || Number(height) < 140 || Number(height) > 210)) {
      setNotice(t('errors.VALIDATION_FAILED'));
      return;
    }
    const { sizes, gender, coverage, colors, avoidColors, occasion } = need;
    saveOffline('preferences', {
      need: { sizes, gender, coverage, colors, avoidColors, occasion },
      style,
      budget,
      height,
    });
    setNotice(t('fitting.saved'));
  }
  function toggleLook(o: StylistOutfit) {
    const next = album.some((x) => same(x, o))
      ? album.filter((x) => !same(x, o))
      : [o, ...album].slice(0, 3);
    setAlbum(next);
    saveOffline('looks', next);
  }
  function prefer(o: StylistOutfit, like: boolean) {
    if (signed && memory.revision) {
      if (memory.enabled && memory.saved.learning) {
        void memory.vote(o, like);
        setNotice('وضعیت بازخورد را در دفتر سلیقه ببین.');
      } else setNotice('برای ثبت بازخورد، یادگیری را در دفتر سلیقه روشن کن.');
      return;
    }
    const colors = [...new Set(o.items.map((x) => x.color).filter(Boolean))].slice(0, 5);
    const merge = (a: string[] = []) => [...new Set([...colors, ...a])].slice(0, 5);
    const remove = (a: string[] = []) => a.filter((x) => !colors.includes(x));
    setNeed({
      ...need,
      colors: like ? merge(need.colors) : remove(need.colors),
      avoidColors: like ? remove(need.avoidColors) : merge(need.avoidColors),
    });
    const next = {
      colors: like ? merge(need.colors) : remove(need.colors),
      avoidColors: like ? remove(need.avoidColors) : merge(need.avoidColors),
    };
    const saved = loadOffline<{ need: Partial<StylistNeed> }>('preferences')?.value;
    if (saved) saveOffline('preferences', { ...saved, need: { ...saved.need, ...next } });
    setNotice(t(saved ? 'fitting.saved' : 'fitting.learn'));
  }
  /** M4.4: hand the outfit to the shopping agent; each shop is confirmed and paid on its page. */
  async function buyWithAgent(o: StylistOutfit, index: number) {
    if (!hasSignedInHint()) {
      router.push(`/login?next=${encodeURIComponent('/stylist')}`);
      return;
    }
    setBuying(index);
    setError(null);
    try {
      const plan = await authedCall(agentEndpoints.plan, {
        source: 'STYLIST',
        // ADR 0058: a radar brand's piece is bought on its own site, never by the agent.
        lines: o.items
          .filter((i) => !i.external)
          .map((i) => ({
            shopSlug: i.shopSlug,
            productId: i.productId,
            variantId: i.variantId,
            quantity: 1,
          })),
      });
      router.push(`/account/agent/${plan.id}`);
    } catch (err) {
      setError(messageOf(err));
      setBuying(null);
    }
  }

  async function ask(patch: Partial<StylistNeed> = {}, price?: number) {
    if (!text.trim()) {
      setRes(null);
      setError(label('questions.TEXT'));
      return;
    }
    const digits = toAscii(budget).replace(/\D/g, '');
    const fresh = text.trim() !== asked;
    const kept: Partial<StylistNeed> = fresh ? { ...need, exclude: [], owned } : need;
    const next: Partial<StylistNeed> = {
      ...kept,
      ...(digits ? { budgetRial: String(BigInt(digits) * TOMAN) } : {}),
      ...patch,
    };
    if (!digits && patch.budgetRial === undefined) delete next.budgetRial;
    if (busy) return;
    setBusy(true);
    setReview(null);
    setError(null);
    // A new request replaces the last answer: its question must not stay up next to a new error.
    setRes(null);
    try {
      setReceipt(null);
      const profile = signed && memory.revision && memory.enabled ? memory.saved : null;
      const { prefer, avoid } = signals(profile ?? { ...memory.saved, learning: false });
      const extras = profile
        ? [
            profile.note,
            ...profile.examples.map((e) => e.caption),
            semanticTraits(profile)
              .filter((word) => !avoid.includes(word))
              .join('، '),
          ]
            .filter(Boolean)
            .join('، ')
        : '';
      const query = [text, style].filter(Boolean).join(' ');
      const request = {
        text: (extras
          ? query + '\nسلیقهٔ کلی در صورت سازگاری با درخواست امروز: ' + extras
          : query
        ).slice(0, 500),
        need: profile ? { ...next, taste: { prefer, avoid } } : next,
      };
      let r: StylistResponse;
      if (price !== undefined) {
        const signature = JSON.stringify([request, price]);
        if (retry.current?.signature !== signature)
          retry.current = { signature, key: crypto.randomUUID() };
        const purchase = await authedCall(
          stylistEndpoints.expert,
          { ...request, credits: price },
          { headers: { 'Idempotency-Key': retry.current.key } },
        );
        retry.current = null;
        setReceipt(purchase.charged);
        r = purchase.result;
        void reload();
      } else r = await api.call(stylistEndpoints.plan, request);
      setRes(r);
      if (!r.question)
        requestAnimationFrame(() => answer.current?.scrollIntoView({ block: 'start' }));
      setAsked(text.trim());
      // Only the shopper's own choices stay; what was understood is shown, not kept.
      setNeed(next);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  const sizes = need.sizes ?? {};
  function currentVote(outfit: StylistOutfit) {
    if (!signed || !memory.enabled || !memory.saved.learning) return undefined;
    return memory.saved.votes.find((v) => v.id === outfitId(outfit))?.positive;
  }
  function matches(outfit: StylistOutfit) {
    const words = outfit.items.flatMap((i) => [i.color, i.title]).join(' ');
    const matched = res?.need.taste?.prefer.filter((term) => words.includes(term)).slice(0, 4);
    return matched?.length ? (
      <p className="text-sm text-[#704354]">هماهنگ با سلیقه‌ات · {matched.join('، ')}</p>
    ) : null;
  }
  return (
    <div className="flex flex-col gap-4 px-4">
      <nav className="room-links">
        <Link href="/visual">
          <Camera size={17} />
          {t('fitting.inspire')}
        </Link>
        <Link href="/account/closet">
          <Shirt size={17} />
          {t('fitting.closet')}
        </Link>
        <Link href="/account/credits">
          <Wallet size={17} />
          {wallet ? t('fitting.left', { n: toFaDigits(wallet.available) }) : t('fitting.wallet')}
        </Link>
      </nav>
      <PreviewStrip />
      <StyleBook signed={!!signed} memory={memory} />
      <Today signed={!!signed} onChoose={setText} />
      {anchorName && (
        <p className="flex items-center justify-between rounded-xl bg-brand-50 p-3">
          {anchorName}
          <button
            type="button"
            className="min-h-11 px-3"
            onClick={() => {
              setAnchorName('');
              setNeed({ ...need, items: [], anchor: undefined });
              setText('');
              window.history.replaceState(null, '', '/stylist');
            }}
          >
            {t('common.close')}
          </button>
        </p>
      )}
      {album.length > 0 && (
        <Album
          looks={album}
          onRemove={toggleLook}
          signed={!!signed}
          balance={wallet?.available ?? null}
          height={height}
        />
      )}
      {owned.length > 0 ? (
        <p
          className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900"
          data-testid="stylist-from-closet"
        >
          {t('closet.fromCloset', { slots: owned.map((s) => label(`slots.${s}`)).join('، ') })}
        </p>
      ) : null}
      <form
        className="stylist-form flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void ask();
        }}
      >
        <label className="flex flex-col gap-1 text-sm">
          <span>{label('textLabel')}</span>
          <textarea
            value={text}
            onChange={(e) => {
              setText(e.target.value);
            }}
            maxLength={500}
            rows={2}
            placeholder={t('discovery.ideaPrefix', { idea })}
            required
            aria-required="true"
            className={`rounded-lg border p-2 ${res?.question === 'TEXT' ? 'border-red-500' : 'border-gray-300'}`}
            data-testid="stylist-text"
          />
        </label>
        <Button type="submit" loading={busy} data-testid="stylist-submit">
          {quote ? t('fitting.plain') : label('submit')}
        </Button>
        {quote !== null && (
          <div className="col-span-full space-y-2">
            {signed ? (
              wallet && wallet.available < quote ? (
                <Link href="/account/credits">
                  {t('fitting.low')} · {t('fitting.wallet')}
                </Link>
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full"
                  disabled={busy || !wallet || !text.trim()}
                  onClick={() => void ask({}, quote)}
                  data-testid="stylist-expert"
                >
                  {t('fitting.analysis', { n: toFaDigits(quote) })}
                </Button>
              )
            ) : (
              <Link href="/login?next=%2Fstylist">
                {t('fitting.login')} · {t('fitting.analysis', { n: toFaDigits(quote) })}
              </Link>
            )}
            <p className="text-xs leading-6 text-gray-600">{t('fitting.explain')}</p>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 text-xs" data-testid="stylist-samples">
          <span className="text-gray-500">{label('samplesLabel')}</span>
          {STYLIST_SAMPLES.slice(0, 2).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                // Fills the field only: the shopper may change it before asking.
                setText(s);
              }}
              className="rounded-full bg-gray-100 px-3 py-1 text-gray-800 hover:bg-gray-200"
              data-testid="stylist-sample"
            >
              {s}
            </button>
          ))}
        </div>
        <details ref={settings} className="look-settings">
          <summary>
            <SlidersHorizontal size={16} className="me-2 inline" />
            {t('fitting.me')}
            {budget ||
            Object.keys(sizes).length ||
            need.occasion ||
            need.gender ||
            need.coverage === 'MODEST'
              ? ' •'
              : ''}
          </summary>
          <div className="flex flex-col gap-4 py-3">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              <label className="flex flex-col gap-1 text-sm">
                <span>{label('budget')}</span>
                <input
                  inputMode="numeric"
                  value={budget}
                  onChange={(e) => {
                    setBudget(e.target.value);
                  }}
                  className="h-10 rounded-lg border border-gray-300 p-2"
                  data-testid="stylist-budget"
                />
              </label>
              {(['TOP', 'BOTTOM', 'SHOES'] as const).map((g) => (
                <label key={g} className="flex flex-col gap-1 text-sm">
                  <span>{label(`size.${g}`)}</span>
                  <input
                    value={sizes[g] ?? ''}
                    maxLength={12}
                    onChange={(e) => {
                      const v = toAscii(e.target.value).trim().toUpperCase();
                      const rest = Object.fromEntries(
                        Object.entries(sizes).filter(([k]) => k !== g),
                      ) as StylistNeed['sizes'];
                      setNeed({ ...need, sizes: v ? { ...rest, [g]: v } : rest });
                    }}
                    className="h-10 rounded-lg border border-gray-300 p-2"
                    data-testid={`stylist-size-${g}`}
                  />
                </label>
              ))}
            </div>
            <div className="preference-fields">
              <label>
                {t('fitting.height')}
                <input
                  inputMode="numeric"
                  maxLength={3}
                  value={height}
                  onChange={(e) => {
                    setHeight(toAscii(e.target.value).replace(/\D/g, ''));
                  }}
                />
              </label>
              <label>
                {t('fitting.style')}
                <input
                  value={style}
                  maxLength={50}
                  onChange={(e) => {
                    setStyle(e.target.value);
                  }}
                />
              </label>
              {(['colors', 'avoidColors'] as const).map((key) => (
                <label key={key}>
                  {t(key === 'colors' ? 'fitting.favorite' : 'fitting.avoid')}
                  <ColorField
                    value={need[key] ?? []}
                    onChange={(list) => {
                      setNeed((prev) => ({ ...prev, [key]: list }));
                    }}
                  />
                </label>
              ))}
            </div>
            <p className="text-xs">{t('fitting.hint')}</p>
            <fieldset className="flex flex-wrap gap-2 text-sm">
              <legend className="mb-1 text-gray-700">{label('occasion')}</legend>
              {STYLIST_OCCASIONS.map((o) => (
                <button
                  key={o}
                  type="button"
                  aria-pressed={need.occasion === o}
                  onClick={() => {
                    // Optional: a second click clears it.
                    setNeed({ ...need, occasion: need.occasion === o ? null : o });
                  }}
                  className={`rounded-full px-3 py-1 ${need.occasion === o ? 'bg-brand-600 text-white' : 'bg-gray-100 text-gray-800'}`}
                  data-testid={`stylist-occasion-${o}`}
                >
                  {label(`occasions.${o}`)}
                </button>
              ))}
            </fieldset>
            <fieldset className="flex flex-wrap items-center gap-3 text-sm">
              <legend className="mb-1 text-gray-700">{label('gender')}</legend>
              {(['FEMALE', 'MALE'] as const).map((g) => (
                <label key={g} className="flex items-center gap-1">
                  <input
                    type="radio"
                    name="stylist-gender"
                    checked={need.gender === g}
                    onChange={() => {
                      setNeed({ ...need, gender: g });
                    }}
                    // Optional like the occasion: a second click clears it.
                    onClick={() => {
                      if (need.gender === g) setNeed({ ...need, gender: null });
                    }}
                    data-testid={`stylist-gender-${g}`}
                  />
                  {label(`genders.${g}`)}
                </label>
              ))}
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={need.coverage === 'MODEST'}
                  onChange={(e) => {
                    setNeed({ ...need, coverage: e.target.checked ? 'MODEST' : 'ANY' });
                  }}
                />
                {label('modest')}
              </label>
            </fieldset>
            <p className="text-xs leading-6">{t('fitting.local')}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" onClick={save}>
                {t('fitting.save')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setNeed({ owned });
                  setHeight('');
                  setBudget('');
                  setStyle('');
                  setAnchorName('');
                  saveOffline('preferences', null);
                  setNotice('');
                }}
              >
                {t('fitting.forget')}
              </Button>
            </div>
          </div>
        </details>
        {notice && (
          <p role="status" className="text-xs text-brand-700">
            {notice}
          </p>
        )}
        {res?.question ? (
          <p role="status" className="text-sm text-red-700" data-testid="stylist-question">
            {label(`questions.${res.question}`)}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        ) : null}
      </form>

      <div ref={answer} className="scroll-mt-4" aria-live="polite">
        {receipt !== null && (
          <p className="mb-3 text-sm">
            {receipt ? t('fitting.charged', { n: toFaDigits(receipt) }) : t('fitting.free')}
          </p>
        )}
        {res && !res.question ? <Understood res={res} /> : null}
      </div>
      {res && !res.question ? <ExpertFeedback key={res.expert?.jobId ?? asked} res={res} /> : null}

      {res && !res.question && res.outfits.length === 0 ? (
        <p className="rounded-xl bg-white p-4 text-sm text-gray-700" data-testid="stylist-empty">
          {label(`empty.${res.empty ?? 'NOTHING_FITS'}`)}
        </p>
      ) : null}

      <div className="outfit-list grid gap-5 md:grid-cols-2">
        {res?.outfits.map((o, index) => (
          <section
            key={o.kind}
            className="outfit-card flex flex-col gap-3 rounded-xl bg-white p-3 shadow-sm"
            data-testid="stylist-outfit"
            data-kind={o.kind}
          >
            <h2 className="font-bold">{label(`kinds.${o.kind}`)}</h2>
            {matches(o)}
            <div className="look-tools">
              <button
                type="button"
                aria-pressed={album.some((x) => same(x, o))}
                onClick={() => {
                  toggleLook(o);
                }}
              >
                <Bookmark size={16} />
                {t(album.some((x) => same(x, o)) ? 'fitting.unpin' : 'fitting.pin')}
              </button>
              <button
                type="button"
                disabled={memory.busy}
                aria-pressed={currentVote(o) === true}
                onClick={() => {
                  prefer(o, true);
                }}
              >
                {signed && memory.revision ? 'این ست را دوست دارم' : t('fitting.palette')}
              </button>
              <button
                type="button"
                disabled={memory.busy}
                aria-pressed={currentVote(o) === false}
                onClick={() => {
                  prefer(o, false);
                }}
              >
                {t('fitting.dislike')}
              </button>
            </div>
            <ul className="look-pieces">
              {o.items.map((i) => (
                <li key={i.variantId} className="flex gap-2" data-testid="stylist-item">
                  {i.image ? (
                    // eslint-disable-next-line @next/next/no-img-element -- public-media thumbnail
                    <img
                      src={i.image.w400}
                      alt=""
                      width={64}
                      height={85}
                      loading="lazy"
                      className="h-[85px] w-16 shrink-0 rounded-lg object-cover"
                    />
                  ) : (
                    <span className="h-[85px] w-16 shrink-0 rounded-lg bg-gray-100" />
                  )}
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
                    <span className="text-xs text-gray-500">{label(`slots.${i.slot}`)}</span>
                    <Link
                      href={
                        i.external
                          ? `/r/${encodeURIComponent(i.productId)}`
                          : `/s/${encodeURIComponent(i.shopSlug)}/p/${encodeURIComponent(i.productId)}`
                      }
                      className="line-clamp-2 font-semibold text-gray-900"
                    >
                      {i.title}
                    </Link>
                    <span className="text-xs text-gray-600">
                      {[i.shopName, i.color].filter(Boolean).join(' · ')}
                    </span>
                    {!i.external && i.image?.colorName && i.image.colorName !== i.color && (
                      <span className="text-xs text-stone-600">
                        {t('storefront.colorPhotoNotice', {
                          selected: i.color,
                          shown: i.image.colorName,
                        })}
                      </span>
                    )}
                    {!i.external && i.sizes.length > 0 ? (
                      <span className="text-xs text-gray-500" data-testid="stylist-item-sizes">
                        {t('stylist.sizesAvailable', {
                          sizes: i.sizes.map((x) => toFaDigits(x)).join('، '),
                        })}
                      </span>
                    ) : null}
                    {i.external ? (
                      <span
                        className="w-fit rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-600"
                        data-testid="stylist-item-external"
                      >
                        {t('discovery.externalBadge')} · {t('editorial.external')}
                      </span>
                    ) : null}
                    <span>{formatToman(BigInt(i.priceRial))}</span>
                    <span className="flex gap-3 text-xs">
                      <button
                        type="button"
                        className="text-brand-700 underline"
                        onClick={() =>
                          void ask({ exclude: [...(need.exclude ?? []), i.productId] })
                        }
                        data-testid="stylist-swap"
                      >
                        {label('swap')}
                      </button>
                      <button
                        type="button"
                        className="text-gray-600 underline"
                        onClick={() =>
                          void ask({ owned: [...new Set([...(need.owned ?? []), i.slot])] })
                        }
                      >
                        {label('owned')}
                      </button>
                    </span>
                  </div>
                </li>
              ))}
            </ul>
            {o.items.some((i) => !i.external) && (
              <p className="text-xs text-gray-600">{t('editorial.review')}</p>
            )}
            <dl className="grid grid-cols-2 gap-1 text-sm">
              {o.items.some((i) => i.external) &&
                o.items.some((i) => !i.external) &&
                [false, true].map((external) => (
                  <div key={String(external)} className="col-span-2 flex justify-between gap-2">
                    <dt>{t(external ? 'editorial.outside' : 'editorial.amount')}</dt>
                    <dd>
                      {formatToman(
                        o.items.reduce(
                          (sum, i) =>
                            Boolean(i.external) === external ? sum + BigInt(i.priceRial) : sum,
                          0n,
                        ),
                      )}
                    </dd>
                  </div>
                ))}
              <dt className="text-gray-600">{label('items')}</dt>
              <dd>{formatToman(BigInt(o.itemsRial))}</dd>
              <dt className="text-gray-600">
                {label('shipping', { count: toFaDigits(o.shopCount) })}
              </dt>
              <dd>{formatToman(BigInt(o.shippingRial))}</dd>
              <dt className="font-bold">{label('total')}</dt>
              <dd className="font-bold" data-testid="stylist-total">
                {formatToman(BigInt(o.totalRial))}
              </dd>
            </dl>
            {signed && beta && o.items.some(canTransfer) ? (
              <Link
                href="/admin/private-beta"
                className="rounded-full bg-[#582839] px-4 py-3 text-center text-sm text-white"
                onClick={() => {
                  const items = o.items
                    .filter(canTransfer)
                    .map((i) => ({ title: i.title, slot: i.slot, url: i.image?.w1200 }));
                  try {
                    sessionStorage.setItem('beta-look', JSON.stringify(items));
                  } catch {
                    /* selection remains available by manual upload */
                  }
                }}
              >
                منو توش استایل کن · بتای خصوصی
              </Link>
            ) : (
              <LookFitting
                outfit={o}
                signed={!!signed}
                balance={wallet?.available ?? null}
                height={height}
              />
            )}
            <ul className="flex flex-col gap-1 text-xs text-gray-700">
              {o.facts.map((f) => (
                <li key={f.code}>{factText(f)}</li>
              ))}
            </ul>
            <Button
              variant="secondary"
              onClick={() => {
                // 85% of this outfit's total: the next answer is cheaper.
                const cheaper = (BigInt(o.totalRial) * 85n) / 100n;
                setBudget(toFaDigits((cheaper / TOMAN).toString()));
                void ask({ budgetRial: cheaper.toString() });
              }}
              data-testid="stylist-cheaper"
            >
              {label('cheaper')}
            </Button>
            {(() => {
              // ADR 0058: the agent orders only pieces of shops on the platform.
              const outside = o.items.filter((i) => i.external).length;
              if (outside === o.items.length) {
                return (
                  <p className="text-xs text-gray-600" data-testid="stylist-external-only">
                    {t('agent.externalOnly')}
                  </p>
                );
              }
              return (
                <>
                  <Button
                    loading={buying === index}
                    disabled={buying !== null}
                    onClick={() => {
                      setReview(index);
                    }}
                    data-testid="stylist-agent-buy"
                  >
                    {outside > 0 ? t('agent.buyRest') : t('agent.buy')}
                  </Button>
                  {outside > 0 ? (
                    <p className="text-xs text-gray-600" data-testid="stylist-external-note">
                      {t('agent.externalPieces', { count: toFaDigits(outside) })}
                    </p>
                  ) : null}
                  <p className="text-xs text-gray-500">{t('agent.buyHint')}</p>
                </>
              );
            })()}
          </section>
        ))}
      </div>
      {review !== null && res?.outfits[review] && (
        <Modal
          open
          onClose={() => {
            setReview(null);
          }}
          closeLabel={t('common.close')}
          title={t('editorial.reviewTitle')}
        >
          <ReviewItems
            outfit={res.outfits[review]}
            onConfirm={(outfit) => {
              setReview(null);
              void buyWithAgent(outfit, review);
            }}
          />
          <Button
            variant="secondary"
            onClick={() => {
              setReview(null);
              if (settings.current) settings.current.open = true;
              requestAnimationFrame(() =>
                settings.current
                  ?.querySelector<HTMLInputElement>('[data-testid=stylist-size-TOP]')
                  ?.focus(),
              );
            }}
          >
            {t('editorial.adjust')}
          </Button>
        </Modal>
      )}
      {res && res.outfits.length > 0 ? (
        <p className="text-xs text-gray-500">{label('note')}</p>
      ) : null}
    </div>
  );
}

/** No size is assumed. The agent rechecks price and availability when creating the plan. */
function ReviewItems({
  outfit,
  onConfirm,
}: {
  outfit: StylistOutfit;
  onConfirm: (outfit: StylistOutfit) => void;
}) {
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const items = outfit.items.filter((i) => !i.external);
  const rows = items.map((item) => {
    const options = item.choices?.length ? item.choices : [item];
    const selected = options.find((v) => v.variantId === chosen[item.variantId]);
    return { item, options, selected };
  });
  const complete = rows.every((row) => row.selected);
  return (
    <form
      className="mb-3 flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!complete) return;
        onConfirm({
          ...outfit,
          items: rows.map(({ item, selected }) => ({ ...item, ...selected })),
        });
      }}
    >
      <p className="text-sm">{t('editorial.review')}</p>
      {rows.map(({ item, options, selected }) => (
        <label key={item.variantId} className="flex flex-col gap-2 text-sm">
          <strong>{[item.title, item.color].filter(Boolean).join(' · ')}</strong>
          <select
            required
            value={selected?.variantId ?? ''}
            onChange={(e) => {
              setChosen({ ...chosen, [item.variantId]: e.target.value });
            }}
            className="min-h-12 rounded-lg border border-gray-300 bg-white px-2"
          >
            <option value="" disabled>
              {t('editorial.sizeNote')}
            </option>
            {options.map((v) => (
              <option key={v.variantId} value={v.variantId}>
                {[toFaDigits(v.size), formatToman(BigInt(v.priceRial))].filter(Boolean).join(' · ')}
              </option>
            ))}
          </select>
        </label>
      ))}
      {complete && (
        <p role="status" className="flex flex-wrap justify-between gap-2 text-sm">
          {t('editorial.amount')}
          <strong>
            {formatToman(rows.reduce((sum, row) => sum + BigInt(row.selected?.priceRial ?? 0), 0n))}
          </strong>
        </p>
      )}
      <Button type="submit" disabled={!complete}>
        {t('editorial.confirm')}
      </Button>
    </form>
  );
}

/** What the server read from the text and the form, and how the request was widened, if at all. */
function Understood({ res }: { res: StylistResponse }) {
  const n = res.need;
  // The shopper's own word and color for a named piece («جاگر مشکی»), else its category name.
  const pieces = n.items.map((c, i) =>
    [n.styles[c] ?? res.itemNames[i] ?? c, n.pieceColors[c]].filter(Boolean).join(' '),
  );
  const parts = [
    ...pieces,
    ...(n.gender ? [label(`genders.${n.gender}`)] : []),
    ...n.colors,
    ...(n.occasion ? [label(`occasions.${n.occasion}`)] : []),
    ...(n.coverage === 'MODEST' ? [label('modest')] : []),
    ...(n.budgetRial ? [label('upTo', { amount: formatToman(BigInt(n.budgetRial)) })] : []),
  ];
  const fb = res.fallback;
  return (
    <div className="flex flex-col gap-1 text-sm" data-testid="stylist-understood">
      {parts.length > 0 ? (
        <p className="text-gray-700">{label('understood', { parts: parts.join(' · ') })}</p>
      ) : null}
      {res.expert?.vibe ? (
        <p className="text-gray-600" data-testid="stylist-vibe">
          {label('vibe', { vibe: res.expert.vibe })}
        </p>
      ) : null}
      {fb?.occasion ? (
        <p className="rounded-lg bg-amber-50 p-2 text-amber-900" data-testid="stylist-fallback">
          {label('fallback.occasion', {
            asked: label(`occasions.${n.occasion ?? 'CASUAL'}`),
            used: label(`occasions.${fb.occasion}`),
          })}
        </p>
      ) : null}
      {fb?.itemOnly ? (
        <p className="rounded-lg bg-amber-50 p-2 text-amber-900" data-testid="stylist-fallback">
          {label('fallback.itemOnly', { items: res.itemNames.join('، ') })}
        </p>
      ) : null}
    </div>
  );
}

/** «درست فهمیدیم؟» (ADR 0061, rule 11): yes, or no with coded reasons and an optional note. */
function ExpertFeedback({ res }: { res: StylistResponse }) {
  const [state, setState] = useState<'ask' | 'reasons' | 'sent'>('ask');
  const [reasons, setReasons] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  async function send(helpful: boolean) {
    setState('sent');
    try {
      await api.call(stylistExpertEndpoints.feedback, {
        expertJobId: res.expert?.jobId ?? null,
        helpful,
        reasons: reasons as (typeof STYLIST_FEEDBACK_REASONS)[number][],
        ...(comment.trim() ? { comment: comment.trim() } : {}),
      });
    } catch {
      // Feedback is never in the way: a failed send is not shown.
    }
  }
  if (state === 'sent') {
    return (
      <p className="text-xs text-gray-600" data-testid="stylist-feedback-thanks">
        {label('expertFeedback.thanks')}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2 text-sm" data-testid="stylist-feedback">
      <div className="flex items-center gap-3">
        <span className="text-gray-700">{label('expertFeedback.ask')}</span>
        <button
          type="button"
          className="text-brand-700 underline"
          onClick={() => void send(true)}
          data-testid="stylist-feedback-yes"
        >
          {label('expertFeedback.yes')}
        </button>
        <button
          type="button"
          className="text-brand-700 underline"
          onClick={() => {
            setState('reasons');
          }}
          data-testid="stylist-feedback-no"
        >
          {label('expertFeedback.no')}
        </button>
      </div>
      {state === 'reasons' ? (
        <div className="flex flex-col gap-2 rounded-lg bg-white p-3">
          <div className="flex flex-wrap gap-2">
            {STYLIST_FEEDBACK_REASONS.map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={reasons.includes(r)}
                className={`rounded-full border px-3 py-1 text-xs ${
                  reasons.includes(r) ? 'border-brand-700 bg-brand-50' : 'border-gray-300'
                }`}
                onClick={() => {
                  setReasons((x) => (x.includes(r) ? x.filter((y) => y !== r) : [...x, r]));
                }}
                data-testid="stylist-feedback-reason"
              >
                {label(`expertFeedback.reasons.${r}`)}
              </button>
            ))}
          </div>
          <textarea
            className="rounded-lg border border-gray-300 p-2 text-sm"
            rows={2}
            maxLength={500}
            value={comment}
            onChange={(e) => {
              setComment(e.target.value);
            }}
          />
          <Button
            type="button"
            onClick={() => void send(false)}
            disabled={reasons.length === 0}
            data-testid="stylist-feedback-send"
          >
            {label('expertFeedback.send')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function ColorField({ value, onChange }: { value: string[]; onChange: (list: string[]) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      value={draft ?? value.join('، ')}
      onBlur={() => {
        setDraft(null);
      }}
      onChange={(e) => {
        setDraft(e.target.value);
        onChange(
          e.target.value
            .split(/[,،]/)
            .map((x) => x.trim().slice(0, 30))
            .filter(Boolean)
            .slice(0, 5),
        );
      }}
    />
  );
}
