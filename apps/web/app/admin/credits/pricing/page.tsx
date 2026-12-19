'use client';
import { type Pricing, adminCreditEndpoints } from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Input, Select } from '@stylist/ui';
import { Fragment, type SubmitEvent, useCallback, useState } from 'react';
import { CreditsNav, Section } from '../../../../components/admin/CreditsNav';
import { messageOf } from '../../../../lib/api';
import { toLatinDigits, useAdmin, useAdminData } from '../../../../lib/admin';

type Payer = Pricing['tryonPayer'];
const PAYERS: Payer[] = ['SHOP', 'USER', 'SHOP_THEN_USER'];
const payerOptions = PAYERS.map((p) => ({ value: p, label: t(`admin.credits.payer${p}`) }));
const asPayer = (v: string): Payer => PAYERS.find((p) => p === v) ?? 'SHOP';

/** Integer from any digits, or NaN. */
const int = (s: string) => {
  const clean = toLatinDigits(s.trim()).replace(/[,٬]/g, '');
  return /^\d+$/.test(clean) ? Number(clean) : Number.NaN;
};

/** Prices and policies (docs/07 §5.1 item 9). Package prices are typed in toman, stored in rial. */
export default function PricingPage() {
  const { call } = useAdmin();
  const fetcher = useCallback(() => call(adminCreditEndpoints.pricing), [call]);
  const { data, error } = useAdminData(fetcher);
  return (
    <div className="flex flex-col gap-4">
      <CreditsNav />
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
      {data ? <PricingForm initial={data} /> : null}
    </div>
  );
}

const fa = (n: number) => n.toLocaleString('fa-IR', { maximumFractionDigits: 0 });
const estimates = {
  rate: '300000',
  images: '1200',
  imagePrice: '30',
  textPrice: '70',
  reserve: '10',
};
// Budget for chargeable images across retries, including fidelity regenerations.
const studioImages: Record<string, number> = {
  STUDIO_DRESS: 12,
  STUDIO_MODEL_CREATE: 2,
  STUDIO_PRODUCT_SHOT: 2,
  STUDIO_GARMENT_EXTRACT: 2,
  STUDIO_RESTYLE: 2,
  STUDIO_RACK: 2,
  PHOTOSHOOT_SHOT: 21,
  IDENTITY_PACK_CREATE: 12,
};
const plans = [
  [20, 169000],
  [60, 469000],
  [160, 1199000],
] as const;

