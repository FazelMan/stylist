'use client';
import { DetailFailure } from '../../../../../components/DetailFailure';
import {
  type AdminAccountDetail,
  type AdminAccountUsage,
  type AdminGrantRow,
  type LedgerEntry,
  adminCreditEndpoints,
  ledgerKindSchema,
} from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Input, Modal, Select, Skeleton, formatJalali } from '@stylist/ui';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { CreditsNav, Section } from '../../../../../components/admin/CreditsNav';
import { GrantForm } from '../../../../../components/admin/GrantForm';
import { messageOf } from '../../../../../lib/api';
import { faN, useAdmin } from '../../../../../lib/admin';

const jobType = (type: string) => t(`credits.jobTypes.${type}` as MessageKey);
const date = (iso: string) => formatJalali(new Date(iso));

/** One wallet: balance, lots, usage, grants with reversal, ledger, freeze (docs/07 §5.1 item 3). */
export default function AccountPage() {
  const { accountId } = useParams<{ accountId: string }>();
  const { call, canChange } = useAdmin();
  const [account, setAccount] = useState<AdminAccountDetail | null>(null);
  const [usage, setUsage] = useState<AdminAccountUsage | null>(null);
  const [grants, setGrants] = useState<AdminGrantRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [freezing, setFreezing] = useState(false);
  const [reason, setReason] = useState('');
  const [reversing, setReversing] = useState<AdminGrantRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [ledgerKey, setLedgerKey] = useState(0);

  const load = useCallback(() => {
    const params = { params: { accountId } };
    return Promise.all([
      call(adminCreditEndpoints.account, undefined, params),
      call(adminCreditEndpoints.usage, undefined, params),
      call(adminCreditEndpoints.grants, undefined, params),
    ]).then(
      ([a, u, g]) => {
        setAccount(a);
        setUsage(u);
        setGrants(g.items);
        setLedgerKey((k) => k + 1);
      },
      (err: unknown) => {
        setError(messageOf(err));
      },
    );
  }, [accountId, call]);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      setFreezing(false);
      setReversing(null);
      setReason('');
      await load();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  if (!account) {
    return (
      <div className="flex flex-col gap-4">
        <CreditsNav />
        {error ? (
          <DetailFailure message={error} back="/admin/credits/accounts" />
        ) : (
          <Skeleton className="h-40" />
        )}
      </div>
    );
  }

  const owner = account.shopId ? { shopId: account.shopId } : { userId: account.userId ?? '' };
  const params = { params: { accountId } };

  return (
    <div className="flex flex-col gap-4">
      <CreditsNav />
      <Section title={account.label} testId="account-summary">
        <p className="text-xs text-gray-500">
          {account.ownerType === 'SHOP' ? t('admin.credits.shop') : t('admin.credits.user')}
          {account.sublabel ? ` · ${account.sublabel}` : ''}
        </p>
        <dl className="grid grid-cols-3 gap-2 text-center">
          <div>
            <dt className="text-xs text-gray-500">{t('admin.credits.balance')}</dt>
            <dd className="text-lg font-bold" data-testid="account-balance">
              {faN(account.balance)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-gray-500">{t('admin.credits.reservedAll')}</dt>
            <dd className="text-lg font-bold">{faN(account.reserved)}</dd>
          </div>
          <div>
            <dt className="text-xs text-gray-500">{t('admin.credits.available')}</dt>
            <dd className="text-lg font-bold">{faN(account.available)}</dd>
          </div>
        </dl>
        {account.frozen ? (
          <p
            className="rounded bg-amber-50 p-2 text-sm text-amber-800"
            data-testid="account-frozen"
          >
            {t('admin.credits.frozen')}
          </p>
        ) : null}
        {canChange ? (
          <div>
            {account.frozen ? (
              <Button
                variant="secondary"
                loading={busy}
                onClick={() =>
                  void run(() => call(adminCreditEndpoints.unfreeze, undefined, params))
                }
                data-testid="account-unfreeze"
              >
                {t('admin.credits.unfreeze')}
              </Button>
            ) : (
              <Button
                variant="secondary"
                onClick={() => {
                  setFreezing(true);
                }}
                data-testid="account-freeze"
              >
                {t('admin.credits.freeze')}
              </Button>
            )}
          </div>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        ) : null}
      </Section>

      {canChange ? (
        <Section title={t('admin.credits.grant')}>
          <GrantForm
            recipient={{
              owner,
              label: account.label,
              balance: account.balance,
              reserved: account.reserved,
            }}
            onDone={() => void load()}
          />
        </Section>
      ) : null}

      <Section title={t('admin.credits.lots')}>
        {account.lots.length === 0 ? (
          <p className="text-sm text-gray-500">{t('credits.noLots')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-gray-100 text-sm">
            {account.lots.map((l) => (
              <li key={l.id} className="flex justify-between gap-2 py-2">
                <span>
                  {t(`credits.sources.${l.source}` as MessageKey)} · {faN(l.remaining)} /{' '}
                  {faN(l.amount)}
                </span>
                <span className="text-gray-500">
                  {l.expiresAt
                    ? t('admin.credits.lotExpires', { date: date(l.expiresAt) })
                    : t('admin.credits.noExpiry')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {usage ? (
        <Section title={t('admin.credits.usage')}>
          {usage.usageByType.length === 0 ? (
            <p className="text-sm text-gray-500">{t('credits.noUsage')}</p>
          ) : (
            <ul className="flex flex-col gap-1 text-sm">
              {usage.usageByType.map((u) => (
                <li key={u.type} className="flex justify-between">
                  <span>{jobType(u.type)}</span>
                  <span>{faN(u.credits)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-gray-500">
            {t('admin.credits.providerCostWallet', { usd: usage.providerCostUsd })}
          </p>
          {usage.running.length > 0 ? (
            <div>
              <h3 className="text-sm font-medium">{t('admin.credits.running')}</h3>
              <ul className="text-xs text-gray-600">
                {usage.running.map((j) => (
                  <li key={j.jobId} dir="ltr" className="text-end">
                    {jobType(j.type)} · {j.status} · {j.jobId}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </Section>
      ) : null}

      <Section title={t('admin.credits.grantsList')} testId="account-grants">
        {grants.length === 0 ? (
          <p className="text-sm text-gray-500">{t('admin.credits.noResults')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-gray-100 text-sm">
            {grants.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <span className="block">
                    {t(`admin.credits.direction${g.direction}`)} {faN(g.amount)} ·{' '}
                    {t(`grantReasons.${g.reasonCode}` as MessageKey)}
                  </span>
                  <span className="block text-xs text-gray-500" dir="auto">
                    {date(g.createdAt)} · {g.reasonText}
                    {g.remaining !== null
                      ? ` · ${t('admin.credits.remaining', { n: faN(g.remaining) })}`
                      : ''}
                  </span>
                </span>
                {g.reversedAt ? (
                  <span className="text-xs text-gray-500">{t('admin.credits.reversedAt')}</span>
                ) : canChange && g.direction === 'GRANT' ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setReversing(g);
                    }}
                    data-testid="grant-reverse"
                  >
                    {t('admin.credits.reverse')}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Ledger key={ledgerKey} accountId={accountId} />

      <Modal
        open={freezing}
        title={t('admin.credits.freeze')}
        closeLabel={t('common.close')}
        onClose={() => {
          setFreezing(false);
        }}
      >
        <div className="flex flex-col gap-3">
          <Input
            label={t('admin.credits.freezeReason')}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
            }}
            data-testid="freeze-reason"
          />
          {error ? (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          ) : null}
          <Button
            loading={busy}
            disabled={reason.trim().length < 3}
            onClick={() =>
              void run(() => call(adminCreditEndpoints.freeze, { reason: reason.trim() }, params))
            }
            data-testid="freeze-confirm"
          >
            {t('admin.credits.confirm')}
          </Button>
        </div>
      </Modal>

      <Modal
        open={reversing !== null}
        title={t('admin.credits.reverseTitle')}
        closeLabel={t('common.close')}
        onClose={() => {
          setReversing(null);
        }}
      >
        {reversing ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm">
              {t('admin.credits.reverseIntro', {
                back: faN(reversing.remaining ?? 0),
                amount: faN(reversing.amount),
                used: faN(reversing.amount - (reversing.remaining ?? 0)),
              })}
            </p>
            <Input
              label={t('admin.credits.reasonText')}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
              }}
            />
            {error ? (
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
            ) : null}
            <Button
              loading={busy}
              disabled={reason.trim().length < 3}
              onClick={() =>
                void run(() =>
                  call(
                    adminCreditEndpoints.reverse,
                    { reasonText: reason.trim() },
                    { params: { grantId: reversing.id } },
                  ),
                )
              }
              data-testid="reverse-confirm"
            >
              {t('admin.credits.confirm')}
            </Button>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

function Ledger({ accountId }: { accountId: string }) {
  const { call } = useAdmin();
  const [kind, setKind] = useState('');
  const [items, setItems] = useState<LedgerEntry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);

  const load = useCallback(
    (after?: string) => {
      const query: Record<string, string> = {};
      if (kind) query.kind = kind;
      if (after) query.cursor = after;
      return call(adminCreditEndpoints.ledger, undefined, { params: { accountId }, query }).then(
        (page) => {
          setItems((prev) => (after ? [...prev, ...page.items] : page.items));
          setCursor(page.nextCursor);
        },
        () => undefined,
      );
    },
    [accountId, call, kind],
  );

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Section title={t('admin.credits.ledger')} testId="account-ledger">
      <Select
        label={t('admin.credits.ledgerKind')}
        value={kind}
        onChange={(e) => {
          setKind(e.target.value);
        }}
        options={[
          { value: '', label: t('admin.credits.allKinds') },
          ...ledgerKindSchema.options.map((k) => ({ value: k, label: t(`credits.kinds.${k}`) })),
        ]}
      />
      {items.length === 0 ? (
        <p className="text-sm text-gray-500">{t('credits.noLedger')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-gray-100 text-sm">
          {items.map((e) => (
            <li key={e.id} className="flex justify-between gap-2 py-2">
              <span className="min-w-0">
                <span className="block">{t(`credits.kinds.${e.kind}`)}</span>
                <span className="block text-xs text-gray-500">
                  {formatJalali(new Date(e.createdAt), true)}
                </span>
              </span>
              <span className="shrink-0 text-end">
                <span className="block" dir="ltr">
                  {e.amount > 0 ? '+' : ''}
                  {faN(e.amount)}
                </span>
                <span className="block text-xs text-gray-500">
                  {t('credits.balanceAfter', { n: faN(e.balanceAfter) })}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {cursor ? (
        <Button variant="secondary" onClick={() => void load(cursor)}>
          {t('admin.credits.loadMore')}
        </Button>
      ) : null}
    </Section>
  );
}
