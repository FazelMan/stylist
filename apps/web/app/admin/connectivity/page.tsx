'use client';
import {
  ApiError,
  type EgressOverview,
  type EgressProxy,
  type EgressUpdate,
  egressEndpoints,
} from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Skeleton, formatJalali } from '@stylist/ui';
import { useCallback, useEffect, useState } from 'react';
import { faN, useAdmin, useAdminData } from '../../../lib/admin';
import { messageOf } from '../../../lib/api';

/** ADR 0075: proxies of the egress service (sing-box). Links go to Vault and never come back. */

const tc = (key: string, vars?: Record<string, string | number>) =>
  t(`admin.connectivity.${key}` as MessageKey, vars);
const tcOr = (key: string, fallback: string, vars?: Record<string, string | number>) => {
  try {
    return tc(key, vars);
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

/** A refused link names its fixed reason code (EGRESS_LINK_INVALID details.reason). */
function errorText(e: unknown): string {
  if (e instanceof ApiError && e.code === 'EGRESS_LINK_INVALID') {
    const reason = (e.details as { reason?: unknown } | undefined)?.reason;
    if (typeof reason === 'string') return tcOr(`linkReason_${reason}`, messageOf(e));
  }
  return messageOf(e);
}

export default function Page() {
  const { canChange } = useAdmin();
  return canChange ? <Dashboard /> : <p>{tc('superOnly')}</p>;
}

type Run = (fn: () => Promise<unknown>, done?: string) => Promise<void>;

function Dashboard() {
  const { call } = useAdmin();
  const fetcher = useCallback(() => call(egressEndpoints.overview), [call]);
  const { data, error, reload } = useAdminData(fetcher);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);

  // The egress service reports every few seconds: keep the page current while it is open.
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) void reload();
    }, 15_000);
    return () => {
      clearInterval(timer);
    };
  }, [reload]);

  const run = useCallback<Run>(
    async (fn, done) => {
      setBusy(true);
      setNotice(null);
      try {
        await fn();
        if (done) setNotice({ text: done, ok: true });
        await reload();
      } catch (e) {
        setNotice({ text: errorText(e), ok: false });
      } finally {
        setBusy(false);
      }
    },
    [reload],
  );

  return (
    <section className="space-y-6" aria-busy={busy}>
      <header className="max-w-3xl space-y-2">
        <h1 className="text-xl font-bold">{tc('title')}</h1>
        <p className="text-sm leading-7 text-neutral-600">{tc('intro')}</p>
      </header>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <Skeleton className="h-64 w-full" />}
      {notice && (
        <p
          role="status"
          className={`rounded-xl p-3 text-sm ${notice.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-800'}`}
        >
          {notice.text}
        </p>
      )}
      {data && (
        <>
          {data.vault === 'unavailable' && (
            <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">
              {tc('vaultDown')}
            </p>
          )}
          {data.stale && (
            <p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
              {data.heartbeatAt ? tc('stale') : tc('staleNever')}
            </p>
          )}
          {/* Keyed by the saved choice: a change from elsewhere resets the form. */}
          <Status
            key={`${data.mode}:${data.proxies.find((p) => p.active)?.id ?? ''}`}
            data={data}
            busy={busy}
            run={run}
          />
          <AddForm busy={busy} run={run} />
          <section className="space-y-3">
            <h2 className="text-lg font-bold">{tc('proxies')}</h2>
            {data.proxies.length === 0 && (
              <p className="text-sm text-neutral-500">{tc('noProxies')}</p>
            )}
            <div className="grid gap-4 lg:grid-cols-2">
              {data.proxies.map((p) => (
                <ProxyCard key={p.id} proxy={p} busy={busy} run={run} />
              ))}
            </div>
          </section>
          <Switches data={data} />
          <Dns data={data} busy={busy} run={run} />
        </>
      )}
    </section>
  );
}

