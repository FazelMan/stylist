'use client';
import {
  type FEED_CURRENCIES,
  FEED_FORMATS,
  type FeedExportView,
  type FeedRunView,
  type FeedView,
  integrationEndpoints as ep,
} from '@stylist/contracts';
import { fa, type MessageKey, t } from '@stylist/i18n';
import { Button, Input, Modal, Select, formatJalali, toFaDigits, useToast } from '@stylist/ui';
import { useCallback, useEffect, useState } from 'react';
import { authedCall, messageOf } from '../../lib/api';
import { categoryLabel, useCategories } from '../../lib/catalog';
import { useShop } from '../../lib/dashboard-context';

const COUNT_KEYS = Object.keys(fa.integrations.feedIn.countLabels);

function errorText(code: string | null): string {
  if (!code) return '';
  return (fa.errors as Record<string, string | undefined>)[code] ?? code;
}

function countsText(run: FeedRunView): string {
  return COUNT_KEYS.filter((k) => (run.counts[k] ?? 0) > 0)
    .map(
      (k) =>
        `${t(`integrations.feedIn.countLabels.${k}` as MessageKey)}: ${toFaDigits(run.counts[k] ?? 0)}`,
    )
    .join('، ');
}

const when = (iso: string | null) => (iso ? formatJalali(new Date(iso), true) : '—');

