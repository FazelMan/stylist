'use client';
import {
  CART_MAX_QUANTITY,
  ORDER_PAYMENT_METHODS,
  type OrderPaymentMethod,
  adviceArmOf,
  authEndpoints,
  orderEndpoints,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Input, cn, formatToman, toFaDigits, useToast } from '@stylist/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type SubmitEvent, useEffect, useState } from 'react';
import { ApiError } from '@stylist/contracts';
import { deviceId } from '../../lib/analytics';
import { authedCall, messageOf } from '../../lib/api';
import { useSignedIn } from '../../lib/buyer';
import { useCart } from '../../lib/cart';

const FIELDS = ['recipientName', 'phone', 'province', 'city', 'address', 'postalCode'] as const;
type Field = (typeof FIELDS)[number];

/**
 * Cart and checkout (M2.6, ADR 0025): lines from this browser, an address, the payment method and
 * one «place order» (Idempotency-Key per attempt). Prices shown are a snapshot; the order uses the
 * server's prices. Online payment shows only when the platform has it on.
 */
export function CartCheckout({ slug, onlinePayment }: { slug: string; onlinePayment: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const signedIn = useSignedIn();
  const { lines, ready, set } = useCart(slug);
  const [form, setForm] = useState<Record<Field, string>>({
    recipientName: '',
    phone: '',
    province: '',
    city: '',
    address: '',
    postalCode: '',
  });
  const [note, setNote] = useState('');
  const [payment, setPayment] = useState<OrderPaymentMethod>(onlinePayment ? 'ONLINE' : 'ARRANGE');
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(() => crypto.randomUUID());
  // The recipient's phone starts as the signed-in account's number; the buyer may change it
  // (a gift for someone else, ADR 0025).
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    authedCall(authEndpoints.me)
      .then((me) => {
        if (!live) return;
        const local = me.phone.startsWith('+98') ? `0${me.phone.slice(3)}` : me.phone;
        setForm((f) => (f.phone ? f : { ...f, phone: local }));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [signedIn]);
  const methods = ORDER_PAYMENT_METHODS.filter((m) => m !== 'ONLINE' || onlinePayment);

  const total = lines.reduce((sum, l) => sum + BigInt(l.priceRial) * BigInt(l.quantity), 0n);
  const filled = FIELDS.every((f) => form[f].trim().length > 0);

  function setQty(variantId: string, quantity: number) {
    set(
      lines
        .map((l) => (l.variantId === variantId ? { ...l, quantity } : l))
        .filter((l) => l.quantity > 0),
    );
  }

  async function place(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await authedCall(
        orderEndpoints.create,
        {
          ...form,
          note: note.trim() || null,
          payment,
          // M3.3: the size-advice test group (kept by the server only while the shop runs it).
          adviceArm: adviceArmOf(deviceId(), slug),
          items: lines.map((l) => ({
            productId: l.productId,
            variantId: l.variantId,
            quantity: l.quantity,
          })),
        },
        { params: { slug }, headers: { 'Idempotency-Key': key } },
      );
      set([]);
      if (r.payUrl) {
        window.location.assign(r.payUrl);
        return;
      }
      toast.show(t('orders.placed'), 'success');
      router.push(`/account/orders/${r.order.id}`);
    } catch (err) {
      setKey(crypto.randomUUID());
      if (err instanceof ApiError && err.code === 'ORDER_ITEM_UNAVAILABLE') {
        const gone = new Set(
          ((err.details as { variantIds?: string[] } | undefined)?.variantIds ?? []).map(String),
        );
        set(lines.filter((l) => !gone.has(l.variantId)));
        toast.show(t('orders.unavailableLines'), 'error');
      } else {
        toast.show(messageOf(err), 'error');
      }
    } finally {
      setBusy(false);
    }
  }

  if (!ready) return null;
  if (lines.length === 0) {
    return (
      <div className="flex flex-col gap-3" data-testid="cart-empty">
        <p className="text-sm text-gray-700">{t('orders.cartEmpty')}</p>
        <Link href={`/s/${slug}`} className="text-sm underline">
          {t('storefront.backToShop')}
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <ul className="flex flex-col gap-3" data-testid="cart-lines">
        {lines.map((l) => (
          <li
            key={l.variantId}
            className="flex gap-3 rounded-xl border border-gray-200 p-3"
            data-testid="cart-line"
          >
            <div className="h-24 w-18 shrink-0 overflow-hidden rounded-lg bg-gray-100">
              {l.image ? (
                // eslint-disable-next-line @next/next/no-img-element -- WebP from public-media
                <img src={l.image} alt="" className="size-full object-cover" />
              ) : null}
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
              <Link href={`/s/${slug}/p/${l.productId}`} className="truncate font-medium underline">
                {l.title}
              </Link>
              <span className="text-gray-600">
                {l.colorName} · {toFaDigits(l.size)}
              </span>
              <span>{formatToman(BigInt(l.priceRial))}</span>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-2">
                  {t('orders.quantity')}
                  <select
                    value={l.quantity}
                    onChange={(e) => {
                      setQty(l.variantId, Number(e.target.value));
                    }}
                    className="min-h-11 rounded-lg border border-gray-300 px-2"
                    data-testid="cart-qty"
                  >
                    {Array.from({ length: CART_MAX_QUANTITY }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        {toFaDigits(n)}
                      </option>
                    ))}
                  </select>
                </label>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setQty(l.variantId, 0);
                  }}
                >
                  {t('orders.remove')}
                </Button>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-1">
        <p className="font-bold" data-testid="cart-total">
          {t('orders.itemsTotal', { price: formatToman(total) })}
        </p>
        <p className="text-xs text-gray-600">{t('orders.shippingNote')}</p>
      </div>

      {signedIn === false ? (
        <div className="flex flex-col gap-2 rounded-xl bg-gray-50 p-4">
          <p className="text-sm">{t('orders.loginToCheckout')}</p>
          <Link
            href={`/login?next=${encodeURIComponent(`/s/${slug}/cart`)}`}
            className="inline-flex h-12 items-center justify-center rounded-lg bg-gray-900 px-4 text-sm font-medium text-white"
            data-testid="cart-login"
          >
            {t('orders.login')}
          </Link>
        </div>
      ) : signedIn ? (
        <form onSubmit={(e) => void place(e)} className="flex flex-col gap-4" noValidate>
          <h2 className="font-bold">{t('orders.addressTitle')}</h2>
          {FIELDS.map((f) =>
            f === 'address' ? (
              <label key={f} className="flex flex-col gap-1 text-sm font-medium text-gray-800">
                {t('orders.address')}
                <textarea
                  value={form.address}
                  maxLength={300}
                  rows={3}
                  onChange={(e) => {
                    setForm({ ...form, address: e.target.value });
                  }}
                  className="rounded-lg border border-gray-300 p-3 text-base font-normal"
                  data-testid="checkout-address"
                />
              </label>
            ) : (
              <Input
                key={f}
                label={t(`orders.${f}`)}
                value={form[f]}
                inputMode={f === 'phone' || f === 'postalCode' ? 'numeric' : undefined}
                autoComplete={
                  f === 'recipientName'
                    ? 'name'
                    : f === 'phone'
                      ? 'tel'
                      : f === 'postalCode'
                        ? 'postal-code'
                        : undefined
                }
                onChange={(e) => {
                  setForm({ ...form, [f]: e.target.value });
                }}
                data-testid={`checkout-${f}`}
              />
            ),
          )}
          <Input
            label={t('orders.note')}
            value={note}
            maxLength={200}
            onChange={(e) => {
              setNote(e.target.value);
            }}
          />
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">{t('orders.paymentTitle')}</legend>
            {methods.map((m) => (
              <label
                key={m}
                className={cn(
                  'flex min-h-11 items-start gap-3 rounded-lg border p-3 text-sm',
                  payment === m ? 'border-gray-900' : 'border-gray-300',
                )}
              >
                <input
                  type="radio"
                  name="payment"
                  className="mt-1"
                  checked={payment === m}
                  onChange={() => {
                    setPayment(m);
                  }}
                  data-testid={`checkout-payment-${m}`}
                />
                <span className="flex flex-col">
                  <span className="font-medium">{t(`orders.payment.${m}`)}</span>
                  <span className="text-xs text-gray-600">{t(`orders.paymentHint.${m}`)}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <p className="text-xs text-gray-600">{t('orders.privacy')}</p>
          <Button
            type="submit"
            className="h-12"
            loading={busy}
            disabled={!filled}
            data-testid="checkout-place"
          >
            {t('orders.place')}
          </Button>
        </form>
      ) : null}
    </div>
  );
}