function Status({ data, busy, run }: { data: EgressOverview; busy: boolean; run: Run }) {
  const { call } = useAdmin();
  const [mode, setMode] = useState(data.mode);
  const active = data.proxies.find((p) => p.active)?.id ?? '';
  const [target, setTarget] = useState(active);
  return (
    <section className="space-y-4 rounded-2xl bg-[#26323a] p-5 text-white">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-xs text-white/70">{tc('status')}</p>
          <p className="text-2xl font-semibold" data-testid="egress-selected">
            {tc('using', { name: data.selectedName ?? tc('direct') })}
          </p>
          <p className="text-xs text-white/80">
            {data.selectedAt && tc('since', { at: when(data.selectedAt) })}
            {data.selectedReason &&
              ` · ${tcOr(`reason_${data.selectedReason}`, data.selectedReason)}`}
          </p>
        </div>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => void run(() => call(egressEndpoints.check), tc('checkRequested'))}
        >
          {tc('checkNow')}
        </Button>
      </div>
      <p className="text-xs text-white/70">
        {tc('heartbeat', { at: when(data.heartbeatAt) })} ·{' '}
        {tc('lastCheck', { at: when(data.lastCheckAt) })}
      </p>
      <form
        className="flex flex-wrap items-end gap-3 border-t border-white/20 pt-4 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void run(
            () =>
              call(egressEndpoints.mode, {
                mode,
                ...(mode === 'MANUAL' ? { proxyId: target || null } : {}),
              }),
            tc('modeSaved'),
          );
        }}
      >
        <fieldset className="flex gap-2">
          <legend className="mb-1 text-white/80">{tc('mode')}</legend>
          {(['AUTO', 'MANUAL'] as const).map((m) => (
            <label
              key={m}
              className={`cursor-pointer rounded-lg border px-3 py-2 ${mode === m ? 'bg-white text-neutral-900' : 'border-white/40'}`}
            >
              <input
                type="radio"
                name="mode"
                value={m}
                checked={mode === m}
                onChange={() => {
                  setMode(m);
                }}
                className="sr-only"
              />
              {tc(`mode_${m}`)}
            </label>
          ))}
        </fieldset>
        {mode === 'MANUAL' && (
          <label className="grid gap-1">
            <span className="text-white/80">{tc('manualTarget')}</span>
            <select
              value={target}
              onChange={(e) => {
                setTarget(e.target.value);
              }}
              className="min-h-10 rounded-lg px-2 text-neutral-900"
            >
              <option value="">{tc('direct')}</option>
              {data.proxies.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <Button type="submit" disabled={busy}>
          {tc('saveMode')}
        </Button>
        <p className="basis-full text-xs leading-6 text-white/70">{tc('modeHelp')}</p>
      </form>
    </section>
  );
}

/** The name inside a pasted SSH client account JSON, when it has one. */
function nameInJson(link: string): string {
  if (!link.trimStart().startsWith('{')) return '';
  try {
    const o = JSON.parse(link) as { name?: unknown };
    return typeof o.name === 'string' ? o.name.trim().slice(0, 60) : '';
  } catch {
    return '';
  }
}

function AddForm({ busy, run }: { busy: boolean; run: Run }) {
  const { call } = useAdmin();
  return (
    <form
      autoComplete="off"
      className="grid gap-3 rounded-2xl border bg-white p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        const name = field(fd, 'name');
        const link = field(fd, 'link');
        const autoEnabled = fd.get('auto') === 'on';
        form.reset();
        void run(() => call(egressEndpoints.add, { name, link, autoEnabled }), tc('added'));
      }}
    >
      <h2 className="font-bold">{tc('addTitle')}</h2>
      <label className="grid gap-1 text-sm">
        {tc('name')}
        <input
          required
          name="name"
          maxLength={60}
          className="min-h-11 rounded-xl border px-3"
          disabled={busy}
        />
      </label>
      <label className="grid gap-1 text-sm">
        {tc('link')}
        <textarea
          required
          name="link"
          dir="ltr"
          rows={3}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          minLength={8}
          maxLength={8000}
          className="rounded-xl border px-3 py-2 font-mono text-xs"
          disabled={busy}
          onChange={(e) => {
            const input = e.currentTarget.form?.elements.namedItem('name');
            if (input instanceof HTMLInputElement && !input.value) {
              input.value = nameInJson(e.currentTarget.value);
            }
          }}
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="auto" defaultChecked disabled={busy} />
        {tc('includeAuto')}
      </label>
      <p className="text-xs leading-6 text-neutral-500">{tc('linkHelp')}</p>
      <div>
        <Button type="submit" disabled={busy}>
          {tc('add')}
        </Button>
      </div>
    </form>
  );
}

