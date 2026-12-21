'use client';
import {
  AI_PROVIDERS,
  type AiAccount,
  type AiAccountStrategy,
  type AiAccountUpdate,
  type AiProvider,
  type AiProviderView,
  aiAccountsEndpoints,
} from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Skeleton, formatJalali } from '@stylist/ui';
import { useCallback, useState } from 'react';
import { faN, useAdmin, useAdminData } from '../../../lib/admin';
import { messageOf } from '../../../lib/api';

/** ADR 0075: provider accounts of the Model Router (keys in Vault, never shown again). */

const tk = (key: string, vars?: Record<string, string | number>) =>
  t(`admin.aiAccounts.${key}` as MessageKey, vars);
/** A code from the server without a Persian text yet shows as the code, never a crash. */
const tkOr = (key: string, fallback: string, vars?: Record<string, string | number>) => {
  try {
    return tk(key, vars);
  } catch {
    return fallback;
  }
};
/** A text field of a submitted form, trimmed ('' when absent). */
const field = (fd: FormData, name: string) => {
  const v = fd.get(name);
  return typeof v === 'string' ? v.trim() : '';
};
const when = (iso: string | null) => (iso ? formatJalali(new Date(iso), true) : '—');

const HEALTH_STYLE: Record<AiAccount['health'], string> = {
  ok: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  low: 'bg-amber-50 text-amber-900 border-amber-200',
  quota: 'bg-amber-50 text-amber-900 border-amber-200',
  empty: 'bg-red-50 text-red-800 border-red-200',
  invalid: 'bg-red-50 text-red-800 border-red-200',
  error: 'bg-orange-50 text-orange-900 border-orange-200',
  unknown: 'bg-neutral-100 text-neutral-700 border-neutral-300',
};

/** Millionths of a dollar → $1.23 (provider money is shown as the provider reports it). */
function usd(micro: number | null) {
  return (
    <bdi dir="ltr" className="tabular-nums">
      {micro === null
        ? '—'
        : (micro / 1_000_000).toLocaleString('en-US', {
            style: 'currency',
            currency: 'USD',
            maximumFractionDigits: micro < 10_000_000 ? 4 : 2,
          })}
    </bdi>
  );
}

function reasonText(code: string | null): string | null {
  if (!code) return null;
  const http = /^HTTP (\d{3})$/.exec(code);
  if (http) return tk('reason_HTTP', { code: http[1] ?? '' });
  return tkOr(`reason_${code}`, code);
}

export default function Page() {
  const { canChange } = useAdmin();
  return canChange ? <Dashboard /> : <p>{tk('superOnly')}</p>;
}

function Dashboard() {
  const { call } = useAdmin();
  // The load time goes with the data: pauses and cooldowns are judged against it, not render time.
  const fetcher = useCallback(
    async () => ({ ...(await call(aiAccountsEndpoints.dashboard)), loadedAt: Date.now() }),
    [call],
  );
  const { data, error, reload } = useAdminData(fetcher);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);

  const run = useCallback(
    async (fn: () => Promise<unknown>, done?: string) => {
      setBusy(true);
      setNotice(null);
      try {
        await fn();
        if (done) setNotice({ text: done, ok: true });
        await reload();
      } catch (e) {
        setNotice({ text: messageOf(e), ok: false });
      } finally {
        setBusy(false);
      }
    },
    [reload],
  );

  return (
    <section className="space-y-6" aria-busy={busy}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl space-y-2">
          <h1 className="text-xl font-bold">{tk('title')}</h1>
          <p className="text-sm leading-7 text-neutral-600">
            {tk('intro', { minutes: faN(data?.checkIntervalMinutes ?? 10) })}
          </p>
          {data && (
            <p className="text-xs text-neutral-500">
              {data.lastSweepAt
                ? tk('lastSweep', { at: when(data.lastSweepAt) })
                : tk('neverSwept')}
            </p>
          )}
        </div>
        <Button
          variant="secondary"
          disabled={busy || !data}
          onClick={() => void run(() => call(aiAccountsEndpoints.checkAll))}
        >
          {busy ? tk('checking') : tk('checkAll')}
        </Button>
      </header>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <Skeleton className="h-64 w-full" />}
      {data?.vault === 'unavailable' && (
        <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">
          {tk('vaultDown')}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className={`rounded-xl p-3 text-sm ${notice.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-800'}`}
        >
          {notice.text}
        </p>
      )}
      {data && <AddForm busy={busy} run={run} />}
      {data?.providers.map((p) => (
        <ProviderSection key={p.provider} view={p} busy={busy} run={run} now={data.loadedAt} />
      ))}
    </section>
  );
}

