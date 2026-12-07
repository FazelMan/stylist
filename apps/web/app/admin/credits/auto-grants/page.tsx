'use client';
import { type AutoGrantRuleView, adminCreditEndpoints } from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Input, formatJalali } from '@stylist/ui';
import { type SubmitEvent, useCallback, useState } from 'react';
import { CreditsNav, Section } from '../../../../components/admin/CreditsNav';
import { messageOf } from '../../../../lib/api';
import { faN, toLatinDigits, useAdmin, useAdminData } from '../../../../lib/admin';

/** Welcome grants and plan monthly credits (docs/07 §5.1 item 6). */
export default function AutoGrantsPage() {
  const { call } = useAdmin();
  const fetcher = useCallback(() => call(adminCreditEndpoints.autoGrants), [call]);
  const { data, error, reload } = useAdminData(fetcher);

  return (
    <div className="flex flex-col gap-4">
      <CreditsNav />
      <Section title={t('admin.credits.rules')} testId="auto-grants">
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        ) : null}
        {(data?.rules ?? []).map((r) => (
          <RuleForm key={`${r.id}-${r.updatedAt}`} rule={r} onSaved={() => void reload()} />
        ))}
      </Section>
      <Section title={t('admin.credits.plansMonthly')}>
        <ul className="flex flex-col divide-y divide-gray-100 text-sm">
          {(data?.plans ?? []).map((p) => (
            <li key={p.code} className="flex justify-between py-2">
              <span>{p.nameFa}</span>
              <span>{faN(p.monthlyCredits)}</span>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

function RuleForm({ rule, onSaved }: { rule: AutoGrantRuleView; onSaved: () => void }) {
  const { call, canChange } = useAdmin();
  const [amount, setAmount] = useState(String(rule.amount));
  const [days, setDays] = useState(rule.expiresInDays === null ? '' : String(rule.expiresInDays));
  const [active, setActive] = useState(rule.active);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const n = Number(toLatinDigits(amount.trim()));
    const d = days.trim() ? Number(toLatinDigits(days.trim())) : null;
    if (!Number.isInteger(n) || n < 0 || (d !== null && (!Number.isInteger(d) || d < 1))) {
      setError(t('errors.VALIDATION_FAILED'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await call(
        adminCreditEndpoints.updateAutoGrant,
        { amount: n, expiresInDays: d, active },
        { params: { ruleId: rule.id } },
      );
      onSaved();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(e) => void save(e)}
      className="flex flex-col gap-2 rounded-lg border border-gray-100 p-3"
      data-testid={`rule-${rule.trigger}`}
    >
      <h3 className="font-medium">{t(`admin.credits.trigger${rule.trigger}` as MessageKey)}</h3>
      <div className="grid grid-cols-2 gap-2">
        <Input
          label={t('admin.credits.amount')}
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value);
          }}
          inputMode="numeric"
          dir="ltr"
          disabled={!canChange}
        />
        <Input
          label={t('admin.credits.expiresInDays')}
          value={days}
          onChange={(e) => {
            setDays(e.target.value);
          }}
          inputMode="numeric"
          dir="ltr"
          disabled={!canChange}
        />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={active}
          disabled={!canChange}
          onChange={(e) => {
            setActive(e.target.checked);
          }}
        />
        {t('admin.credits.active')}
      </label>
      <p className="text-xs text-gray-500">{formatJalali(new Date(rule.updatedAt), true)}</p>
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
      {canChange ? (
        <Button type="submit" loading={busy}>
          {t('admin.credits.save')}
        </Button>
      ) : null}
    </form>
  );
}