function ProxyCard({ proxy: p, busy, run }: { proxy: EgressProxy; busy: boolean; run: Run }) {
  const { call } = useAdmin();
  const [replacing, setReplacing] = useState(false);
  const params = { params: { id: p.id } };
  const update = (body: EgressUpdate) =>
    run(() => call(egressEndpoints.update, body, params), tc('saved'));
  const h = p.health;
  return (
    <article
      className={`space-y-3 rounded-2xl border bg-white p-4 ${p.inUse ? 'ring-2 ring-emerald-500' : ''}`}
      data-testid={`egress-proxy-${p.id}`}
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-bold">{p.name}</h3>
          <p className="text-xs text-neutral-500">
            <bdi dir="ltr">
              {p.type} · {p.host}:{p.port}
            </bdi>
          </p>
        </div>
        <div className="flex flex-wrap gap-1 text-xs">
          {p.inUse && (
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-emerald-800">
              {tc('inUse')}
            </span>
          )}
          {p.active && <span className="rounded-full border px-2 py-1">{tc('manualPick')}</span>}
          <span className="rounded-full border px-2 py-1">
            {p.autoEnabled ? tc('autoOn') : tc('autoOff')}
          </span>
        </div>
      </header>
      {p.configError && (
        <p className="rounded-lg bg-red-50 p-2 text-xs text-red-800">
          {tc('configError', { error: p.configError })}
        </p>
      )}
      {h ? (
        <>
          <p className="text-sm">
            {tc('opens', { ok: faN(h.okCount), total: faN(h.targetCount) })}
            {h.latencyMs !== null && ` · ${tc('latency', { ms: faN(h.latencyMs) })}`}
            {h.stability !== null && ` · ${tc('stability', { n: faN(h.stability) })}`}
          </p>
          <ul className="flex flex-wrap gap-1 text-xs" aria-label={tc('targets')}>
            {h.targets.map((r) => (
              <li
                key={r.target}
                title={r.error ?? (r.status !== null ? String(r.status) : '')}
                className={`rounded-full border px-2 py-1 ${r.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-800'}`}
              >
                <bdi dir="ltr">{r.target}</bdi> {r.ok ? tc('target_ok') : tc('target_blocked')}
              </li>
            ))}
          </ul>
          <Sparkline samples={h.samples} />
          <p className="text-xs text-neutral-500">{tc('lastCheck', { at: when(h.checkedAt) })}</p>
        </>
      ) : (
        <p className="text-sm text-neutral-500">{tc('notChecked')}</p>
      )}
      {replacing && (
        <form
          autoComplete="off"
          className="grid gap-2 rounded-xl border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const link = field(new FormData(form), 'link');
            form.reset();
            setReplacing(false);
            void update({ link });
          }}
        >
          <label className="grid gap-1 text-sm">
            {tc('replaceTitle', { name: p.name })}
            <textarea
              required
              name="link"
              dir="ltr"
              rows={3}
              spellCheck={false}
              minLength={8}
              maxLength={8000}
              className="rounded-xl border px-3 py-2 font-mono text-xs"
            />
          </label>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              {tc('save')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setReplacing(false);
              }}
            >
              {tc('cancel')}
            </Button>
          </div>
        </form>
      )}
      <footer className="flex flex-wrap gap-2 border-t pt-3">
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => void update({ autoEnabled: !p.autoEnabled })}
        >
          {p.autoEnabled ? tc('autoOff') : tc('includeAuto')}
        </Button>
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            const name = window.prompt(tc('renamePrompt'), p.name)?.trim();
            if (name && name !== p.name) void update({ name });
          }}
        >
          {tc('rename')}
        </Button>
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            setReplacing(true);
          }}
        >
          {tc('replaceLink')}
        </Button>
        <Button
          variant="ghost"
          className="text-red-700"
          disabled={busy}
          onClick={() => {
            if (window.confirm(tc('removeConfirm', { name: p.name })))
              void run(() => call(egressEndpoints.remove, undefined, params), tc('saved'));
          }}
        >
          {tc('remove')}
        </Button>
      </footer>
    </article>
  );
}

