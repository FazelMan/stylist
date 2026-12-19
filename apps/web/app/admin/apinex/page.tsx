'use client';
import { apinexEndpoints, type ApinexChange } from '@stylist/contracts';
import { Button, Skeleton } from '@stylist/ui';
import { useCallback, useState } from 'react';
import { useAdmin, useAdminData } from '../../../lib/admin';
import { messageOf } from '../../../lib/api';

const labels = {
  ready: 'آماده',
  low: 'کم‌اعتبار',
  invalid: 'کلید نامعتبر',
  offline: 'ارتباط ناموفق',
};
const messages = {
  ok: 'تغییر ذخیره شد.',
  duplicate: 'این کلید قبلاً ثبت شده است.',
  offline: 'بررسی موجودی ممکن نشد. دوباره تلاش کنید.',
  invalid: 'کلید تأیید نشد.',
  limit: 'ظرفیت ۳۲ کلید تکمیل است.',
  missing: 'حساب در دسترس نیست.',
};
function usd(n: number | null) {
  return (
    <bdi dir="ltr" className="tabular-nums">
      {n === null
        ? '—'
        : n.toLocaleString('en-US', {
            style: 'currency',
            currency: 'USD',
            maximumFractionDigits: 6,
          })}
    </bdi>
  );
}
export default function Page() {
  const { canChange } = useAdmin();
  return canChange ? <Dashboard /> : <p>این بخش فقط برای مدیر ارشد در دسترس است.</p>;
}
function Dashboard() {
  const { call } = useAdmin();
  const fetcher = useCallback(() => call(apinexEndpoints.dashboard), [call]);
  const { data, error, reload } = useAdminData(fetcher);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  async function update(op?: ApinexChange) {
    setBusy(true);
    setNotice('');
    try {
      if (op) {
        const { result } = await call(apinexEndpoints.change, op);
        setNotice(messages[result]);
        if (result !== 'ok') return;
      }
      await reload();
    } catch (e) {
      setNotice(messageOf(e));
    } finally {
      setBusy(false);
    }
  }
  const selected = data?.accounts.find((a) => a.id === data.selected);
  return (
    <section className="space-y-5" aria-busy={busy}>
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold">حساب‌های APINEX</h1>
        <Button variant="secondary" disabled={busy} onClick={() => void update()}>
          {busy ? 'در حال بررسی…' : 'به‌روزرسانی'}
        </Button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <Skeleton className="h-48 w-full" />}
      {data && (
        <>
          <div className="rounded-3xl bg-[#352535] p-5 text-white sm:p-8">
            <div className="flex justify-between gap-3 text-xs">
              <span>اعتبار قابل استفاده برای پرداخت</span>
              <time>{new Date(data.updated).toLocaleTimeString('fa-IR')}</time>
            </div>
            <div className="my-4 text-4xl font-semibold">
              {usd(selected ? Math.max(0, (selected.available ?? 0) - data.floor) : null)}
            </div>
            <p className="text-sm">
              {selected ? (
                <>
                  انتخاب فعلی · <bdi dir="ltr">•••• {selected.suffix}</bdi>
                </>
              ) : (
                'فعلاً حساب آماده برای درخواست پولی ندارید.'
              )}
            </p>
            <p className="mt-4 border-t border-white/20 pt-4 text-xs leading-6 text-white/85">
              برای هر درخواست پولی، حساب فعال با بیشترین اعتبار کافی انتخاب می‌شود. مبلغ رزروشده و{' '}
              {usd(data.floor)} ذخیرهٔ هر حساب کنار گذاشته می‌شود.
            </p>
          </div>
          {data.accounts.some((a) => !a.paused && a.status !== 'ready') && (
            <aside
              role="status"
              className="space-y-1 rounded-2xl bg-amber-50 p-4 text-sm leading-7 text-amber-950"
            >
              {data.accounts
                .filter((a) => !a.paused && a.status !== 'ready')
                .map((a) => (
                  <p key={a.id}>
                    <bdi dir="ltr">•••• {a.suffix}</bdi> ·{' '}
                    {a.status === 'low'
                      ? 'اعتبار برای پرداخت کافی نیست. حساب را شارژ کنید.'
                      : a.status === 'invalid'
                        ? 'کلید را بررسی کنید.'
                        : 'موجودی دریافت نشد. دوباره به‌روزرسانی کنید.'}
                  </p>
                ))}
            </aside>
          )}
          <form
            autoComplete="off"
            className="space-y-3 rounded-2xl border p-4"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const value = new FormData(form).get('token');
              const key = typeof value === 'string' ? value.trim() : '';
              form.reset();
              if (!/^[!-~]{16,512}$/.test(key)) {
                setNotice(messages.invalid);
                return;
              }
              void update({ action: 'add', key });
            }}
          >
            <label htmlFor="credential" className="font-bold">
              اتصال حساب جدید
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                required
                id="credential"
                name="token"
                dir="ltr"
                type="password"
                autoComplete="new-password"
                placeholder="APINEX API key"
                className="min-h-12 min-w-0 flex-1 rounded-xl border px-3"
                disabled={busy}
              />
              <Button type="submit" disabled={busy}>
                بررسی و افزودن
              </Button>
            </div>
            <p className="text-xs leading-6 text-gray-600">
              از هر حساب فقط یک کلید وارد کنید. کلید پس از بررسی موجودی، رمزگذاری و ذخیره می‌شود.
            </p>
          </form>
          <p role="status" className="text-sm font-semibold">
            {notice}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            {data.accounts.map((a) => (
              <article key={a.id} className="rounded-2xl border bg-white p-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-bold">
                    {a.primary ? 'حساب اصلی' : 'حساب'} <bdi dir="ltr">•••• {a.suffix}</bdi>
                  </h2>
                  <span className="rounded-full bg-stone-100 px-3 py-1 text-xs">
                    {a.paused ? 'متوقف' : a.id === data.selected ? 'منتخب' : labels[a.status]}
                  </span>
                </div>
                <dl className="my-4 space-y-2 text-sm">
                  {(
                    [
                      ['موجودی', a.balance],
                      ['رزروشده', a.reserved],
                      ['مصرف این کلید', a.spent],
                    ] as const
                  ).map(([label, n]) => (
                    <div key={label} className="flex justify-between">
                      <dt>{label}</dt>
                      <dd>{usd(n)}</dd>
                    </div>
                  ))}
                </dl>
                <div className="flex justify-between border-t pt-3">
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void update({ action: a.paused ? 'resume' : 'pause', id: a.id })}
                  >
                    {a.paused ? 'فعال‌سازی' : 'توقف استفاده'}
                  </Button>
                  {!a.primary && (
                    <Button
                      variant="ghost"
                      className="text-red-700"
                      disabled={busy}
                      onClick={() => {
                        if (
                          window.confirm(
                            'کلید از این سامانه حذف شود؟ این کار کلید را در APINEX باطل نمی‌کند.',
                          )
                        )
                          void update({ action: 'remove', id: a.id });
                      }}
                    >
                      حذف
                    </Button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
