'use client';
import {
  type RadarAnswer,
  type RadarItem,
  type RadarSource,
  type RadarSources,
  adminRadarEndpoints,
} from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Input, formatJalali, formatToman, toFaDigits, useToast } from '@stylist/ui';
import Link from 'next/link';
import { type SubmitEvent, useCallback, useEffect, useState } from 'react';
import { Section } from '../../../components/admin/CreditsNav';
import { messageOf } from '../../../lib/api';
import { useAdmin } from '../../../lib/admin';

const label = (key: string, params?: Record<string, string>) =>
  t(`admin.radar.${key}` as MessageKey, params);

const EXAMPLES = ['example1', 'example2', 'example3', 'example4'] as const;
/** While a shop is being read, the list is reloaded this often. */
const POLL_MS = 15_000;

const toman = (rial: string | null) =>
  rial === null ? label('noPrice') : formatToman(BigInt(rial));
const date = (iso: string | null) => (iso ? formatJalali(new Date(iso), true) : label('never'));

/** «فهمیدیم: …»: what the rules read from the question, so a wrong reading is visible. */
function understoodLine(a: RadarAnswer): string {
  const u = a.understood;
  const parts = [
    ...u.intents.map((i) => label(`intent${i}`)),
    u.categoryName,
    u.gender ? label(`gender${u.gender}`) : null,
    u.color,
    u.size ? label('size', { size: u.size }) : null,
    u.minRial ? label('from', { price: toman(u.minRial) }) : null,
    u.maxRial ? label('upTo', { price: toman(u.maxRial) }) : null,
    u.words.length > 0 ? label('words', { words: u.words.join(' ') }) : null,
  ].filter((p): p is string => Boolean(p));
  return parts.length > 0
    ? label('understood', { parts: parts.join(' · ') })
    : label('understoodNothing');
}

function headline(a: RadarAnswer): string | null {
  const priced = a.items.filter((i) => i.priceRial !== null);
  const pick =
    a.sort === 'PRICE_DESC'
      ? priced[0]
      : a.understood.intents.includes('CHEAPEST')
        ? priced[0]
        : null;
  if (!pick) return null;
  return label(a.sort === 'PRICE_DESC' ? 'priciest' : 'cheapest', {
    title: pick.title,
    shop: pick.shopName,
    price: toman(pick.priceRial),
  });
}

function StatusBadge({ s }: { s: RadarSource }) {
  if (!s.enabled) return <span className="text-gray-400">{label('disabled')}</span>;
  if (!s.lastStatus) return <span className="text-gray-500">{label('never')}</span>;
  const color =
    s.lastStatus === 'OK'
      ? 'text-green-700'
      : s.lastStatus === 'FAILED'
        ? 'text-red-700'
        : s.lastStatus === 'RUNNING'
          ? 'text-blue-700'
          : 'text-amber-700';
  return (
    <span className={color} data-testid="radar-source-status">
      {label(`status${s.lastStatus}`)}
      {s.lastError ? ` — ${label(`err${s.lastError}`)}` : ''}
    </span>
  );
}

