'use client';
import { type CreditSummary, type LedgerEntry, creditEndpoints } from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, formatJalali, toFaDigits } from '@stylist/ui';
import { useCallback, useEffect, useState } from 'react';
import { authedCall, messageOf } from '../../lib/api';
import type { WalletOwner } from '../../lib/credits';

function jobTypeLabel(type: string): string {
  const key = `credits.jobTypes.${type}` as MessageKey;
  try {
    return t(key);
  } catch {
    return t('credits.jobTypes.OTHER');
  }
}

/** Positive amounts add to the balance; RESERVE and RELEASE move only the reserved part. */
function signed(entry: LedgerEntry): string {
  const n = toFaDigits(entry.amount);
  switch (entry.kind) {
    case 'PURCHASE':
    case 'PLAN_MONTHLY':
    case 'AUTO_GRANT':
    case 'ADMIN_GRANT':
      return `+${n}`;
    case 'RESERVE':
    case 'RELEASE':
      return n;
    default:
      return `−${n}`;
  }
}

/** Balance, lots with expiry, usage by job type and the ledger with Persian notes (docs/07 §4). */
export function WalletView({ owner, wallet }: { owner: WalletOwner; wallet: CreditSummary }) {
  return (
    <div className="flex flex-col gap-4">
      <section className="wallet-overview grid grid-cols-3 gap-2 rounded-xl bg-white p-4 shadow-sm">
        <Stat label={t('credits.available')} value={wallet.available} testId="wallet-available" />
        <Stat label={t('credits.balance')} value={wallet.balance} testId="wallet-balance" />
        <Stat label={t('credits.reserved')} value={wallet.reserved} testId="wallet-reserved" />
        {wallet.frozen ? (
          <p role="status" className="col-span-full text-sm text-amber-800">
            {t('credits.frozen')}
          </p>
        ) : wallet.available < wallet.lowBalanceAt ? (
          <p role="status" className="col-span-full text-sm text-amber-800">
            {t('credits.lowBalance')}
          </p>
        ) : null}
      </section>

      <section className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-bold">{t('credits.lots')}</h2>
        {wallet.lots.length === 0 ? (
          <p className="text-sm text-gray-500">{t('credits.noLots')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-gray-100" data-testid="wallet-lots">
            {wallet.lots.map((lot) => (
              <li key={lot.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span className="flex flex-col">
                  <span>{t(`credits.sources.${lot.source}`)}</span>
                  <span className="text-xs text-gray-500">
                    {lot.expiresAt
                      ? t('credits.lotExpires', { date: formatJalali(new Date(lot.expiresAt)) })
                      : t('credits.lotNoExpiry')}
                  </span>
                </span>
                <span className="font-medium">
                  {t('credits.lotRemaining', {
                    remaining: toFaDigits(lot.remaining),
                    amount: toFaDigits(lot.amount),
                  })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-bold">{t('credits.usage')}</h2>
        {wallet.usageByType.length === 0 ? (
          <p className="text-sm text-gray-500">{t('credits.noUsage')}</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {wallet.usageByType.map((u) => (
              <li key={u.type} className="flex justify-between">
                <span>{jobTypeLabel(u.type)}</span>
                <span>{t('credits.unit', { n: toFaDigits(u.credits) })}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Ledger owner={owner} version={`${String(wallet.balance)}:${String(wallet.reserved)}`} />
    </div>
  );
}

function Stat({ label, value, testId }: { label: string; value: number; testId: string }) {
  return (
    <div className="flex flex-col items-center gap-1 text-center">
      <span className="text-2xl font-bold" data-testid={testId}>
        {toFaDigits(value)}
      </span>
      <span className="text-xs text-gray-500">{label}</span>
    </div>
  );
}

/** Ledger pages, newest first; reloads when the wallet changes (`version`). */
function Ledger({ owner, version }: { owner: WalletOwner; version: string }) {
  const [items, setItems] = useState<LedgerEntry[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  // A string key, so a new `owner` object with the same shop does not refetch.
  const key = owner === 'me' ? null : owner.shopId;
  const page = useCallback(
    (after: string | null) => {
      const query = after ? { cursor: after } : undefined;
      return key === null
        ? authedCall(creditEndpoints.myLedger, undefined, { query })
        : authedCall(creditEndpoints.shopLedger, undefined, { params: { shopId: key }, query });
    },
    [key],
  );

  useEffect(() => {
    let cancelled = false;
    page(null)
      .then((p) => {
        if (cancelled) return;
        setItems(p.items);
        setCursor(p.nextCursor);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(messageOf(err));
      });
    return () => {
      cancelled = true;
    };
  }, [page, version]);

  async function more() {
    if (!cursor) return;
    setBusy(true);
    try {
      const p = await page(cursor);
      setItems((prev) => [...(prev ?? []), ...p.items]);
      setCursor(p.nextCursor);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm">
      <h2 className="font-bold">{t('credits.ledger')}</h2>
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      {items === null ? null : items.length === 0 ? (
        <p className="text-sm text-gray-500">{t('credits.noLedger')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-gray-100" data-testid="wallet-ledger">
          {items.map((e) => (
            <li key={e.id} className="flex items-start justify-between gap-2 py-2 text-sm">
              <span className="flex min-w-0 flex-col">
                <span data-testid="ledger-kind">{t(`credits.kinds.${e.kind}`)}</span>
                {e.noteFa ? <span className="text-xs text-gray-600">{e.noteFa}</span> : null}
                <span className="text-xs text-gray-500">
                  {formatJalali(new Date(e.createdAt), true)}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end">
                <span className="font-medium" dir="ltr">
                  {signed(e)}
                </span>
                <span className="text-xs text-gray-500">
                  {t('credits.balanceAfter', { n: toFaDigits(e.balanceAfter) })}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {cursor ? (
        <Button variant="secondary" loading={busy} onClick={() => void more()}>
          {t('credits.loadMore')}
        </Button>
      ) : null}
    </section>
  );
}