type Run = (fn: () => Promise<unknown>, done?: string) => Promise<void>;

function AddForm({ busy, run }: { busy: boolean; run: Run }) {
  const { call } = useAdmin();
  const [provider, setProvider] = useState<AiProvider>('apinex');
  return (
    <form
      autoComplete="off"
      className="grid gap-3 rounded-2xl border bg-white p-4 sm:grid-cols-[10rem_1fr_2fr_auto] sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        const name = field(fd, 'name');
        const key = field(fd, 'key');
        form.reset();
        void run(() => call(aiAccountsEndpoints.add, { provider, name, key }), tk('added'));
      }}
    >
      <h2 className="font-bold sm:col-span-4">{tk('addTitle')}</h2>
      <label className="grid gap-1 text-sm">
        {tk('provider')}
        <select
          value={provider}
          onChange={(e) => {
            setProvider(e.target.value as AiProvider);
          }}
          className="min-h-11 rounded-xl border px-2"
          disabled={busy}
        >
          {(Object.keys(AI_PROVIDERS) as AiProvider[]).map((p) => (
            <option key={p} value={p}>
              {AI_PROVIDERS[p].title}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        {tk('name')}
        <input
          required
          name="name"
          maxLength={60}
          placeholder={tk('namePlaceholder')}
          className="min-h-11 rounded-xl border px-3"
          disabled={busy}
        />
      </label>
      <label className="grid gap-1 text-sm">
        {tk('key')}
        <input
          required
          name="key"
          dir="ltr"
          type="password"
          autoComplete="new-password"
          spellCheck={false}
          pattern="[!-~]{16,512}"
          className="min-h-11 rounded-xl border px-3"
          disabled={busy}
        />
      </label>
      <Button type="submit" disabled={busy}>
        {tk('add')}
      </Button>
      <p className="text-xs leading-6 text-neutral-500 sm:col-span-4">{tk('keyHelp')}</p>
    </form>
  );
}

function ProviderSection({
  view,
  busy,
  run,
  now,
}: {
  view: AiProviderView;
  busy: boolean;
  run: Run;
  now: number;
}) {
  const { call } = useAdmin();
  const [strategy, setStrategy] = useState<AiAccountStrategy>(view.strategy);
  const [low, setLow] = useState(String(view.lowBalanceMicroUsd / 1_000_000));
  const ids = view.accounts.map((a) => a.id);
  const move = (i: number, by: -1 | 1) => {
    const next = [...ids];
    const [item] = next.splice(i, 1);
    if (item === undefined) return;
    next.splice(i + by, 0, item);
    void run(() => call(aiAccountsEndpoints.reorder, { provider: view.provider, ids: next }));
  };
  return (
    <section className="space-y-4 rounded-2xl border bg-neutral-50 p-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg font-bold">{view.title}</h2>
          <p className="text-sm text-neutral-600">{view.description}</p>
        </div>
        <dl className="flex flex-wrap gap-4 text-sm">
          <div>
            <dt className="text-neutral-500">{tk('ready', { n: faN(view.ready) })}</dt>
          </div>
          <div>
            <dt className="text-neutral-500">{tk('totalBalance')}</dt>
            <dd className="font-semibold">{usd(view.totalBalanceMicroUsd)}</dd>
          </div>
          {view.totalRpm !== null && (
            <div>
              <dt className="text-neutral-500">{tk('totalRpm')}</dt>
              <dd className="font-semibold">{tk('rpm', { n: faN(view.totalRpm) })}</dd>
            </div>
          )}
        </dl>
      </header>
      {view.envFallback && (
        <p className="rounded-xl bg-sky-50 p-3 text-sm text-sky-900">{tk('envFallback')}</p>
      )}
      <form
        className="flex flex-wrap items-end gap-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          const usdValue = Number(low);
          if (!Number.isFinite(usdValue) || usdValue < 0) return;
          void run(
            () =>
              call(
                aiAccountsEndpoints.policy,
                { strategy, lowBalanceMicroUsd: Math.round(usdValue * 1_000_000) },
                { params: { provider: view.provider } },
              ),
            tk('policySaved'),
          );
        }}
      >
        <label className="grid gap-1">
          {tk('strategy')}
          <select
            value={strategy}
            onChange={(e) => {
              setStrategy(e.target.value as AiAccountStrategy);
            }}
            className="min-h-10 rounded-xl border bg-white px-2"
            disabled={busy}
          >
            <option value="PRIORITY">{tk('strategy_PRIORITY')}</option>
            <option value="ROUND_ROBIN">{tk('strategy_ROUND_ROBIN')}</option>
          </select>
        </label>
        <label className="grid gap-1">
          {tk('lowThreshold')}
          <input
            dir="ltr"
            inputMode="decimal"
            value={low}
            onChange={(e) => {
              setLow(e.target.value);
            }}
            className="min-h-10 w-28 rounded-xl border bg-white px-2"
            disabled={busy}
          />
        </label>
        <Button type="submit" variant="secondary" disabled={busy}>
          {tk('savePolicy')}
        </Button>
        <p className="basis-full text-xs leading-6 text-neutral-500">{tk('strategyHelp')}</p>
      </form>
      {view.accounts.length === 0 && <p className="text-sm text-neutral-500">{tk('noAccounts')}</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        {view.accounts.map((a, i) => (
          <AccountCard
            key={a.id}
            account={a}
            busy={busy}
            run={run}
            now={now}
            first={i === 0}
            last={i === view.accounts.length - 1}
            onMove={(by) => {
              move(i, by);
            }}
          />
        ))}
      </div>
    </section>
  );
}

