'use client';
import { DetailFailure } from '../../../../components/DetailFailure';
import { type AgentGroup, type AgentPlanView, ApiError, agentEndpoints } from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Input, Skeleton, formatToman, toFaDigits, useToast } from '@stylist/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { authedCall, messageOf } from '../../../../lib/api';

const FIELDS = ['recipientName', 'phone', 'province', 'city', 'address', 'postalCode'] as const;
type Field = (typeof FIELDS)[number];
const label = (key: string, vars?: Record<string, string>) => t(`agent.${key}` as MessageKey, vars);

/**
 * M4.4 (ADR 0039): the agent's plan and the one page that tracks every shop. Each shop is bought
 * only when the buyer presses that shop's own «confirm and pay» with its total in front of them;
 * the payment page opens for that one order. Nothing is paid by the agent.
 */
export default function AgentPlanPage() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const [plan, setPlan] = useState<AgentPlanView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<Record<Field, string>>({
    recipientName: '',
    phone: '',
    province: '',
    city: '',
    address: '',
    postalCode: '',
  });
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    authedCall(agentEndpoints.get, undefined, { params: { planId: id } })
      .then((p) => {
        if (live) setPlan(p);
      })
      .catch((err: unknown) => {
        if (live) setError(messageOf(err));
      });
    return () => {
      live = false;
    };
  }, [id]);

  const filled = FIELDS.every((f) => form[f].trim().length > 0);

  async function confirm(g: AgentGroup) {
    setBusy(g.shop.slug);
    try {
      const r = await authedCall(
        agentEndpoints.confirm,
        { ...form, shopSlug: g.shop.slug, expectedTotalRial: g.totalRial, confirm: true },
        { params: { planId: id }, headers: { 'Idempotency-Key': crypto.randomUUID() } },
      );
      window.location.assign(r.payUrl);
    } catch (err) {
      toast.show(messageOf(err), 'error');
      // A changed price or a lost race: show the plan as it is now.
      if (err instanceof ApiError && err.status === 409) {
        setPlan(await authedCall(agentEndpoints.get, undefined, { params: { planId: id } }));
      }
      setBusy(null);
    }
  }

  if (error) {
    return (
      <main className="p-4">
        <DetailFailure message={error} back="/account/agent" />
      </main>
    );
  }
  if (!plan) return <Skeleton className="m-4 h-40" />;
  const open = plan.groups.some((g) => !g.order && !g.blocked) && !plan.expired;

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 p-4" data-testid="agent-plan">
      <Link href="/account/agent" className="text-sm underline">
        {t('agent.myPlans')}
      </Link>
      <h1 className="text-xl font-bold">{label('title')}</h1>
      <p className="text-sm text-gray-600">{label('intro')}</p>
      {plan.expired ? (
        <p role="alert" className="text-sm text-amber-700" data-testid="agent-expired">
          {label('expired')}
        </p>
      ) : null}
      {plan.groups.map((g) => (
        <section
          key={g.shop.slug}
          className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm"
          data-testid="agent-group"
        >
          <h2 className="font-bold">
            <Link href={`/s/${g.shop.slug}`} className="text-brand-700">
              {g.shop.name}
            </Link>
          </h2>
          <ul className="flex flex-col gap-1 text-sm">
            {g.lines.map((l) => (
              <li key={l.variantId} className="flex justify-between gap-2">
                <span>
                  {l.title} · {l.colorName} · {toFaDigits(l.size)}
                  {l.quantity > 1 ? ` × ${toFaDigits(l.quantity)}` : ''}
                  {!l.available ? (
                    <span className="text-red-700"> ({label('unavailable')})</span>
                  ) : null}
                </span>
                <span>{formatToman(BigInt(l.unitPriceRial) * BigInt(l.quantity))}</span>
              </li>
            ))}
          </ul>
          <p className="flex justify-between font-bold">
            <span>{label('shopTotal')}</span>
            <span data-testid="agent-group-total">{formatToman(BigInt(g.totalRial))}</span>
          </p>
          {g.order ? (
            <div className="flex items-center justify-between text-sm" data-testid="agent-order">
              <span>
                {label('orderCode', { code: g.order.code })} ·{' '}
                {t(`orders.statuses.${g.order.status}` as MessageKey)}
              </span>
              <Link href={`/account/orders/${g.order.id}`} className="text-brand-700 underline">
                {g.order.pay ? label('payNow') : label('details')}
              </Link>
            </div>
          ) : g.blocked ? (
            <p className="text-sm text-gray-600" data-testid="agent-blocked">
              {label(`blocked.${g.blocked}`)}{' '}
              <Link href={`/s/${g.shop.slug}`} className="text-brand-700 underline">
                {label('openShop')}
              </Link>
            </p>
          ) : (
            <Button
              disabled={!filled || plan.expired || busy !== null}
              loading={busy === g.shop.slug}
              onClick={() => void confirm(g)}
              data-testid="agent-confirm"
            >
              {label('confirmPay', { total: formatToman(BigInt(g.totalRial)) })}
            </Button>
          )}
        </section>
      ))}
      {open ? (
        <section className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm">
          <h2 className="font-bold">{t('orders.addressTitle')}</h2>
          {FIELDS.map((f) => (
            <Input
              key={f}
              label={t(`orders.${f}`)}
              value={form[f]}
              inputMode={f === 'phone' || f === 'postalCode' ? 'numeric' : undefined}
              onChange={(e) => {
                setForm({ ...form, [f]: e.target.value });
              }}
              data-testid={`agent-${f}`}
            />
          ))}
          <p className="text-xs text-gray-500">{label('noAutoPay')}</p>
        </section>
      ) : null}
    </main>
  );
}
