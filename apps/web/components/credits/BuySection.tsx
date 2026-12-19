'use client';
import {
  type CreditPackage,
  type CreditSummary,
  type PlanView,
  creditEndpoints,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, formatJalali, formatToman, toFaDigits } from '@stylist/ui';
import { useEffect, useState } from 'react';
import { authedCall, messageOf } from '../../lib/api';
import type { WalletOwner } from '../../lib/credits';

interface Plans {
  gateway?: 'fake' | 'none' | 'zarinpal' | undefined;
  plans: PlanView[];
  packages: CreditPackage[];
}
type Choice = { packageId: string } | { planCode: string };

function openPayment(owner: WalletOwner, choice: Choice, headers: Record<string, string>) {
  if (owner !== 'me') {
    return authedCall(creditEndpoints.shopPayment, choice, {
      headers,
      params: { shopId: owner.shopId },
    });
  }
  // Users buy packages only; the page shows no plans for a user wallet.
  if (!('packageId' in choice)) throw new Error('users buy packages only');
  return authedCall(creditEndpoints.myPayment, choice, { headers });
}

/**
 * Buy a credit package (shops and users) or a plan (shops), through the payment gateway. Prices
 * arrive in rial and are shown in toman (CLAUDE.md rule 4).
 */
export function BuySection({
  owner,
  wallet,
  canBuy,
}: {
  owner: WalletOwner;
  wallet: CreditSummary;
  canBuy: boolean;
}) {
  const [plans, setPlans] = useState<Plans | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    let cancelled = false;
    authedCall(creditEndpoints.plans)
      .then((p) => {
        if (!cancelled) setPlans(p);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(messageOf(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function start(choice: Choice, id: string) {
    setBusy(id);
    setError(undefined);
    try {
      // The API needs an Idempotency-Key; the buttons stay disabled while a payment opens.
      const { redirectUrl } = await openPayment(owner, choice, {
        'idempotency-key': crypto.randomUUID(),
      });
      window.location.assign(redirectUrl);
    } catch (err) {
      setError(messageOf(err));
      setBusy(null);
    }
  }

  if (!plans) return error ? <p className="text-sm text-red-700">{error}</p> : null;

  return (
    <div className="flex flex-col gap-4">
      {plans.gateway === 'fake' && (
        <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm">
          {t('fitting.demoPay')}
        </p>
      )}
      {plans.gateway === 'none' && <p role="status">{t('fitting.offPay')}</p>}
      {!canBuy ? <p className="text-sm text-gray-600">{t('credits.ownerOnly')}</p> : null}
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}

      <section className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-bold">{t('credits.buy')}</h2>
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-3" data-testid="packages">
          {plans.packages.map((p) => (
            <li
              key={p.id}
              className="grid grid-cols-2 items-center gap-2 rounded-2xl border border-stone-200 bg-stone-50 p-4 text-start md:flex md:flex-col md:text-center"
            >
              <span className="font-bold">
                {t('credits.packageCredits', { n: toFaDigits(p.credits) })}
              </span>
              <span className="text-end text-sm font-medium">
                {formatToman(BigInt(p.priceRial))}
              </span>
              <span className="col-span-full text-xs text-stone-600">
                {t('admin.credits.unit', {
                  n: Math.round(Number(p.priceRial) / 10 / p.credits).toLocaleString('fa-IR'),
                })}
              </span>
              {p.placeholder ? (
                <span className="text-xs text-gray-500">{t('credits.placeholderPrice')}</span>
              ) : null}
              <Button
                className="col-span-full w-full"
                disabled={
                  !canBuy ||
                  busy !== null ||
                  plans.gateway === 'none' ||
                  (plans.gateway === 'zarinpal' && p.placeholder === true)
                }
                loading={busy === `package:${p.id}`}
                onClick={() => void start({ packageId: p.id }, `package:${p.id}`)}
                aria-label={`${t('credits.buyPackage')} ${t('credits.packageCredits', { n: toFaDigits(p.credits) })}`}
              >
                {t('credits.buyPackage')}
              </Button>
            </li>
          ))}
        </ul>
      </section>

      {owner !== 'me' ? (
        <section className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm">
          <h2 className="font-bold">{t('credits.plans')}</h2>
          <p className="text-sm text-gray-700" data-testid="current-plan">
            {wallet.plan
              ? t('credits.currentPlan', {
                  name: wallet.plan.nameFa,
                  date: formatJalali(new Date(wallet.plan.endsAt)),
                })
              : t('credits.noPlan')}
          </p>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2" data-testid="plans">
            {plans.plans
              .filter((p) => BigInt(p.priceRialMonthly) > 0n)
              .map((p) => (
                <li
                  key={p.code}
                  className="flex flex-col gap-2 rounded-lg border border-gray-200 p-3"
                >
                  <span className="font-bold">{p.nameFa}</span>
                  <span className="text-sm text-gray-700">
                    {t('credits.planDetail', {
                      credits: toFaDigits(p.monthlyCredits),
                      discount: toFaDigits(p.discountPct),
                    })}
                  </span>
                  <span className="text-sm">
                    {t('credits.planPrice', { price: formatToman(BigInt(p.priceRialMonthly)) })}
                  </span>
                  {p.placeholder ? (
                    <span className="text-xs text-gray-500">{t('credits.placeholderPrice')}</span>
                  ) : null}
                  <Button
                    variant="secondary"
                    disabled={
                      !canBuy ||
                      busy !== null ||
                      plans.gateway === 'none' ||
                      (plans.gateway === 'zarinpal' && p.placeholder)
                    }
                    loading={busy === `plan:${p.code}`}
                    onClick={() => void start({ planCode: p.code }, `plan:${p.code}`)}
                    aria-label={`${t('credits.upgrade')} ${p.nameFa}`}
                  >
                    {t('credits.upgrade')}
                  </Button>
                </li>
              ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