function ItemRow({ i }: { i: RadarItem }) {
  return (
    <tr className="border-t border-gray-100 align-top" data-testid="radar-item">
      <td className="py-2 pe-2">
        <span className="block font-medium" dir="auto">
          {i.title}
        </span>
        <span className="text-xs text-gray-500">
          {[i.gender ? label(`gender${i.gender}`) : null, ...i.colors, ...i.sizes]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </td>
      <td className="py-2 pe-2 whitespace-nowrap">{i.shopName}</td>
      <td className="py-2 pe-2 whitespace-nowrap">
        <span className="block">{toman(i.priceRial)}</span>
        {i.discountPercent !== null && i.regularRial ? (
          <span className="block text-xs text-green-700">
            {label('discount', { percent: toFaDigits(i.discountPercent) })} ·{' '}
            {label('wasPrice', { price: toman(i.regularRial) })}
          </span>
        ) : null}
      </td>
      <td className="py-2 pe-2 whitespace-nowrap">
        {i.inStock === null ? '—' : i.inStock ? label('inStock') : label('outOfStock')}
      </td>
      <td className="py-2 whitespace-nowrap">
        {/* A link only: the console never loads the shop's images or scripts (CLAUDE.md rule 9). */}
        <a
          href={i.url}
          target="_blank"
          rel="noopener noreferrer nofollow"
          referrerPolicy="no-referrer"
          className="text-blue-700 underline"
        >
          {label('open')}
        </a>
      </td>
    </tr>
  );
}

/** Market radar of the central console (ADR 0047): ask over the cached shops; refresh them. */
export default function AdminRadarPage() {
  const { call, canChange } = useAdmin();
  const toast = useToast();
  const [sources, setSources] = useState<RadarSources | null>(null);
  const [q, setQ] = useState('');
  const [answer, setAnswer] = useState<RadarAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(
    () =>
      call(adminRadarEndpoints.sources).then(
        (s) => {
          setSources(s);
          setError(null);
        },
        (err: unknown) => {
          setError(messageOf(err));
        },
      ),
    [call],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const anyRunning = sources?.sources.some((s) => s.lastStatus === 'RUNNING') ?? false;
  useEffect(() => {
    if (!anyRunning) return;
    const timer = setInterval(() => void load(), POLL_MS);
    return () => {
      clearInterval(timer);
    };
  }, [anyRunning, load]);

  async function ask(text: string) {
    const question = text.trim();
    if (!question) return;
    setBusy('ask');
    try {
      setAnswer(await call(adminRadarEndpoints.ask, undefined, { query: { q: question } }));
      setError(null);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(null);
    }
  }

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    void ask(q);
  }

  async function run(key: string, fn: () => Promise<string>) {
    setBusy(key);
    try {
      toast.show(await fn(), 'success');
      await load();
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(null);
    }
  }

  const refresh = (sourceId?: string) =>
    run(`refresh-${sourceId ?? 'all'}`, async () => {
      const r = await call(adminRadarEndpoints.refresh, sourceId ? { sourceId } : {});
      return r.started.length > 0
        ? label('refreshStarted', { count: toFaDigits(r.started.length) })
        : label('refreshRunning', { count: toFaDigits(r.running.length) });
    });

  const hours = toFaDigits(sources?.ttlHours ?? 6);
  const live = sources?.sources.reduce((n, s) => n + s.liveItems, 0) ?? 0;
  const top = answer ? headline(answer) : null;

  return (
    <div className="flex flex-col gap-4" data-testid="admin-radar-page">
      <Section title={label('title')}>
        <p className="text-xs text-gray-500">{label('hint', { hours })}</p>
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        ) : null}
        <form className="flex flex-col gap-2" onSubmit={submit}>
          <Input
            label={label('askLabel')}
            placeholder={label('askPlaceholder')}
            value={q}
            dir="auto"
            onChange={(e) => {
              setQ(e.target.value);
            }}
            data-testid="radar-question"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" loading={busy === 'ask'} data-testid="radar-ask">
              {label('ask')}
            </Button>
            {EXAMPLES.map((key) => (
              <button
                key={key}
                type="button"
                className="rounded-full bg-gray-100 px-3 py-1 text-xs text-gray-700"
                onClick={() => {
                  const text = label(key);
                  setQ(text);
                  void ask(text);
                }}
              >
                {label(key)}
              </button>
            ))}
          </div>
        </form>
        {sources && live === 0 && !answer ? (
          <p className="text-sm text-amber-700">{label('noData')}</p>
        ) : null}
      </Section>

      {answer ? (
        <Section title={label('items')} testId="radar-answer">
          <p className="text-sm text-gray-700" data-testid="radar-understood">
            {understoodLine(answer)}
          </p>
          {answer.relaxedWords.length > 0 ? (
            <p className="text-sm text-amber-700" data-testid="radar-relaxed">
              {label('relaxed', { words: answer.relaxedWords.join(' ') })}
            </p>
          ) : null}
          {answer.total === 0 ? (
            <p className="text-sm text-gray-500">
              {answer.searched === 0 ? label('noData') : label('noResults')}
            </p>
          ) : (
            <>
              {top ? (
                <p className="font-medium" data-testid="radar-headline">
                  {top}
                </p>
              ) : null}
              <p className="text-xs text-gray-500">
                {label('resultCount', {
                  count: toFaDigits(answer.total),
                  shops: toFaDigits(answer.byShop.length),
                  searched: toFaDigits(answer.searched),
                })}{' '}
                {answer.oldestFetchedAt
                  ? label('dataAge', { date: date(answer.oldestFetchedAt) })
                  : null}
              </p>
              {answer.byShop.length > 1 ||
              answer.understood.intents.some((i) => i === 'COMPARE' || i === 'WHO_HAS') ? (
                <div className="overflow-x-auto">
                  <h3 className="mb-1 text-sm font-bold">{label('byShop')}</h3>
                  <table className="w-full text-sm" data-testid="radar-by-shop">
                    <thead className="text-start text-xs text-gray-500">
                      <tr>
                        <th className="pe-2 text-start">{label('colShop')}</th>
                        <th className="pe-2 text-start">{label('colCount')}</th>
                        <th className="pe-2 text-start">{label('colInStock')}</th>
                        <th className="pe-2 text-start">{label('colMin')}</th>
                        <th className="pe-2 text-start">{label('colMedian')}</th>
                        <th className="text-start">{label('colMax')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {answer.byShop.map((s) => (
                        <tr key={s.sourceId} className="border-t border-gray-100">
                          <td className="py-1 pe-2">{s.shopName}</td>
                          <td className="py-1 pe-2">{toFaDigits(s.count)}</td>
                          <td className="py-1 pe-2">{toFaDigits(s.inStock)}</td>
                          <td className="py-1 pe-2 whitespace-nowrap">{toman(s.minRial)}</td>
                          <td className="py-1 pe-2 whitespace-nowrap">{toman(s.medianRial)}</td>
                          <td className="py-1 whitespace-nowrap">{toman(s.maxRial)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-xs text-gray-500">
                    <tr>
                      <th className="pe-2 text-start">{label('colTitle')}</th>
                      <th className="pe-2 text-start">{label('colShop')}</th>
                      <th className="pe-2 text-start">{label('colPrice')}</th>
                      <th className="pe-2 text-start">{label('colStock')}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {answer.items.map((i) => (
                      <ItemRow key={i.id} i={i} />
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Section>
      ) : null}

      <Section title={label('sources')} testId="radar-sources">
        <p className="text-xs text-gray-500">{label('sourcesHint', { hours })}</p>
        {canChange ? (
          <div>
            <Button
              variant="secondary"
              loading={busy === 'refresh-all'}
              onClick={() => void refresh()}
              data-testid="radar-refresh-all"
            >
              {label('refreshAll')}
            </Button>
          </div>
        ) : null}
        <ul className="flex flex-col divide-y divide-gray-100">
          {(sources?.sources ?? []).map((s) => (
            <li
              key={s.id}
              className="flex flex-wrap items-start justify-between gap-2 py-2"
              data-testid="radar-source"
            >
              <div className="flex min-w-0 flex-col gap-0.5 text-sm">
                <span className="font-medium">
                  {s.name}{' '}
                  <span className="text-xs text-gray-500" dir="ltr">
                    {s.domain}
                  </span>
                </span>
                <span className="text-xs">
                  <StatusBadge s={s} />
                </span>
                <span className="text-xs text-gray-500">
                  {label(`method${s.method}`)} ·{' '}
                  {label('liveItems', { count: toFaDigits(s.liveItems) })} ·{' '}
                  <span data-testid="radar-clicks">
                    {label('clicks30d', { count: toFaDigits(s.clicks30d) })}
                  </span>{' '}
                  · {s.lastRunAt ? label('lastRun', { date: date(s.lastRunAt) }) : label('never')}
                </span>
                {s.note ? <span className="text-xs text-gray-500">{s.note}</span> : null}
                <Link
                  href={`/admin/radar/${encodeURIComponent(s.id)}`}
                  className="text-xs text-brand-700"
                  data-testid="radar-report-link"
                >
                  {label('report')}
                </Link>
              </div>
              {canChange ? (
                <div className="flex gap-2">
                  {s.enabled ? (
                    <Button
                      variant="secondary"
                      loading={busy === `refresh-${s.id}`}
                      disabled={s.lastStatus === 'RUNNING'}
                      onClick={() => void refresh(s.id)}
                    >
                      {label('refresh')}
                    </Button>
                  ) : null}
                  <Button
                    variant="ghost"
                    loading={busy === `toggle-${s.id}`}
                    onClick={() =>
                      void run(`toggle-${s.id}`, async () => {
                        await call(
                          adminRadarEndpoints.updateSource,
                          { enabled: !s.enabled },
                          { params: { id: s.id } },
                        );
                        return label('saved');
                      })
                    }
                  >
                    {s.enabled ? label('disable') : label('enable')}
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
