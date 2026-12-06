'use client';
import { type AdminCosts, adminOpsEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Input, toFaDigits } from '@stylist/ui';
import { type SubmitEvent, useCallback, useEffect, useState } from 'react';
import { Section } from '../../../components/admin/CreditsNav';
import { messageOf } from '../../../lib/api';
import { faN, tehranDay, useAdmin } from '../../../lib/admin';

const pct = (x: number) => `${toFaDigits(Math.round(x * 100))}٪`;
const usd = (s: string | null) => (s === null ? '—' : `$${s}`);

/** Daily provider cost per adapter, cost per PASS image and accept rate (M1.11 §5). */
export default function CostsPage() {
  const { call } = useAdmin();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState<AdminCosts | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    const query: Record<string, string> = {};
    if (from) query.from = tehranDay(from);
    if (to) query.to = tehranDay(to, true);
    return call(adminOpsEndpoints.costs, undefined, { query }).then(
      (d) => {
        setError(null);
        setData(d);
      },
      (err: unknown) => {
        setError(messageOf(err));
      },
    );
  }, [call, from, to]);

  useEffect(() => {
    void load();
    // First load only; later loads run on submit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    void load();
  }

  return (
    <div className="flex flex-col gap-4">
      <Section title={t('admin.costs.title')} testId="costs-page">
        <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
          <Input
            type="date"
            label={t('admin.costs.from')}
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
            }}
          />
          <Input
            type="date"
            label={t('admin.costs.to')}
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
            }}
          />
          <Button type="submit">{t('admin.costs.show')}</Button>
        </form>
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        ) : null}
      </Section>
      <Section title={t('admin.costs.byAdapter')}>
        {data && data.byAdapter.length === 0 ? (
          <p className="text-sm text-gray-500">{t('admin.costs.empty')}</p>
        ) : null}
        <ul
          className="flex flex-col divide-y divide-gray-100 text-sm"
          data-testid="costs-by-adapter"
        >
          {(data?.byAdapter ?? []).map((a) => (
            <li key={a.adapter} className="grid grid-cols-2 gap-1 py-2">
              <span className="font-medium" dir="ltr">
                {a.adapter}
              </span>
              <span className="text-end" dir="ltr">
                {usd(a.usd)}
              </span>
              <span className="text-gray-500">{t('admin.costs.perPassed')}</span>
              <span className="text-end" dir="ltr">
                {usd(a.usdPerPassed)}
              </span>
              <span className="text-gray-500">{t('admin.costs.acceptRate')}</span>
              <span className="text-end">
                {pct(a.acceptRate)} ({faN(a.passed)}/{faN(a.attempts)})
              </span>
            </li>
          ))}
        </ul>
      </Section>
      <Section title={t('admin.costs.byDay')}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-gray-500">
              <tr>
                <th className="p-1 text-start">{t('admin.costs.day')}</th>
                <th className="p-1 text-start">{t('admin.costs.adapter')}</th>
                <th className="p-1 text-end">{t('admin.costs.usd')}</th>
                <th className="p-1 text-end">{t('admin.costs.passed')}</th>
              </tr>
            </thead>
            <tbody>
              {(data?.byDay ?? []).map((d) => (
                <tr key={`${d.day}-${d.adapter}`} className="border-t border-gray-100">
                  <td className="p-1" dir="ltr">
                    {d.day}
                  </td>
                  <td className="p-1" dir="ltr">
                    {d.adapter}
                  </td>
                  <td className="p-1 text-end" dir="ltr">
                    {usd(d.usd)}
                  </td>
                  <td className="p-1 text-end">
                    {faN(d.passed)}/{faN(d.attempts)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}