/** M2.7 task 1: the inbound product feed (URL, format, schedule, runs, category mapping). */
export function FeedInSection() {
  const shop = useShop();
  const toast = useToast();
  const categories = useCategories();
  const canEdit = shop.role !== 'VIEWER';
  const isOwner = shop.role === 'OWNER';
  const params = { shopId: shop.id };
  const [feed, setFeed] = useState<FeedView | null | undefined>(undefined);
  const [runs, setRuns] = useState<FeedRunView[]>([]);
  const [url, setUrl] = useState('');
  const [format, setFormat] = useState<(typeof FEED_FORMATS)[number]>('AUTO');
  const [currency, setCurrency] = useState<(typeof FEED_CURRENCIES)[number]>('IRR');
  const [interval, setIntervalHours] = useState('6');
  const [maps, setMaps] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  const apply = useCallback((f: FeedView | null) => {
    setFeed(f);
    if (f) {
      setUrl(f.url);
      setFormat(f.format);
      setCurrency(f.currency);
      setIntervalHours(String(f.intervalHours));
      setMaps(Object.fromEntries(f.categories.map((c) => [c.feedCategory, c.categoryId ?? ''])));
    }
  }, []);

  const fetchFeed = useCallback(async () => {
    const p = { shopId: shop.id };
    const { feed: f } = await authedCall(ep.feedGet, undefined, { params: p });
    const r = f ? (await authedCall(ep.feedRuns, undefined, { params: p })).items : [];
    return { f, r };
  }, [shop.id]);

  const refresh = useCallback(async () => {
    try {
      const { f, r } = await fetchFeed();
      apply(f);
      setRuns(r);
    } catch (err) {
      toast.show(messageOf(err), 'error');
    }
  }, [apply, fetchFeed, toast]);

  useEffect(() => {
    let cancelled = false;
    fetchFeed()
      .then(({ f, r }) => {
        if (cancelled) return;
        apply(f);
        setRuns(r);
      })
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [apply, fetchFeed, toast]);

  const running = feed?.lastRun?.status === 'RUNNING';
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void refresh(), 3000);
    return () => {
      clearInterval(timer);
    };
  }, [running, refresh]);

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  const save = () =>
    act(async () => {
      apply(
        await authedCall(
          ep.feedPut,
          { url, format, currency, intervalHours: Number(interval) || 6 },
          { params },
        ),
      );
      toast.show(t('common.saved'), 'success');
    });

  const run = () =>
    act(async () => {
      const r = await authedCall(ep.feedRun, undefined, { params });
      setRuns((rs) => [r, ...rs.filter((x) => x.id !== r.id)]);
      await refresh();
    });

  const pause = (status: 'ACTIVE' | 'PAUSED') =>
    act(async () => {
      apply(await authedCall(ep.feedPatch, { status }, { params }));
    });

  const remove = () =>
    act(async () => {
      await authedCall(ep.feedDelete, undefined, { params });
      setConfirm(false);
      setFeed(null);
      setRuns([]);
      setUrl('');
    });

  const saveMaps = () =>
    act(async () => {
      apply(
        await authedCall(
          ep.feedCategoryMaps,
          {
            maps: Object.entries(maps).map(([feedCategory, categoryId]) => ({
              feedCategory,
              categoryId: categoryId === '' ? null : categoryId,
            })),
          },
          { params },
        ),
      );
      toast.show(t('common.saved'), 'success');
    });

  const leafOptions = [
    { value: '', label: t('integrations.feedIn.none') },
    ...(categories ?? [])
      .filter((c) => c.isLeaf)
      .map((c) => ({ value: c.id, label: categoryLabel(categories ?? [], c.id) })),
  ];

  if (feed === undefined) return <p className="text-sm text-gray-500">…</p>;

  return (
    <section className="flex flex-col gap-4" data-testid="feed-in">
      <div>
        <h2 className="font-bold">{t('integrations.feedIn.title')}</h2>
        <p className="text-sm text-gray-600">{t('integrations.feedIn.help')}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label={t('integrations.feedIn.url')}
          dir="ltr"
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
          }}
          disabled={!canEdit}
          data-testid="feed-url"
          placeholder="https://example.ir/feed.xml"
        />
        <Select
          label={t('integrations.feedIn.format')}
          value={format}
          onChange={(e) => {
            setFormat(e.target.value as (typeof FEED_FORMATS)[number]);
          }}
          disabled={!canEdit}
          options={FEED_FORMATS.map((f) => ({
            value: f,
            label: f === 'AUTO' ? t('integrations.feedIn.formatAuto') : f,
          }))}
        />
        <Select
          label={t('integrations.feedIn.currency')}
          value={currency}
          onChange={(e) => {
            setCurrency(e.target.value as (typeof FEED_CURRENCIES)[number]);
          }}
          disabled={!canEdit}
          options={[
            { value: 'IRR', label: t('integrations.feedIn.rial') },
            { value: 'IRT', label: t('integrations.feedIn.toman') },
          ]}
        />
        <Input
          label={t('integrations.feedIn.interval')}
          type="number"
          min={1}
          max={168}
          value={interval}
          onChange={(e) => {
            setIntervalHours(e.target.value);
          }}
          disabled={!canEdit}
        />
      </div>
      {canEdit ? (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void save()} loading={busy} data-testid="feed-save">
            {t('integrations.feedIn.save')}
          </Button>
          {feed ? (
            <>
              <Button
                variant="secondary"
                onClick={() => void run()}
                disabled={busy || running}
                data-testid="feed-run"
              >
                {t('integrations.feedIn.runNow')}
              </Button>
              <Button
                variant="secondary"
                onClick={() => void pause(feed.status === 'PAUSED' ? 'ACTIVE' : 'PAUSED')}
                disabled={busy}
              >
                {feed.status === 'PAUSED'
                  ? t('integrations.feedIn.resume')
                  : t('integrations.feedIn.pause')}
              </Button>
            </>
          ) : null}
          {feed && isOwner ? (
            <Button
              variant="ghost"
              onClick={() => {
                setConfirm(true);
              }}
            >
              {t('integrations.feedIn.remove')}
            </Button>
          ) : null}
        </div>
      ) : null}

      {feed ? (
        <dl className="grid gap-2 rounded-lg border border-gray-200 p-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-gray-500">{t('integrations.feedIn.status')}</dt>
            <dd data-testid="feed-status">
              {t(`integrations.feedIn.statuses.${feed.status}` as MessageKey)}
            </dd>
          </div>
          <div>
            <dt className="text-gray-500">{t('integrations.feedIn.lastFetch')}</dt>
            <dd>{feed.lastFetchAt ? when(feed.lastFetchAt) : t('integrations.feedIn.never')}</dd>
          </div>
          <div>
            <dt className="text-gray-500">{t('integrations.feedIn.nextFetch')}</dt>
            <dd>{when(feed.nextFetchAt)}</dd>
          </div>
          {feed.lastError ? (
            <div>
              <dt className="text-gray-500">{t('integrations.feedIn.lastError')}</dt>
              <dd className="text-red-700">{errorText(feed.lastError)}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}

      {runs.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-bold">{t('integrations.feedIn.runs')}</h3>
          <ul className="flex flex-col gap-1 text-sm" data-testid="feed-runs">
            {runs.slice(0, 10).map((r) => (
              <li key={r.id} className="rounded border border-gray-100 p-2">
                <span className="font-medium">
                  {t(`integrations.feedIn.runStatuses.${r.status}` as MessageKey)}
                </span>{' '}
                · {when(r.startedAt)}
                {r.error ? <span className="text-red-700"> · {errorText(r.error)}</span> : null}
                <div className="text-gray-600">{countsText(r)}</div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {feed && feed.categories.length > 0 ? (
        <div className="flex flex-col gap-2" data-testid="feed-categories">
          <h3 className="text-sm font-bold">{t('integrations.feedIn.categories')}</h3>
          <p className="text-sm text-gray-600">{t('integrations.feedIn.categoriesHelp')}</p>
          {feed.categories.map((c) => (
            <div key={c.feedCategory} className="grid items-end gap-2 sm:grid-cols-2">
              <div className="text-sm">
                <div className="font-medium">{c.feedCategory}</div>
                <div className="text-gray-500">
                  {t('integrations.feedIn.items', { count: toFaDigits(c.items) })}
                  {c.suggestedCategoryId && !c.categoryId && categories
                    ? ` · ${t('integrations.feedIn.suggested', {
                        name: categoryLabel(categories, c.suggestedCategoryId),
                      })}`
                    : ''}
                </div>
              </div>
              <Select
                label={t('integrations.feedIn.ourCategory')}
                value={maps[c.feedCategory] ?? ''}
                onChange={(e) => {
                  setMaps((m) => ({ ...m, [c.feedCategory]: e.target.value }));
                }}
                disabled={!canEdit}
                options={leafOptions}
              />
            </div>
          ))}
          {canEdit ? (
            <Button variant="secondary" onClick={() => void saveMaps()} disabled={busy}>
              {t('integrations.feedIn.saveMaps')}
            </Button>
          ) : null}
        </div>
      ) : null}

      <Modal
        open={confirm}
        title={t('integrations.feedIn.remove')}
        closeLabel={t('common.close')}
        onClose={() => {
          setConfirm(false);
        }}
      >
        <p className="text-sm">{t('integrations.feedIn.removeConfirm')}</p>
        <div className="mt-4 flex gap-2">
          <Button onClick={() => void remove()} loading={busy}>
            {t('integrations.feedIn.remove')}
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setConfirm(false);
            }}
          >
            {t('common.cancel')}
          </Button>
        </div>
      </Modal>
    </section>
  );
}

/** M2.7 task 3: the shop's public feeds for Google and price aggregators. */
export function FeedOutSection() {
  const shop = useShop();
  const toast = useToast();
  const [view, setView] = useState<FeedExportView | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    authedCall(ep.feedExportGet, undefined, { params: { shopId: shop.id } })
      .then(setView)
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
  }, [shop.id, toast]);

  async function toggle(enabled: boolean) {
    try {
      setView(await authedCall(ep.feedExportPut, { enabled }, { params: { shopId: shop.id } }));
    } catch (err) {
      toast.show(messageOf(err), 'error');
    }
  }

  if (!view) return <p className="text-sm text-gray-500">…</p>;
  const links = [
    { key: 'google', label: t('integrations.feedOut.google'), url: view.urls.google },
    { key: 'json', label: t('integrations.feedOut.json'), url: view.urls.json },
    { key: 'csv', label: t('integrations.feedOut.csv'), url: view.urls.csv },
  ];
  return (
    <section className="flex flex-col gap-4" data-testid="feed-out">
      <div>
        <h2 className="font-bold">{t('integrations.feedOut.title')}</h2>
        <p className="text-sm text-gray-600">{t('integrations.feedOut.help')}</p>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={view.enabled}
          disabled={shop.role !== 'OWNER'}
          onChange={(e) => void toggle(e.target.checked)}
          data-testid="feed-export-toggle"
        />
        {t('integrations.feedOut.enable')}
      </label>
      {shop.status !== 'ACTIVE' ? (
        <p className="text-sm text-amber-700">{t('integrations.feedOut.notActive')}</p>
      ) : null}
      {view.enabled ? (
        <ul className="flex flex-col gap-2" data-testid="feed-export-links">
          {links.map((l) => (
            <li key={l.key} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="w-40 font-medium">{l.label}</span>
              <code dir="ltr" className="flex-1 break-all rounded bg-gray-50 p-1 text-xs">
                {l.url}
              </code>
              <Button
                variant="ghost"
                onClick={() => {
                  void navigator.clipboard.writeText(l.url).then(() => {
                    setCopied(l.key);
                  });
                }}
              >
                {copied === l.key
                  ? t('integrations.feedOut.copied')
                  : t('integrations.feedOut.copy')}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