function AccountCard({
  account: a,
  busy,
  run,
  now,
  first,
  last,
  onMove,
}: {
  account: AiAccount;
  busy: boolean;
  run: Run;
  now: number;
  first: boolean;
  last: boolean;
  onMove: (by: -1 | 1) => void;
}) {
  const { call } = useAdmin();
  const [rotating, setRotating] = useState(false);
  const params = { params: { id: a.id } };
  const paused = a.pausedUntil !== null && new Date(a.pausedUntil).getTime() > now;
  const cooling = a.cooldownUntil !== null && new Date(a.cooldownUntil).getTime() > now;
  const freeCooling = a.freeCooldownUntil !== null && new Date(a.freeCooldownUntil).getTime() > now;
  const update = (body: AiAccountUpdate) =>
    run(() => call(aiAccountsEndpoints.update, body, params), tk('saved'));
  const reason = reasonText(a.healthMessage);
  return (
    <article
      className={`space-y-3 rounded-2xl border bg-white p-4 ${a.enabled && !paused ? '' : 'opacity-70'}`}
      data-testid={`ai-account-${a.id}`}
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-bold">{a.name}</h3>
          <p className="text-xs text-neutral-500">
            <bdi dir="ltr">{a.maskedKey}</bdi> · {tk('priority', { n: faN(a.priority) })}
          </p>
        </div>
        <div className="flex flex-wrap gap-1 text-xs">
          {!a.enabled && <span className="rounded-full border px-2 py-1">{tk('disabled')}</span>}
          {paused && (
            <span className="rounded-full border px-2 py-1">
              {tk('pausedUntil', { at: when(a.pausedUntil) })}
            </span>
          )}
          <span className={`rounded-full border px-2 py-1 ${HEALTH_STYLE[a.health]}`}>
            {tk(`health_${a.health}`)}
          </span>
        </div>
      </header>
      {reason && <p className="text-sm text-neutral-700">{reason}</p>}
      {cooling && (
        <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
          {tk('cooldown', {
            at: when(a.cooldownUntil),
            reason: tkOr(`cooldown_${a.cooldownReason ?? 'rate'}`, a.cooldownReason ?? ''),
          })}
        </p>
      )}
      {freeCooling && (
        <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
          {tk('freeCooldown', { at: when(a.freeCooldownUntil) })}
        </p>
      )}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        <dt className="text-neutral-500">{tk('balance')}</dt>
        <dd>{usd(a.balanceMicroUsd)}</dd>
        <dt className="text-neutral-500">{tk('reserved')}</dt>
        <dd>{usd(a.reservedMicroUsd)}</dd>
        <dt className="text-neutral-500">{tk('spent')}</dt>
        <dd>{usd(a.spentMicroUsd)}</dd>
        {a.plan && (
          <>
            <dt className="text-neutral-500">{tk('plan')}</dt>
            <dd>
              <bdi dir="ltr">{a.plan}</bdi>{' '}
              {a.planExpiresAt && tk('planUntil', { date: when(a.planExpiresAt) })}
            </dd>
          </>
        )}
        {a.quotaLimit !== null && (
          <>
            <dt className="text-neutral-500">{tk('quota')}</dt>
            <dd>
              {tk('quotaLeft', {
                left: faN(a.quotaRemaining ?? 0),
                limit: faN(a.quotaLimit),
              })}
            </dd>
          </>
        )}
        {a.rpm !== null && (
          <>
            <dt className="text-neutral-500">RPM</dt>
            <dd>{tk('rpm', { n: faN(a.rpm) })}</dd>
          </>
        )}
        {a.freeUsable !== null && (
          <>
            <dt className="text-neutral-500">{tk('freeModels')}</dt>
            <dd>{a.freeUsable ? tk('usable') : tk('notUsable')}</dd>
          </>
        )}
        {a.paidUsable !== null && (
          <>
            <dt className="text-neutral-500">{tk('paidModels')}</dt>
            <dd>{a.paidUsable ? tk('usable') : tk('notUsable')}</dd>
          </>
        )}
        <dt className="text-neutral-500">{tk('usage')}</dt>
        <dd className="text-xs leading-6">
          {tk('usageLine', {
            d1: faN(a.usage24h.calls),
            f1: faN(a.usage24h.failed),
            d7: faN(a.usage7d.calls),
          })}
        </dd>
      </dl>
      <p className="text-xs text-neutral-500">
        {a.checkedAt ? tk('checkedAt', { at: when(a.checkedAt) }) : tk('neverChecked')}
        {a.createdBy && ` · ${tk('createdBy', { name: a.createdBy })}`}
      </p>
      {rotating && (
        <form
          autoComplete="off"
          className="flex flex-wrap items-end gap-2 rounded-xl border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const key = field(new FormData(form), 'key');
            form.reset();
            setRotating(false);
            void run(() => call(aiAccountsEndpoints.rotateKey, { key }, params), tk('saved'));
          }}
        >
          <label className="grid flex-1 gap-1 text-sm">
            {tk('rotateTitle', { name: a.name })}
            <input
              required
              name="key"
              dir="ltr"
              type="password"
              autoComplete="new-password"
              spellCheck={false}
              pattern="[!-~]{16,512}"
              className="min-h-10 rounded-xl border px-3"
            />
          </label>
          <Button type="submit" disabled={busy}>
            {tk('rotateSave')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setRotating(false);
            }}
          >
            {tk('cancel')}
          </Button>
        </form>
      )}
      <footer className="flex flex-wrap gap-2 border-t pt-3">
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => void run(() => call(aiAccountsEndpoints.check, undefined, params))}
        >
          {tk('check')}
        </Button>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => void update({ enabled: !a.enabled })}
        >
          {a.enabled ? tk('disable') : tk('enable')}
        </Button>
        {paused ? (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => void update({ pausedUntil: null })}
          >
            {tk('resume')}
          </Button>
        ) : (
          <>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void update({ pausedUntil: new Date(Date.now() + 3_600_000).toISOString() })
              }
            >
              {tk('pause1h')}
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void update({ pausedUntil: new Date(Date.now() + 86_400_000).toISOString() })
              }
            >
              {tk('pause24h')}
            </Button>
          </>
        )}
        <Button
          variant="ghost"
          disabled={busy || first}
          aria-label={tk('moveUp')}
          onClick={() => {
            onMove(-1);
          }}
        >
          ↑
        </Button>
        <Button
          variant="ghost"
          disabled={busy || last}
          aria-label={tk('moveDown')}
          onClick={() => {
            onMove(1);
          }}
        >
          ↓
        </Button>
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            const name = window.prompt(tk('renamePrompt'), a.name)?.trim();
            if (name && name !== a.name) void update({ name });
          }}
        >
          {tk('rename')}
        </Button>
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            setRotating(true);
          }}
        >
          {tk('rotate')}
        </Button>
        <Button
          variant="ghost"
          className="text-red-700"
          disabled={busy}
          onClick={() => {
            if (window.confirm(tk('removeConfirm', { name: a.name })))
              void run(() => call(aiAccountsEndpoints.remove, undefined, params), tk('saved'));
          }}
        >
          {tk('remove')}
        </Button>
      </footer>
    </article>
  );
}
