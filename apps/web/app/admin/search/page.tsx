'use client';
import {
  type ClusterCandidate,
  type SearchStatus,
  type Synonyms,
  adminSearchEndpoints,
} from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Input, formatToman, toFaDigits, useToast } from '@stylist/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Section } from '../../../components/admin/CreditsNav';
import { messageOf } from '../../../lib/api';
import { useAdmin } from '../../../lib/admin';

const label = (key: string, params?: Record<string, string>) =>
  t(`admin.search.${key}` as MessageKey, params);

/** Public search in the console (M2.1): status, synonyms, the cluster review queue, reindex. */
export default function AdminSearchPage() {
  const { call, canChange } = useAdmin();
  const toast = useToast();
  const [status, setStatus] = useState<SearchStatus | null>(null);
  const [synonyms, setSynonyms] = useState<Synonyms | null>(null);
  const [extra, setExtra] = useState('');
  const [items, setItems] = useState<ClusterCandidate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [productId, setProductId] = useState('');
  // The filter and the latest request live in refs: a reload started by an action that began
  // before the filter changed must neither use the old filter nor overwrite a newer answer.
  const filter = useRef('');
  const seq = useRef(0);

  const load = useCallback(() => {
    const mine = (seq.current += 1);
    const id = filter.current;
    return Promise.all([
      call(adminSearchEndpoints.status),
      call(adminSearchEndpoints.synonyms),
      call(adminSearchEndpoints.candidates, undefined, {
        query: { status: 'PENDING', ...(id ? { productId: id } : {}) },
      }),
    ]).then(
      ([s, syn, list]) => {
        if (mine !== seq.current) return;
        setStatus(s);
        setSynonyms(syn);
        setExtra(syn.extra.join('\n'));
        setItems(list.items);
        setError(null);
      },
      (err: unknown) => {
        setError(messageOf(err));
      },
    );
  }, [call]);

  useEffect(() => {
    filter.current = productId;
    void load();
  }, [load, productId]);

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

  const lines = extra
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  return (
    <div className="flex flex-col gap-4" data-testid="admin-search-page">
      <Section title={label('title')}>
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        ) : null}
        {status ? (
          <dl className="grid grid-cols-2 gap-2 text-sm" data-testid="search-status">
            <dt className="text-gray-500">{label('enabled')}</dt>
            <dd>{status.enabled ? label('on') : label('off')}</dd>
            <dt className="text-gray-500">{label('index')}</dt>
            <dd dir="ltr" className="truncate text-end">
              {status.index ?? label('unreachable')}
            </dd>
            <dt className="text-gray-500">{label('documents')}</dt>
            <dd>{status.documents === null ? '—' : toFaDigits(status.documents)}</dd>
            <dt className="text-gray-500">{label('outbox')}</dt>
            <dd>{toFaDigits(status.outboxPending)}</dd>
            <dt className="text-gray-500">{label('pending')}</dt>
            <dd>{toFaDigits(status.pendingCandidates)}</dd>
          </dl>
        ) : null}
        {canChange ? (
          <Button
            variant="secondary"
            loading={busy === 'reindex'}
            onClick={() =>
              void run('reindex', async () => {
                const r = await call(adminSearchEndpoints.reindex);
                return label('reindexed', { count: toFaDigits(r.documents) });
              })
            }
            data-testid="search-reindex"
          >
            {label('reindex')}
          </Button>
        ) : null}
      </Section>

      <Section title={label('synonyms')}>
        <p className="text-xs text-gray-500">{label('synonymsHint')}</p>
        {synonyms ? (
          <details className="text-sm">
            <summary className="cursor-pointer text-gray-700">
              {label('synonymsBase', { count: toFaDigits(synonyms.base.length) })}
            </summary>
            <pre className="mt-2 max-h-60 overflow-auto rounded bg-gray-50 p-2 text-xs" dir="auto">
              {synonyms.base.join('\n')}
            </pre>
          </details>
        ) : null}
        <label className="flex flex-col gap-1 text-sm">
          <span>{label('synonymsExtra')}</span>
          <textarea
            value={extra}
            readOnly={!canChange}
            onChange={(e) => {
              setExtra(e.target.value);
            }}
            rows={6}
            dir="auto"
            className="rounded-lg border border-gray-300 p-2 text-sm"
            data-testid="search-synonyms"
          />
        </label>
        {canChange ? (
          <Button
            loading={busy === 'synonyms'}
            onClick={() =>
              void run('synonyms', async () => {
                await call(adminSearchEndpoints.putSynonyms, { extra: lines });
                return label('saved');
              })
            }
            data-testid="search-synonyms-save"
          >
            {label('save')}
          </Button>
        ) : null}
      </Section>

      <Section title={label('clusters')}>
        <p className="text-xs text-gray-500">{label('clustersHint')}</p>
        {canChange ? (
          <Button
            variant="secondary"
            loading={busy === 'scan'}
            onClick={() =>
              void run('scan', async () => {
                const r = await call(adminSearchEndpoints.scan);
                return label('scanned', { count: toFaDigits(r.created) });
              })
            }
            data-testid="search-scan"
          >
            {label('scan')}
          </Button>
        ) : null}
        <Input
          label={label('productFilter')}
          value={productId}
          dir="ltr"
          onChange={(e) => {
            setProductId(e.target.value.trim());
          }}
          data-testid="search-candidate-filter"
        />
        {items && items.length === 0 ? (
          <p className="text-sm text-gray-500">{label('empty')}</p>
        ) : null}
        <ul className="flex flex-col divide-y divide-gray-100" data-testid="search-candidates">
          {(items ?? []).map((c) => (
            <li key={c.id} className="flex flex-col gap-2 py-3" data-testid="search-candidate">
              <div className="grid grid-cols-2 gap-3">
                {[c.a, c.b].map((side) => (
                  <div key={side.productId} className="flex gap-2 text-xs">
                    {side.thumbUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- public-media thumbnail
                      <img
                        src={side.thumbUrl}
                        alt=""
                        width={56}
                        height={75}
                        className="h-[75px] w-14 shrink-0 rounded bg-gray-100 object-cover"
                      />
                    ) : null}
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="font-medium" dir="auto">
                        {side.title || label('notPublic')}
                      </span>
                      <span className="text-gray-500" dir="auto">
                        {side.shopName}
                      </span>
                      {side.minPriceRial ? (
                        <span>{formatToman(BigInt(side.minPriceRial))}</span>
                      ) : null}
                    </span>
                  </div>
                ))}
              </div>
              <p className="text-xs text-gray-500">
                {label('distance', { value: toFaDigits(c.hamming) })} ·{' '}
                {label('similarity', { value: toFaDigits(Math.round(c.titleSimilarity * 100)) })}
              </p>
              {canChange ? (
                <div className="flex gap-2">
                  <Button
                    loading={busy === `a${c.id}`}
                    onClick={() =>
                      void run(`a${c.id}`, async () => {
                        await call(
                          adminSearchEndpoints.decide,
                          { approve: true },
                          { params: { id: c.id } },
                        );
                        return label('approved');
                      })
                    }
                    data-testid="search-approve"
                  >
                    {label('approve')}
                  </Button>
                  <Button
                    variant="secondary"
                    loading={busy === `r${c.id}`}
                    onClick={() =>
                      void run(`r${c.id}`, async () => {
                        await call(
                          adminSearchEndpoints.decide,
                          { approve: false },
                          { params: { id: c.id } },
                        );
                        return label('rejected');
                      })
                    }
                  >
                    {label('reject')}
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
