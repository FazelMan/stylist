'use client';
import { type AgentPlanView, agentEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Skeleton, formatJalali, toFaDigits } from '@stylist/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { authedCall, messageOf } from '../../../lib/api';
import { useRequireLogin } from '../../../lib/require-login';

/** M4.4 (ADR 0039): the buyer's multi-shop purchases; each opens its one tracking page. */
export default function AgentPlansPage() {
  const ok = useRequireLogin('/account/agent');
  const [plans, setPlans] = useState<AgentPlanView[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ok) return;
    let live = true;
    authedCall(agentEndpoints.list)
      .then((r) => {
        if (live) setPlans(r.items);
      })
      .catch((err: unknown) => {
        if (live) setError(messageOf(err));
      });
    return () => {
      live = false;
    };
  }, [ok]);

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 p-4">
      <Link href="/account" className="text-sm underline">
        {t('buyer.account')}
      </Link>
      <h1 className="text-xl font-bold">{t('agent.myPlans')}</h1>
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : !plans ? (
        <Skeleton className="h-24" />
      ) : plans.length === 0 ? (
        <div className="account-empty">
          <p>{t('agent.empty')}</p>
          <Link href="/stylist">{t('editorial.try')}</Link>
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {plans.map((p) => (
            <li key={p.id}>
              <Link
                href={`/account/agent/${p.id}`}
                className="flex flex-col gap-1 rounded-xl bg-white p-4 text-sm shadow-sm"
                data-testid="agent-plan-link"
              >
                <span className="font-medium">{p.groups.map((g) => g.shop.name).join('، ')}</span>
                <span className="text-gray-500">
                  {t('agent.planOf', {
                    count: toFaDigits(p.groups.length),
                    date: formatJalali(new Date(p.createdAt)),
                  })}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
