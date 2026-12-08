'use client';
import {
  API_KEY_MODES,
  API_SCOPES,
  type ApiKeyMode,
  type ApiKeyView,
  type ApiUsage,
  type ApiScope,
  type ShopSiteView,
  WEBHOOK_EVENTS,
  type WebhookDeliveryView,
  type WebhookEndpointView,
  type WebhookEventName,
  apiUsagePanelEndpoint,
  integrationEndpoints as ep,
} from '@stylist/contracts';
import { type MessageKey, fa, t } from '@stylist/i18n';
import { Button, Input, formatJalali, formatToman, toFaDigits, useToast } from '@stylist/ui';
import { useCallback, useEffect, useState } from 'react';
import { authedCall, messageOf } from '../../lib/api';
import { useShop } from '../../lib/dashboard-context';

/** Event names hold a dot, so they are read from the object, not through a dotted key. */
const eventLabel = (e: string): string =>
  (fa.integrations.webhooks.eventLabels as Record<string, string | undefined>)[e] ?? e;

const when = (iso: string | null) => (iso ? formatJalali(new Date(iso), true) : '—');

/** The full secret, shown once with a copy button. */
function SecretOnce({ label, secret, testId }: { label: string; secret: string; testId: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
      <span>{label}</span>
      <code dir="ltr" className="break-all font-mono text-xs" data-testid={testId}>
        {secret}
      </code>
      <Button
        variant="ghost"
        onClick={() => {
          void navigator.clipboard.writeText(secret);
        }}
      >
        {t('integrations.feedOut.copy')}
      </Button>
    </div>
  );
}

function useRun() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (fn: () => Promise<void>) => {
      setBusy(true);
      try {
        await fn();
      } catch (err) {
        toast.show(messageOf(err), 'error');
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );
  return { busy, run };
}

