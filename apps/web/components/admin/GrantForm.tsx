'use client';
import {
  adminCreditEndpoints,
  adminDirectoryEndpoints,
  grantReasonSchema,
} from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Input, JalaliDatePicker, Modal, Select, todayIso } from '@stylist/ui';
import { type SubmitEvent, useEffect, useState } from 'react';
import { messageOf } from '../../lib/api';
import {
  faN,
  newIdempotencyKey,
  parseAmount,
  tehranDay,
  toLatinDigits,
  useAdmin,
} from '../../lib/admin';

export interface GrantRecipient {
  owner: { shopId: string } | { userId: string };
  label: string;
  /** Current wallet, or null when the recipient has none yet (it is created by the grant). */
  balance: number;
  reserved: number;
}

type Reason = (typeof grantReasonSchema.options)[number];

/**
 * Manual grant or deduct (docs/07 §5.1 item 4). The confirmation shows the recipient and the
 * balance before → after; above `confirmTypingAbove` the amount must be typed again. A deduct
 * never goes past what can be spent.
 */
export function GrantForm({
  recipient,
  onDone,
}: {
  recipient: GrantRecipient;
  onDone?: () => void;
}) {
  const { call } = useAdmin();
  const [direction, setDirection] = useState<'GRANT' | 'DEDUCT'>('GRANT');
  const [amountText, setAmountText] = useState('');
  const [reasonCode, setReasonCode] = useState<Reason>('PROMO');
  const [reasonText, setReasonText] = useState('');
  const [expires, setExpires] = useState('');
  const [note, setNote] = useState('');
  const [notify, setNotify] = useState(true);
  const [notifySms, setNotifySms] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [retype, setRetype] = useState('');
  const [typingAbove, setTypingAbove] = useState(1000);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(newIdempotencyKey);

  useEffect(() => {
    call(adminCreditEndpoints.pricing)
      .then((p) => {
        setTypingAbove(p.confirmTypingAbove);
      })
      .catch(() => undefined);
  }, [call]);

  const amount = parseAmount(amountText);
  const available = recipient.balance - recipient.reserved;
  const after =
    amount === null
      ? recipient.balance
      : recipient.balance + (direction === 'GRANT' ? amount : -amount);
  const needsRetype = amount !== null && amount > typingAbove;
  const retyped = parseAmount(retype);

  function review(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setDone(null);
    if (amount === null) {
      setError(t('errors.VALIDATION_FAILED'));
      return;
    }
    if (direction === 'DEDUCT' && amount > available) {
      setError(t('admin.credits.deductTooMuch', { max: faN(Math.max(available, 0)) }));
      return;
    }
    if (reasonText.trim().length < 3) {
      setError(t('errors.VALIDATION_FAILED'));
      return;
    }
    setRetype('');
    setConfirming(true);
  }

  async function confirm() {
    if (amount === null) return;
    if (needsRetype && retyped !== amount) {
      setError(t('admin.credits.retypeMismatch'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await call(
        adminCreditEndpoints.grant,
        {
          ...recipient.owner,
          direction,
          amount,
          reasonCode,
          reasonText: reasonText.trim(),
          ...(note.trim() ? { recipientNote: note.trim() } : {}),
          ...(direction === 'GRANT' && expires ? { expiresAt: tehranDay(expires, true) } : {}),
          notify,
          notifySms: notify && notifySms,
        },
        { headers: { 'idempotency-key': key } },
      );
      setConfirming(false);
      setDone(t('admin.credits.done'));
      setAmountText('');
      setReasonText('');
      setNote('');
      setKey(newIdempotencyKey());
      onDone?.();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={review} className="flex flex-col gap-3" data-testid="grant-form">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label={t('admin.credits.direction')}
          value={direction}
          onChange={(e) => {
            setDirection(e.target.value === 'DEDUCT' ? 'DEDUCT' : 'GRANT');
          }}
          options={[
            { value: 'GRANT', label: t('admin.credits.directionGRANT') },
            { value: 'DEDUCT', label: t('admin.credits.directionDEDUCT') },
          ]}
          data-testid="grant-direction"
        />
        <Input
          label={t('admin.credits.amount')}
          value={amountText}
          onChange={(e) => {
            setAmountText(e.target.value);
          }}
          inputMode="numeric"
          dir="ltr"
          data-testid="grant-amount"
        />
        <Select
          label={t('admin.credits.reasonCode')}
          value={reasonCode}
          onChange={(e) => {
            setReasonCode(grantReasonSchema.parse(e.target.value));
          }}
          options={grantReasonSchema.options.map((r) => ({
            value: r,
            label: t(`grantReasons.${r}` as MessageKey),
          }))}
        />
        {direction === 'GRANT' ? (
          <JalaliDatePicker
            label={t('admin.credits.expiresAt')}
            value={expires}
            min={todayIso()}
            onChange={(v) => {
              setExpires(v);
            }}
          />
        ) : null}
      </div>
      <Input
        label={t('admin.credits.reasonText')}
        value={reasonText}
        onChange={(e) => {
          setReasonText(e.target.value);
        }}
        data-testid="grant-reason"
      />
      <Input
        label={t('admin.credits.recipientNote')}
        value={note}
        onChange={(e) => {
          setNote(e.target.value);
        }}
      />
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={notify}
            onChange={(e) => {
              setNotify(e.target.checked);
            }}
          />
          {t('admin.credits.notify')}
        </label>
        {notify ? (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={notifySms}
              onChange={(e) => {
                setNotifySms(e.target.checked);
              }}
            />
            {t('admin.credits.notifySms')}
          </label>
        ) : null}
      </div>
      {error && !confirming ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
      {done ? (
        <p role="status" className="text-sm text-green-700" data-testid="grant-done">
          {done}
        </p>
      ) : null}
      <Button type="submit" data-testid="grant-review">
        {t('admin.credits.review')}
      </Button>

      <Modal
        open={confirming}
        title={t('admin.credits.confirmTitle', {
          direction: t(`admin.credits.direction${direction}`),
        })}
        closeLabel={t('common.close')}
        onClose={() => {
          setConfirming(false);
        }}
      >
        <div className="flex flex-col gap-3" data-testid="grant-confirm">
          <p>{t('admin.credits.confirmRecipient', { name: recipient.label })}</p>
          <p className="text-lg font-bold" data-testid="grant-confirm-balance">
            {t('admin.credits.confirmBalance', {
              before: faN(recipient.balance),
              after: faN(after),
            })}
          </p>
          {needsRetype ? (
            <Input
              label={t('admin.credits.retype')}
              value={retype}
              onChange={(e) => {
                setRetype(e.target.value);
              }}
              inputMode="numeric"
              dir="ltr"
              data-testid="grant-retype"
            />
          ) : null}
          {error ? (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          ) : null}
          <Button
            onClick={() => void confirm()}
            loading={busy}
            disabled={needsRetype && retyped !== amount}
            data-testid="grant-confirm-button"
          >
            {t('admin.credits.confirm')}
          </Button>
        </div>
      </Modal>
    </form>
  );
}

/** Live search of a shop or a user to grant to (recipients may have no wallet yet). */
export function RecipientPicker({ onPick }: { onPick: (r: GrantRecipient) => void }) {
  const { call } = useAdmin();
  const [kind, setKind] = useState<'SHOP' | 'USER'>('SHOP');
  const [q, setQ] = useState('');
  const [results, setResults] = useState<{ id: string; label: string; sub: string }[]>([]);

  useEffect(() => {
    const text = q.trim();
    const timer = setTimeout(() => {
      if (text.length < 2) {
        setResults([]);
        return;
      }
      const query = { q: toLatinDigits(text) };
      const run =
        kind === 'SHOP'
          ? call(adminDirectoryEndpoints.shops, undefined, { query }).then((p) =>
              p.items.map((s) => ({ id: s.id, label: s.name, sub: s.slug })),
            )
          : call(adminDirectoryEndpoints.users, undefined, { query }).then((p) =>
              p.items.map((u) => ({ id: u.id, label: u.name ?? u.phone, sub: u.phone })),
            );
      run.then(setResults).catch(() => {
        setResults([]);
      });
    }, 250);
    return () => {
      clearTimeout(timer);
    };
  }, [q, kind, call]);

  async function pick(id: string, label: string) {
    const detail =
      kind === 'SHOP'
        ? await call(adminDirectoryEndpoints.shop, undefined, { params: { shopId: id } })
        : await call(adminDirectoryEndpoints.user, undefined, { params: { userId: id } });
    onPick({
      owner: kind === 'SHOP' ? { shopId: id } : { userId: id },
      label,
      balance: detail.wallet?.balance ?? 0,
      reserved: detail.wallet?.reserved ?? 0,
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <Select
          label={t('admin.credits.ownerType')}
          value={kind}
          onChange={(e) => {
            setKind(e.target.value === 'USER' ? 'USER' : 'SHOP');
          }}
          options={[
            { value: 'SHOP', label: t('admin.credits.shop') },
            { value: 'USER', label: t('admin.credits.user') },
          ]}
        />
        <Input
          label={t('admin.credits.pickRecipient')}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
          }}
          data-testid="recipient-search"
        />
      </div>
      <ul className="flex flex-col divide-y divide-gray-100" data-testid="recipient-results">
        {results.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              className="flex w-full justify-between gap-2 py-2 text-start hover:bg-gray-50"
              onClick={() => void pick(r.id, r.label)}
            >
              <span dir="auto">{r.label}</span>
              <span className="text-xs text-gray-500" dir="ltr">
                {r.sub}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
