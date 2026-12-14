'use client';
import {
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
import { Button, formatToman, toFaDigits } from '@stylist/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, authedCall, hasSignedInHint, messageOf } from '../../lib/api';
import { STYLIST_IDEAS, STYLIST_SAMPLES, useIdea } from '../../lib/ideas';

const TOMAN = 10n;
const toAscii = (s: string) =>
  s
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const label = (key: string, params?: Record<string, string>) =>
  t(`stylist.${key}` as MessageKey, params);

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
export function Stylist({ owned = [] }: { owned?: StylistSlot[] } = {}) {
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

  async function ask(patch: Partial<StylistNeed> = {}) {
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
    setBusy(true);
    setError(null);
    // A new request replaces the last answer: its question must not stay up next to a new error.
    setRes(null);
    try {
      const r = await api.call(stylistEndpoints.plan, { text, need: next });
      setRes(r);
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
  return (
    <div className="flex flex-col gap-4 px-4">
      {owned.length > 0 ? (
        <p
          className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900"
          data-testid="stylist-from-closet"
        >
          {t('closet.fromCloset', { slots: owned.map((s) => label(`slots.${s}`)).join('، ') })}
        </p>
      ) : null}
      <form
        className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm"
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
        <div className="flex flex-wrap items-center gap-2 text-xs" data-testid="stylist-samples">
          <span className="text-gray-500">{label('samplesLabel')}</span>
          {STYLIST_SAMPLES.map((s) => (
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
        <Button type="submit" loading={busy} data-testid="stylist-submit">
          {label('submit')}
        </Button>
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

      {res && !res.question ? <Understood res={res} /> : null}
      {res && !res.question ? <ExpertFeedback key={res.expert?.jobId ?? asked} res={res} /> : null}

      {res && !res.question && res.outfits.length === 0 ? (
        <p className="rounded-xl bg-white p-4 text-sm text-gray-700" data-testid="stylist-empty">
          {label(`empty.${res.empty ?? 'NOTHING_FITS'}`)}
        </p>
      ) : null}

      <div className="grid gap-3 md:grid-cols-3">
        {res?.outfits.map((o, index) => (
          <section
            key={o.kind}
            className="flex flex-col gap-3 rounded-xl bg-white p-3 shadow-sm"
            data-testid="stylist-outfit"
            data-kind={o.kind}
          >
            <h2 className="font-bold">{label(`kinds.${o.kind}`)}</h2>
            <ul className="flex flex-col gap-2">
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
                      className="truncate font-medium text-brand-700 underline"
                    >
                      {i.title}
                    </Link>
                    <span className="text-xs text-gray-600">
                      {[i.shopName, i.color, i.size ? toFaDigits(i.size) : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                    {i.sizes.length > 1 ? (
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
                        {t('discovery.externalBadge')}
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
            <dl className="grid grid-cols-2 gap-1 text-sm">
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
                    onClick={() => void buyWithAgent(o, index)}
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
      {res && res.outfits.length > 0 ? (
        <p className="text-xs text-gray-500">{label('note')}</p>
      ) : null}
    </div>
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
          onClick={() => { setState('reasons'); }}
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
                onClick={() => { setReasons((x) => (x.includes(r) ? x.filter((y) => y !== r) : [...x, r])); }
                }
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
            onChange={(e) => { setComment(e.target.value); }}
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