/** Open targets per round, oldest first (one bar per check). */
function Sparkline({ samples }: { samples: NonNullable<EgressProxy['health']>['samples'] }) {
  if (samples.length < 2) return null;
  const last = samples.slice(-30);
  return (
    <div className="flex h-8 items-end gap-px" aria-hidden="true">
      {last.map((s) => {
        const share = s.total ? s.ok / s.total : 0;
        return (
          <span
            key={s.at}
            className={`w-1.5 rounded-sm ${share === 1 ? 'bg-emerald-500' : share > 0 ? 'bg-amber-400' : 'bg-red-500'}`}
            style={{ height: `${String(Math.max(15, share * 100))}%` }}
          />
        );
      })}
    </div>
  );
}

/** null id = direct; an id whose row is gone entirely (not even soft-deleted) has no name left. */
function routeName(id: string | null, name: string | null): string {
  if (id === null) return tc('direct');
  return name ?? tc('unknownProxy');
}

function Switches({ data }: { data: EgressOverview }) {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-bold">{tc('switches')}</h2>
      {data.switches.length === 0 ? (
        <p className="text-sm text-neutral-500">{tc('noSwitches')}</p>
      ) : (
        <ol className="divide-y rounded-2xl border bg-white text-sm">
          {data.switches.map((s) => (
            <li key={s.at} className="flex flex-wrap justify-between gap-2 p-3">
              <span>
                {tc('switchLine', {
                  from: routeName(s.fromId, s.fromName),
                  to: routeName(s.toId, s.toName),
                })}{' '}
                · {tcOr(`reason_${s.reason}`, s.reason)}
              </span>
              <time className="text-xs text-neutral-500">{when(s.at)}</time>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Dns({ data, busy, run }: { data: EgressOverview; busy: boolean; run: Run }) {
  const { call } = useAdmin();
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold">{tc('dns')}</h2>
      <p className="text-xs leading-6 text-neutral-500">{tc('dnsHelp')}</p>
      {data.dnsSets.length === 0 && <p className="text-sm text-neutral-500">{tc('dnsNone')}</p>}
      <ul className="space-y-2">
        {data.dnsSets.map((d) => {
          const params = { params: { id: d.id } };
          return (
            <li
              key={d.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-white p-3 text-sm"
            >
              <span>
                <strong>{d.name}</strong> · <bdi dir="ltr">{d.servers.join(', ')}</bdi>
                {d.active && (
                  <span className="ms-2 rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-800">
                    {tc('dnsActive')}
                  </span>
                )}
              </span>
              <span className="flex gap-2">
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    void run(() => call(egressEndpoints.dnsActivate, { active: !d.active }, params))
                  }
                >
                  {d.active ? tc('dnsDeactivate') : tc('dnsActivate')}
                </Button>
                <Button
                  variant="ghost"
                  className="text-red-700"
                  disabled={busy}
                  onClick={() => void run(() => call(egressEndpoints.dnsRemove, undefined, params))}
                >
                  {tc('dnsRemove')}
                </Button>
              </span>
            </li>
          );
        })}
      </ul>
      <form
        className="flex flex-wrap items-end gap-2 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const fd = new FormData(form);
          const name = field(fd, 'name');
          const servers = field(fd, 'servers')
            .split(/[,،\s]+/)
            .map((s) => s.trim())
            .filter(Boolean);
          form.reset();
          void run(() => call(egressEndpoints.dnsAdd, { name, servers }));
        }}
      >
        <label className="grid gap-1">
          {tc('dnsName')}
          <input required name="name" maxLength={60} className="min-h-10 rounded-xl border px-3" />
        </label>
        <label className="grid flex-1 gap-1">
          {tc('dnsServers')}
          <input
            required
            name="servers"
            dir="ltr"
            className="min-h-10 rounded-xl border px-3"
            placeholder="1.1.1.1, 8.8.8.8"
          />
        </label>
        <Button type="submit" variant="secondary" disabled={busy}>
          {tc('dnsAdd')}
        </Button>
      </form>
    </section>
  );
}