/** A list loaded once per shop; the setter keeps it current after changes. */
function useList<T>(fetcher: () => Promise<{ items: T[] }>) {
  const toast = useToast();
  const [items, setItems] = useState<T[]>([]);
  useEffect(() => {
    let cancelled = false;
    fetcher()
      .then((r) => {
        if (!cancelled) setItems(r.items);
      })
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [fetcher, toast]);
  return [items, setItems] as const;
}

/** M2.7 task 2: API keys with scopes; the secret is shown once. */
export function ApiKeysSection() {
  const shop = useShop();
  const isOwner = shop.role === 'OWNER';
  const params = { shopId: shop.id };
  const { busy, run } = useRun();
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<ApiScope[]>(['products:read']);
  const [mode, setMode] = useState<ApiKeyMode>('LIVE');
  const [secret, setSecret] = useState<string | null>(null);

  const fetchList = useCallback(
    () => authedCall(ep.apiKeys, undefined, { params: { shopId: shop.id } }),
    [shop.id],
  );
  const [keys, setKeys] = useList<ApiKeyView>(fetchList);

  const create = () =>
    run(async () => {
      const res = await authedCall(ep.apiKeyCreate, { name, scopes, mode }, { params });
      setSecret(res.secret);
      setName('');
      setKeys((k) => [res.key, ...k]);
    });

  const revoke = (id: string) =>
    run(async () => {
      if (!window.confirm(t('integrations.apiKeys.revokeConfirm'))) return;
      const k = await authedCall(ep.apiKeyRevoke, undefined, { params: { ...params, keyId: id } });
      setKeys((ks) => ks.map((x) => (x.id === id ? k : x)));
    });

  return (
    <section className="flex flex-col gap-4" data-testid="api-keys">
      <div>
        <h2 className="font-bold">{t('integrations.apiKeys.title')}</h2>
        <p className="text-sm text-gray-600">{t('integrations.apiKeys.help')}</p>
        <p className="text-sm text-gray-600">{t('integrations.apiKeys.docsHelp')}</p>
      </div>
      {secret ? (
        <SecretOnce
          label={t('integrations.apiKeys.secretOnce')}
          secret={secret}
          testId="api-key-secret"
        />
      ) : null}
      {isOwner ? (
        <div className="flex flex-col gap-2 rounded-lg border border-gray-200 p-3">
          <Input
            label={t('integrations.apiKeys.name')}
            value={name}
            maxLength={60}
            onChange={(e) => {
              setName(e.target.value);
            }}
            data-testid="api-key-name"
          />
          <fieldset className="flex flex-col gap-1 text-sm" data-testid="api-key-mode">
            <legend className="font-medium">{t('integrations.apiKeys.mode')}</legend>
            {API_KEY_MODES.map((m) => (
              <label key={m} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="api-key-mode"
                  value={m}
                  checked={mode === m}
                  onChange={() => {
                    setMode(m);
                  }}
                />
                {t(`integrations.apiKeys.modes.${m}` as MessageKey)}
              </label>
            ))}
            <p className="text-gray-500">{t('integrations.apiKeys.modeHelp')}</p>
          </fieldset>
          <fieldset className="flex flex-col gap-1 text-sm">
            <legend className="font-medium">{t('integrations.apiKeys.scopes')}</legend>
            {API_SCOPES.map((s) => (
              <label key={s} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={scopes.includes(s)}
                  onChange={(e) => {
                    setScopes((cur) =>
                      e.target.checked ? [...cur, s] : cur.filter((x) => x !== s),
                    );
                  }}
                />
                {t(`integrations.apiKeys.scopeLabels.${s}` as MessageKey)}
              </label>
            ))}
          </fieldset>
          <Button
            onClick={() => void create()}
            disabled={busy || name.trim() === '' || scopes.length === 0}
            data-testid="api-key-create"
          >
            {t('integrations.apiKeys.create')}
          </Button>
        </div>
      ) : null}
      {keys.length === 0 ? (
        <p className="text-sm text-gray-500">{t('integrations.apiKeys.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-2" data-testid="api-key-list">
          {keys.map((k) => (
            <li
              key={k.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded border border-gray-100 p-2 text-sm"
            >
              <div>
                <div className="font-medium">
                  {k.name}{' '}
                  {k.mode === 'TEST' ? (
                    <span
                      className="rounded bg-sky-100 px-1 text-xs text-sky-800"
                      data-testid="api-key-test-badge"
                    >
                      {t('integrations.apiKeys.modes.TEST')}
                    </span>
                  ) : null}{' '}
                  <code dir="ltr" className="text-xs text-gray-500">
                    {k.prefix}…
                  </code>
                </div>
                <div className="text-gray-600">
                  {k.scopes
                    .map((s) => t(`integrations.apiKeys.scopeLabels.${s}` as MessageKey))
                    .join('، ')}
                </div>
                <div className="text-gray-500">
                  {t('integrations.apiKeys.lastUsed')}:{' '}
                  {k.lastUsedAt ? when(k.lastUsedAt) : t('integrations.apiKeys.neverUsed')}
                </div>
              </div>
              {k.revokedAt ? (
                <span className="text-red-700">{t('integrations.apiKeys.revoked')}</span>
              ) : isOwner ? (
                <Button variant="ghost" onClick={() => void revoke(k.id)} disabled={busy}>
                  {t('integrations.apiKeys.revoke')}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <ApiUsageReport />
    </section>
  );
}

/** Tehran calendar day as YYYY-MM-DD (the usage rows are kept per Tehran day). */
const tehranDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Tehran' });

/** M3.5: calls per product and the rial estimate for a date range (VIEWER and up). */
function ApiUsageReport() {
  const shop = useShop();
  const { busy, run } = useRun();
  const [to, setTo] = useState(() => tehranDay(new Date()));
  const [from, setFrom] = useState(() => tehranDay(new Date(Date.now() - 29 * 86_400_000)));
  const [report, setReport] = useState<ApiUsage | null>(null);

  const load = useCallback(
    () =>
      run(async () => {
        setReport(
          await authedCall(apiUsagePanelEndpoint, undefined, {
            params: { shopId: shop.id },
            query: { from, to },
          }),
        );
      }),
    [run, shop.id, from, to],
  );
  useEffect(() => {
    void load();
    // Only the first load is automatic; later ranges load on the button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shop.id]);

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-gray-200 p-3" data-testid="api-usage">
      <h3 className="font-medium">{t('integrations.apiKeys.usage.title')}</h3>
      <p className="text-sm text-gray-600">{t('integrations.apiKeys.usage.help')}</p>
      <div className="flex flex-wrap items-end gap-2">
        <Input
          type="date"
          dir="ltr"
          label={t('integrations.apiKeys.usage.from')}
          value={from}
          onChange={(e) => {
            setFrom(e.target.value);
          }}
        />
        <Input
          type="date"
          dir="ltr"
          label={t('integrations.apiKeys.usage.to')}
          value={to}
          onChange={(e) => {
            setTo(e.target.value);
          }}
        />
        <Button variant="ghost" onClick={() => void load()} disabled={busy}>
          {t('integrations.apiKeys.usage.load')}
        </Button>
      </div>
      {report === null ? null : report.rows.length === 0 ? (
        <p className="text-sm text-gray-500">{t('integrations.apiKeys.usage.empty')}</p>
      ) : (
        <table className="w-full text-sm" data-testid="api-usage-table">
          <thead>
            <tr className="text-gray-500">
              <th className="text-start">{t('integrations.apiKeys.usage.product')}</th>
              <th className="text-start">{t('integrations.apiKeys.mode')}</th>
              <th className="text-start">{t('integrations.apiKeys.usage.calls')}</th>
              <th className="text-start">{t('integrations.apiKeys.usage.amount')}</th>
            </tr>
          </thead>
          <tbody>
            {report.rows.map((r) => (
              <tr key={`${r.product}:${r.mode}`} data-testid="api-usage-row">
                <td>{t(`integrations.apiKeys.usage.products.${r.product}` as MessageKey)}</td>
                <td>{t(`integrations.apiKeys.modes.${r.mode}` as MessageKey)}</td>
                <td>{toFaDigits(String(r.calls))}</td>
                <td>{formatToman(BigInt(r.amountRial))}</td>
              </tr>
            ))}
            <tr className="font-medium">
              <td colSpan={3}>{t('integrations.apiKeys.usage.total')}</td>
              <td data-testid="api-usage-total">{formatToman(BigInt(report.totalRial))}</td>
            </tr>
          </tbody>
        </table>
      )}
    </div>
  );
}

/** M2.7 task 2: outbound webhooks, test delivery and the recent deliveries. */
export function WebhooksSection() {
  const shop = useShop();
  const isOwner = shop.role === 'OWNER';
  const params = { shopId: shop.id };
  const { busy, run } = useRun();
  const [url, setUrl] = useState('');
  const [events, setEvents] = useState<WebhookEventName[]>([...WEBHOOK_EVENTS]);
  const [secret, setSecret] = useState<string | null>(null);
  const [open, setOpen] = useState<{ id: string; items: WebhookDeliveryView[] } | null>(null);

  const fetchList = useCallback(
    () => authedCall(ep.webhooks, undefined, { params: { shopId: shop.id } }),
    [shop.id],
  );
  const [hooks, setHooks] = useList<WebhookEndpointView>(fetchList);

  const create = () =>
    run(async () => {
      const res = await authedCall(ep.webhookCreate, { url, events }, { params });
      setSecret(res.secret);
      setUrl('');
      setHooks((h) => [...h, res.endpoint]);
    });

  const patch = (id: string, active: boolean) =>
    run(async () => {
      const e = await authedCall(
        ep.webhookPatch,
        { active },
        { params: { ...params, endpointId: id } },
      );
      setHooks((h) => h.map((x) => (x.id === id ? e : x)));
    });

  const remove = (id: string) =>
    run(async () => {
      if (!window.confirm(t('integrations.webhooks.removeConfirm'))) return;
      await authedCall(ep.webhookDelete, undefined, { params: { ...params, endpointId: id } });
      setHooks((h) => h.filter((x) => x.id !== id));
    });

  const deliveries = (id: string) =>
    run(async () => {
      const res = await authedCall(ep.webhookDeliveries, undefined, {
        params: { ...params, endpointId: id },
      });
      setOpen({ id, items: res.items });
    });

  const test = (id: string) =>
    run(async () => {
      await authedCall(ep.webhookTest, undefined, { params: { ...params, endpointId: id } });
      await deliveries(id);
      setHooks((await fetchList()).items);
    });

  return (
    <section className="flex flex-col gap-4" data-testid="webhooks">
      <div>
        <h2 className="font-bold">{t('integrations.webhooks.title')}</h2>
        <p className="text-sm text-gray-600">{t('integrations.webhooks.help')}</p>
      </div>
      {secret ? (
        <SecretOnce
          label={t('integrations.webhooks.secretOnce')}
          secret={secret}
          testId="webhook-secret"
        />
      ) : null}
      {isOwner ? (
        <div className="flex flex-col gap-2 rounded-lg border border-gray-200 p-3">
          <Input
            label={t('integrations.webhooks.url')}
            dir="ltr"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
            }}
            placeholder="https://example.ir/hooks/stylist"
            data-testid="webhook-url"
          />
          <fieldset className="flex flex-col gap-1 text-sm">
            <legend className="font-medium">{t('integrations.webhooks.events')}</legend>
            {WEBHOOK_EVENTS.map((ev) => (
              <label key={ev} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={events.includes(ev)}
                  onChange={(e) => {
                    setEvents((cur) =>
                      e.target.checked ? [...cur, ev] : cur.filter((x) => x !== ev),
                    );
                  }}
                />
                {eventLabel(ev)}
              </label>
            ))}
          </fieldset>
          <Button
            onClick={() => void create()}
            disabled={busy || url.trim() === '' || events.length === 0}
            data-testid="webhook-create"
          >
            {t('integrations.webhooks.create')}
          </Button>
        </div>
      ) : null}
      {hooks.length === 0 ? (
        <p className="text-sm text-gray-500">{t('integrations.webhooks.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-2" data-testid="webhook-list">
          {hooks.map((h) => (
            <li
              key={h.id}
              className="flex flex-col gap-2 rounded border border-gray-100 p-2 text-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <code dir="ltr" className="break-all text-xs">
                  {h.url}
                </code>
                <span className={h.active ? 'text-green-700' : 'text-red-700'}>
                  {h.active
                    ? t('integrations.webhooks.active')
                    : t('integrations.webhooks.inactive')}
                </span>
              </div>
              <div className="text-gray-600">
                {h.events.map((e) => eventLabel(e)).join('، ')}
                {h.consecutiveFailures > 0
                  ? ` · ${t('integrations.webhooks.failures', {
                      count: toFaDigits(h.consecutiveFailures),
                    })}`
                  : ''}
              </div>
              <div className="flex flex-wrap gap-2">
                {isOwner ? (
                  <>
                    <Button variant="secondary" onClick={() => void test(h.id)} disabled={busy}>
                      {t('integrations.webhooks.test')}
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => void patch(h.id, !h.active)}
                      disabled={busy}
                    >
                      {h.active
                        ? t('integrations.webhooks.disable')
                        : t('integrations.webhooks.enable')}
                    </Button>
                    <Button variant="ghost" onClick={() => void remove(h.id)} disabled={busy}>
                      {t('integrations.webhooks.remove')}
                    </Button>
                  </>
                ) : null}
                <Button variant="ghost" onClick={() => void deliveries(h.id)} disabled={busy}>
                  {t('integrations.webhooks.deliveries')}
                </Button>
              </div>
              {open?.id === h.id ? (
                <ul className="flex flex-col gap-1" data-testid="webhook-deliveries">
                  {open.items.map((d) => (
                    <li key={d.id} className="text-xs text-gray-700">
                      {d.event} ·{' '}
                      {t(`integrations.webhooks.deliveryStatuses.${d.status}` as MessageKey)} ·{' '}
                      {t('integrations.webhooks.attempts', { count: toFaDigits(d.attempts) })}
                      {d.responseStatus ? ` · HTTP ${toFaDigits(d.responseStatus)}` : ''} ·{' '}
                      {when(d.createdAt)}
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** M2.7 task 4: the seller's sites for widget v2, with the install snippet. */
export function WidgetSection() {
  const shop = useShop();
  const isOwner = shop.role === 'OWNER';
  const params = { shopId: shop.id };
  const { busy, run } = useRun();
  const [origin, setOrigin] = useState('');
  // Client only: the page that shows the snippet is never rendered on the server with sites.
  const base = typeof window === 'undefined' ? '' : window.location.origin;

  const fetchList = useCallback(
    () => authedCall(ep.sites, undefined, { params: { shopId: shop.id } }),
    [shop.id],
  );
  const [sites, setSites] = useList<ShopSiteView>(fetchList);

  const add = () =>
    run(async () => {
      const s = await authedCall(ep.siteCreate, { origin }, { params });
      setSites((cur) => [...cur, s]);
      setOrigin('');
    });

  const remove = (id: string) =>
    run(async () => {
      if (!window.confirm(t('integrations.widget.removeConfirm'))) return;
      await authedCall(ep.siteDelete, undefined, { params: { ...params, siteId: id } });
      setSites((cur) => cur.filter((x) => x.id !== id));
    });

  const snippet = (key: string) =>
    `<script src="${base}/v1/public/widget/v2.js" async></script>\n<div data-stylist-product="REF" data-stylist-key="${key}"></div>`;

  return (
    <section className="flex flex-col gap-4" data-testid="widget">
      <div>
        <h2 className="font-bold">{t('integrations.widget.title')}</h2>
        <p className="text-sm text-gray-600">{t('integrations.widget.help')}</p>
      </div>
      {isOwner ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex-1">
            <Input
              label={t('integrations.widget.origin')}
              dir="ltr"
              value={origin}
              onChange={(e) => {
                setOrigin(e.target.value);
              }}
              placeholder="https://example.ir"
              data-testid="site-origin"
            />
          </div>
          <Button
            onClick={() => void add()}
            disabled={busy || origin.trim() === ''}
            data-testid="site-add"
          >
            {t('integrations.widget.add')}
          </Button>
        </div>
      ) : null}
      {sites.length === 0 ? (
        <p className="text-sm text-gray-500">{t('integrations.widget.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-3" data-testid="site-list">
          {sites.map((s) => (
            <li
              key={s.id}
              className="flex flex-col gap-2 rounded border border-gray-100 p-2 text-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <code dir="ltr">{s.origin}</code>
                {isOwner ? (
                  <Button variant="ghost" onClick={() => void remove(s.id)} disabled={busy}>
                    {t('integrations.widget.remove')}
                  </Button>
                ) : null}
              </div>
              <div className="text-gray-600">
                {t('integrations.widget.publicKey')}:{' '}
                <code dir="ltr" className="text-xs">
                  {s.publicKey}
                </code>
              </div>
              <div className="flex flex-col gap-1">
                <span className="font-medium">{t('integrations.widget.snippet')}</span>
                <pre
                  dir="ltr"
                  className="overflow-x-auto rounded bg-gray-50 p-2 text-xs"
                  data-testid="site-snippet"
                >
                  {snippet(s.publicKey)}
                </pre>
                <span className="text-gray-500">{t('integrations.widget.refHelp')}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