function PricingForm({ initial }: { initial: Pricing }) {
  const { call, canChange } = useAdmin();
  const [costs, setCosts] = useState(
    Object.fromEntries(Object.entries(initial.costs).map(([k, v]) => [k, String(v)])),
  );
  const [fields, setFields] = useState({
    cacheHitCost: String(initial.cacheHitCost),
    tryonShopDailyQuota: String(initial.tryonShopDailyQuota),
    lowBalanceAt: String(initial.lowBalanceAt),
    confirmTypingAbove: String(initial.confirmTypingAbove),
  });
  const [unitNameFa, setUnitNameFa] = useState(initial.unitNameFa);
  const [tryonPayer, setTryonPayer] = useState<Payer>(initial.tryonPayer);
  const [byShop, setByShop] = useState(Object.entries(initial.tryonPayerByShop));
  const [newShop, setNewShop] = useState('');
  const [packages, setPackages] = useState(
    initial.packages.map((p) => ({
      ...p,
      credits: String(p.credits),
      toman: (BigInt(p.priceRial) / 10n).toString(),
    })),
  );
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const [scenario, setScenario] = useState(estimates);
  const { rate, images, imagePrice, textPrice, reserve } = scenario;
  const image = (int(rate) * int(images) * int(imagePrice)) / 100000;
  const text = (int(rate) * int(textPrice)) / 100000;
  const retained = 1 - int(reserve) / 100;
  const valid =
    Object.values(scenario).every((x) => Number.isSafeInteger(int(x))) &&
    image > 0 &&
    text > 0 &&
    int(reserve) < 65;
  const layerCredits = int(costs.CONSUMER_TRYON ?? '0');
  const analysisCredits = int(costs.STYLIST_PARSE ?? '0');
  const floor = Math.ceil(
    Math.max(
      layerCredits ? image / layerCredits : 0,
      analysisCredits ? text / analysisCredits : 0,
    ) /
      (retained - 0.35),
  );
  function margin(unit: number, credits: number, cost: number) {
    return credits ? fa(100 * (retained - cost / (credits * unit))) + '٪' : t('admin.credits.zero');
  }

  async function save(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    const numbers = [
      ...Object.values(costs),
      ...Object.values(fields),
      ...packages.flatMap((p) => [p.credits, p.toman]),
    ].map(int);
    if (numbers.some((n) => Number.isNaN(n))) {
      setError(t('errors.VALIDATION_FAILED'));
      return;
    }
    const body: Pricing = {
      costs: Object.fromEntries(Object.entries(costs).map(([k, v]) => [k, int(v)])),
      cacheHitCost: int(fields.cacheHitCost),
      tryonPayer,
      tryonPayerByShop: Object.fromEntries(byShop),
      tryonShopDailyQuota: int(fields.tryonShopDailyQuota),
      lowBalanceAt: int(fields.lowBalanceAt),
      confirmTypingAbove: int(fields.confirmTypingAbove),
      unitNameFa: unitNameFa.trim(),
      packages: packages.map((p) => ({
        id: p.id,
        credits: int(p.credits),
        priceRial: (BigInt(int(p.toman)) * 10n).toString(),
        ...(p.placeholder ? { placeholder: true } : {}),
      })),
    };
    setBusy(true);
    try {
      await call(adminCreditEndpoints.setPricing, body);
      setSaved(true);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  const num = (label: string, value: string, onChange: (v: string) => void, testId?: string) => (
    <Input
      label={label}
      value={value}
      onChange={(e) => {
        onChange(e.target.value);
      }}
      inputMode="numeric"
      dir="ltr"
      disabled={!canChange}
      data-testid={testId}
    />
  );

  return (
    <form onSubmit={(e) => void save(e)} className="flex flex-col gap-4" data-testid="pricing-form">
      <Section title={t('admin.credits.costs')}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {Object.entries(costs).map(([type, v]) => (
            <Fragment key={type}>
              {num(t(`credits.jobTypes.${type}` as MessageKey), v, (x) => {
                setCosts((c) => ({ ...c, [type]: x }));
              })}
            </Fragment>
          ))}
          {num(t('admin.credits.cacheHitCost'), fields.cacheHitCost, (x) => {
            setFields((f) => ({ ...f, cacheHitCost: x }));
          })}
        </div>
      </Section>
      <Section title={t('admin.credits.tryonPayer')}>
        <Select
          label={t('admin.credits.tryonPayer')}
          value={tryonPayer}
          disabled={!canChange}
          onChange={(e) => {
            setTryonPayer(asPayer(e.target.value));
          }}
          options={payerOptions}
        />
        {num(t('admin.credits.tryonShopDailyQuota'), fields.tryonShopDailyQuota, (x) => {
          setFields((f) => ({ ...f, tryonShopDailyQuota: x }));
        })}
        <h3 className="text-sm font-medium">{t('admin.credits.tryonPayerByShop')}</h3>
        <ul className="flex flex-col gap-2">
          {byShop.map(([shopId, payer], i) => (
            <li key={shopId} className="flex items-end gap-2">
              <span className="flex-1 truncate font-mono text-xs" dir="ltr">
                {shopId}
              </span>
              <Select
                label={t('admin.credits.tryonPayer')}
                value={payer}
                disabled={!canChange}
                onChange={(e) => {
                  const next = asPayer(e.target.value);
                  setByShop((rows) => rows.map((r, j) => (j === i ? [shopId, next] : r)));
                }}
                options={payerOptions}
              />
              {canChange ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setByShop((rows) => rows.filter((_, j) => j !== i));
                  }}
                >
                  {t('admin.credits.remove')}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        {canChange ? (
          <div className="flex items-end gap-2">
            <Input
              label={t('admin.credits.shopId')}
              value={newShop}
              onChange={(e) => {
                setNewShop(e.target.value);
              }}
              dir="ltr"
            />
            <Button
              variant="secondary"
              onClick={() => {
                const id = newShop.trim();
                if (id && !byShop.some(([s]) => s === id))
                  setByShop((rows) => [...rows, [id, 'USER']]);
                setNewShop('');
              }}
            >
              {t('admin.credits.add')}
            </Button>
          </div>
        ) : null}
      </Section>
      <Section title={t('admin.credits.pricing')}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {num(t('admin.credits.lowBalanceAt'), fields.lowBalanceAt, (x) => {
            setFields((f) => ({ ...f, lowBalanceAt: x }));
          })}
          {num(
            t('admin.credits.confirmTypingAbove'),
            fields.confirmTypingAbove,
            (x) => {
              setFields((f) => ({ ...f, confirmTypingAbove: x }));
            },
            'pricing-confirm-typing',
          )}
          <Input
            label={t('admin.credits.unitNameFa')}
            value={unitNameFa}
            disabled={!canChange}
            onChange={(e) => {
              setUnitNameFa(e.target.value);
            }}
          />
        </div>
      </Section>
      <Section title={t('admin.credits.estimate')}>
        <p className="text-sm leading-7">{t('admin.credits.scenario')}</p>
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['Nano Banana 3', '30'],
              ['GPT Flare', '50'],
            ] as const
          ).map(([name, value]) => (
            <button
              type="button"
              className="rounded-full border px-4 py-3 text-sm aria-pressed:bg-[#542536] aria-pressed:text-white"
              aria-pressed={imagePrice === value}
              key={name}
              onClick={() => {
                setScenario((old) => ({ ...old, imagePrice: value }));
              }}
            >
              {name} · {fa(Number(value) / 10)} سنت
            </button>
          ))}
        </div>
        <p className="text-xs leading-6">
          برآورد APINEX برای هر تصویر است. انتخاب مدل فقط محاسبات این صفحه را تغییر می‌دهد. برای
          محاسبهٔ هزینهٔ واقعی، تعداد تصاویر صورتحساب را بر تعداد لایه‌های تحویل‌شده تقسیم و در صد ضرب
          کنید.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {(Object.keys(scenario) as Array<keyof typeof estimates>).map((k) => (
            <Input
              key={k}
              label={t(`admin.credits.${k}`)}
              dir="ltr"
              inputMode="numeric"
              value={scenario[k]}
              onChange={(e) => {
                setScenario({ ...scenario, [k]: e.target.value });
              }}
            />
          ))}
        </div>
        <p className="text-xs leading-6">{t('admin.credits.basis')}</p>
        {valid ? (
          <div className="rounded-xl bg-stone-100 p-3 text-sm leading-7">
            <p>{t('admin.credits.cost', { image: fa(image), text: fa(text) })}</p>
            {floor > 0 && <strong>{t('admin.credits.floor', { n: fa(floor) })}</strong>}
          </div>
        ) : (
          <p role="alert">{t('admin.credits.invalid')}</p>
        )}
        {canChange && (
          <>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setPackages(
                  plans.map(([n, price]) => ({
                    id: `buyer-${String(n)}`,
                    credits: String(n),
                    priceRial: String(price * 10),
                    toman: String(price),
                    placeholder: true,
                  })),
                );
                setSaved(false);
              }}
            >
              {t('admin.credits.preset')}
            </Button>
            <p className="text-xs leading-6">{t('admin.credits.draft')}</p>
          </>
        )}
      </Section>
      <Section title={t('admin.credits.packages')}>
        <ul className="flex flex-col gap-2">
          {packages.map((p, i) => {
            const unit = int(p.toman) / int(p.credits);
            return (
              <li key={p.id} className="grid grid-cols-2 gap-2">
                {num(`${t('admin.credits.packageCredits')} (${p.id})`, p.credits, (x) => {
                  setPackages((rows) => rows.map((r, j) => (j === i ? { ...r, credits: x } : r)));
                })}
                {num(t('admin.credits.packagePrice'), p.toman, (x) => {
                  setPackages((rows) => rows.map((r, j) => (j === i ? { ...r, toman: x } : r)));
                })}
                {valid && Number.isFinite(unit) && unit > 0 && (
                  <div
                    className={`col-span-full text-sm leading-7 ${unit < floor ? 'text-red-800' : 'text-stone-700'}`}
                  >
                    <strong>{t('admin.credits.unit', { n: fa(unit) })}</strong>
                    {layerCredits > 0 && (
                      <p>
                        {t('admin.credits.layerPrice', {
                          n: fa(unit * layerCredits),
                          count: fa(Math.floor(int(p.credits) / layerCredits)),
                        })}
                      </p>
                    )}
                    <div className="space-y-2 border-y py-3">
                      <p className="font-bold">سود برآوردی پس از کسر ذخیره و هزینهٔ مدل</p>
                      {(
                        [
                          ['پیشنهاد استایل', analysisCredits, text],
                          ['پروی یک لباس', layerCredits, image],
                          ['پروی دوتکه', layerCredits * 2, image * 2],
                        ] as const
                      ).map(([title, count, cost]) => {
                        const profit = unit * count * retained - cost;
                        return (
                          <div key={title} className="flex justify-between gap-2">
                            <span>{title}</span>
                            <bdi className={profit < 0 ? 'text-red-800' : 'text-emerald-800'}>
                              {fa(profit)} تومان
                            </bdi>
                          </div>
                        );
                      })}
                    </div>
                    <details className="my-1 border-y border-stone-200 py-2">
                      <summary className="cursor-pointer font-medium">
                        {t('admin.credits.studioEstimate')}
                      </summary>
                      <ul>
                        {Object.entries(studioImages).map(([job, count]) => {
                          const expense = (count * int(rate) * int(imagePrice)) / 1000;
                          const charge = int(costs[job] ?? '0');
                          return (
                            <li key={job} className="flex items-center justify-between gap-2 py-1">
                              <span>{t(`credits.jobTypes.${job}` as MessageKey)}</span>
                              <bdi
                                className={
                                  expense > unit * charge * (retained - 0.35) ? 'text-red-800' : ''
                                }
                              >
                                {margin(unit, charge, expense)}
                              </bdi>
                            </li>
                          );
                        })}
                      </ul>
                      <p className="text-xs leading-6">{t('admin.credits.studioBudget')}</p>
                    </details>
                    <p>
                      {t('admin.credits.profit', {
                        image: margin(unit, layerCredits, image),
                        text: margin(unit, analysisCredits, text),
                      })}
                    </p>
                  </div>
                )}
                <label className="col-span-full flex min-h-11 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={!p.placeholder}
                    disabled={!canChange}
                    onChange={(e) => {
                      const placeholder = !e.target.checked;
                      setPackages((rows) =>
                        rows.map((r, j) => (j === i ? { ...r, placeholder } : r)),
                      );
                    }}
                  />
                  {t('fitting.confirmed')}
                </label>
              </li>
            );
          })}
        </ul>
      </Section>
      <p className="text-xs text-gray-500">{t('admin.credits.pricingNote')}</p>
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
      {saved ? (
        <p role="status" className="text-sm text-green-700">
          {t('admin.credits.saved')}
        </p>
      ) : null}
      {canChange ? (
        <Button type="submit" loading={busy} data-testid="pricing-save">
          {t('admin.credits.save')}
        </Button>
      ) : null}
    </form>
  );
}
