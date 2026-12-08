'use client';
import {
  buyerEndpoints,
  type BodyKey,
  type PublicProduct,
  SIZE_PROFILE_GENDERS,
  SIZE_PROFILE_STORAGE_KEY,
  type SizeAdvice,
  type SizeCheck,
  type SizeConfidence,
  type SizeProfile,
  adviseSize,
  sizeProfileSchema,
  sizingGroup,
  toAsciiDigits,
} from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Modal, cn, toFaDigits } from '@stylist/ui';
import { useState } from 'react';
import { track } from '../../lib/analytics';
import { authedCall } from '../../lib/api';
import { useSignedIn } from '../../lib/buyer';

/**
 * ADR 0022: the profile lives in this browser. Only a signed-in buyer who ticks «ذخیره در حسابم»
 * sends it to their account (owner decision, ADR 0025); otherwise nothing here reaches a server.
 */
export function loadProfile(): SizeProfile {
  try {
    const raw = window.localStorage.getItem(SIZE_PROFILE_STORAGE_KEY);
    const parsed = sizeProfileSchema.safeParse(raw ? JSON.parse(raw) : {});
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

function saveProfile(p: SizeProfile | null): void {
  try {
    if (p) window.localStorage.setItem(SIZE_PROFILE_STORAGE_KEY, JSON.stringify(p));
    else window.localStorage.removeItem(SIZE_PROFILE_STORAGE_KEY);
  } catch {
    // private mode: the advice still works for this page
  }
}

type Fields = Record<string, string>;
const BODY_FIELDS = ['heightCm', 'weightKg', 'chestCm', 'waistCm', 'hipCm'] as const;
const BODY_LABEL: Record<(typeof BODY_FIELDS)[number], MessageKey> = {
  heightCm: 'sizing.height',
  weightKg: 'sizing.weight',
  chestCm: 'sizing.chest',
  waistCm: 'sizing.waist',
  hipCm: 'sizing.hip',
};

const num = (s: string | undefined): number | undefined => {
  const v = toAsciiDigits(s ?? '').trim();
  return v === '' ? undefined : Number(v);
};
const show = (n: number | undefined): string => (n === undefined ? '' : toFaDigits(String(n)));

function keyLabel(key: string): string {
  if (key === 'chest' || key === 'waist' || key === 'hip') return t(`sizing.bodyKeys.${key}`);
  return t(`measurements.keys.${key}.label` as MessageKey);
}

function Because({ advice }: { advice: Extract<SizeAdvice, { ok: true }> }) {
  const c: SizeCheck = advice.because;
  return (
    <p className="text-sm" data-testid="size-advice-because">
      {t('sizing.because', {
        key: keyLabel(c.key),
        size: toFaDigits(advice.size),
        diff: toFaDigits(Math.abs(c.diffCm)),
        direction: t(c.diffCm >= 0 ? 'sizing.bigger' : 'sizing.smaller'),
        against: t(advice.mode === 'BODY' ? 'sizing.againstBody' : 'sizing.againstGarment'),
        fit: t(`attributes.values.fit.${advice.fit}` as MessageKey),
        verdict: t(`sizing.verdicts.${c.label}`),
      })}{' '}
      <span className="text-gray-600">
        {t('sizing.becauseRange', {
          low: toFaDigits(c.lowCm),
          high: toFaDigits(c.highCm),
        })}
      </span>
    </p>
  );
}

/**
 * «سایزم چیه؟» (phase-2 M2.3): body measurements or a garment of the shopper's own, compared in
 * the browser with this product's measurements. Shows the size, a second size, the confidence in
 * words (never a percentage), the reasons and a label per size.
 */
export function SizeAdvisor({
  shopSlug,
  product,
  isAvailable,
  onChoose,
  onAdvice,
}: {
  shopSlug: string;
  product: PublicProduct;
  isAvailable: (size: string) => boolean;
  onChoose: (size: string) => void;
  onAdvice: (a: { size: string; confidence: SizeConfidence } | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'BODY' | 'GARMENT'>('BODY');
  const [gender, setGender] = useState<'FEMALE' | 'MALE'>(
    product.gender === 'MALE' ? 'MALE' : 'FEMALE',
  );
  const [body, setBody] = useState<Fields>({});
  const [usual, setUsual] = useState({ size: '', brand: '' });
  const [garment, setGarment] = useState<Fields>({});
  const [advice, setAdvice] = useState<SizeAdvice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const signedIn = useSignedIn();
  const [toAccount, setToAccount] = useState(false);

  if (!sizingGroup(product.categoryId) || product.measurements.length === 0) return null;
  const garmentKeys = product.measurementKeys.filter((k) =>
    product.measurements.some((m) => m.key === k),
  );

  function openSheet() {
    const p = loadProfile();
    fill(p);
    setNote(null);
    setOpen(true);
    // A buyer who saved the profile on the account gets it on a new device too.
    if (signedIn && Object.keys(p).length === 0) {
      authedCall(buyerEndpoints.sizeProfile)
        .then((r) => {
          if (r.profile) {
            fill(r.profile);
            setToAccount(true);
          }
        })
        .catch(() => undefined);
    }
  }

  function fill(p: SizeProfile) {
    if (p.gender) setGender(p.gender);
    setBody(Object.fromEntries(BODY_FIELDS.map((f) => [f, show(p[f])])));
    if (p.reference?.kind === 'SIZE') {
      setUsual({ size: p.reference.size, brand: p.reference.brand ?? '' });
    }
    if (p.reference?.kind === 'GARMENT') {
      setGarment(
        Object.fromEntries(Object.entries(p.reference.measurements).map(([k, v]) => [k, show(v)])),
      );
      setTab('GARMENT');
    }
  }

  function submit() {
    const draft: Record<string, unknown> = { gender };
    if (tab === 'BODY') {
      for (const f of BODY_FIELDS) draft[f] = num(body[f]);
      const size = toAsciiDigits(usual.size).trim();
      if (size) {
        draft.reference = {
          kind: 'SIZE',
          size,
          ...(usual.brand.trim() ? { brand: usual.brand.trim() } : {}),
        };
      }
    } else {
      const measurements = Object.fromEntries(
        garmentKeys.flatMap((k) => {
          const v = num(garment[k]);
          return v === undefined ? [] : [[k, v]];
        }),
      );
      draft.reference = { kind: 'GARMENT', measurements };
    }
    const parsed = sizeProfileSchema.safeParse(draft);
    if (!parsed.success) {
      setError(t('sizing.invalid'));
      return;
    }
    setError(null);
    saveProfile(parsed.data);
    if (signedIn && toAccount) {
      authedCall(buyerEndpoints.sizeProfileSave, { consent: true, profile: parsed.data })
        .then(() => {
          setNote(t('buyer.sizeSaved'));
        })
        .catch(() => undefined);
    }
    const result = adviseSize(product, parsed.data);
    setAdvice(result);
    if (result.ok) {
      onAdvice({ size: result.size, confidence: result.confidence });
      track('storefront.size_advice_shown', shopSlug, {
        productId: product.id,
        confidence: result.confidence,
      });
    } else {
      onAdvice(null);
    }
  }

  function clear() {
    saveProfile(null);
    setBody({});
    setUsual({ size: '', brand: '' });
    setGarment({});
    setAdvice(null);
    onAdvice(null);
    setNote(t('sizing.cleared'));
  }

  const input = (
    id: string,
    label: string,
    value: string,
    onChange: (v: string) => void,
    hint?: string,
  ) => (
    <label className="flex flex-col gap-1 text-sm" htmlFor={id}>
      <span className="font-medium">{label}</span>
      <input
        id={id}
        inputMode="decimal"
        dir="ltr"
        value={value}
        placeholder={hint}
        onChange={(e) => {
          onChange(e.target.value);
        }}
        className="h-11 rounded-lg border border-gray-300 px-3 text-end"
        data-testid={`size-input-${id}`}
      />
    </label>
  );

  const needKeys = (): string => {
    const group = sizingGroup(product.categoryId);
    const keys: BodyKey[] =
      group === 'BOTTOM'
        ? ['waist', 'hip']
        : group === 'DRESS'
          ? ['chest', 'waist', 'hip']
          : group === 'JUMPSUIT'
            ? ['chest', 'waist']
            : ['chest'];
    return keys.map((k) => t(`sizing.bodyKeys.${k}`)).join(t('sizing.and'));
  };

  return (
    <>
      <Button
        variant="ghost"
        className="self-start underline"
        onClick={openSheet}
        data-testid="size-advice-open"
      >
        {t('sizing.open')}
      </Button>
      <Modal
        open={open}
        title={t('sizing.title')}
        closeLabel={t('storefront.close')}
        onClose={() => {
          setOpen(false);
        }}
      >
        <div
          className="flex max-h-[75dvh] flex-col gap-3 overflow-y-auto"
          data-testid="size-advice"
        >
          <p className="text-xs text-gray-600">{t('sizing.privacy')}</p>
          <div role="tablist" className="flex gap-2">
            {(['BODY', 'GARMENT'] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                onClick={() => {
                  setTab(k);
                  setAdvice(null);
                }}
                className={cn(
                  'min-h-11 flex-1 rounded-lg border px-3 text-sm',
                  tab === k ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-300',
                )}
                data-testid={`size-tab-${k}`}
              >
                {t(k === 'BODY' ? 'sizing.tabBody' : 'sizing.tabGarment')}
              </button>
            ))}
          </div>

          {tab === 'BODY' ? (
            <div className="flex flex-col gap-3">
              <fieldset className="flex items-center gap-2 text-sm">
                <legend className="sr-only">{t('sizing.gender')}</legend>
                <span>{t('sizing.gender')}</span>
                {SIZE_PROFILE_GENDERS.map((g) => (
                  <button
                    key={g}
                    type="button"
                    aria-pressed={gender === g}
                    onClick={() => {
                      setGender(g);
                    }}
                    className={cn(
                      'min-h-11 rounded-lg border px-3',
                      gender === g ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-300',
                    )}
                  >
                    {t(`sizing.genders.${g}`)}
                  </button>
                ))}
              </fieldset>
              <p className="text-xs text-gray-600">{t('sizing.bodyHint')}</p>
              <div className="grid grid-cols-2 gap-3">
                {BODY_FIELDS.map((f) =>
                  input(f, t(BODY_LABEL[f]), body[f] ?? '', (v) => {
                    setBody((b) => ({ ...b, [f]: v }));
                  }),
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                {input(
                  'usualSize',
                  t('sizing.usualSize'),
                  usual.size,
                  (v) => {
                    setUsual((u) => ({ ...u, size: v }));
                  },
                  t('sizing.usualSizeHint'),
                )}
                {input('brand', t('sizing.brand'), usual.brand, (v) => {
                  setUsual((u) => ({ ...u, brand: v }));
                })}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <p className="text-xs text-gray-600">{t('sizing.garmentHint')}</p>
              <div className="grid grid-cols-2 gap-3">
                {garmentKeys.map((k) =>
                  input(`g-${k}`, keyLabel(k), garment[k] ?? '', (v) => {
                    setGarment((g) => ({ ...g, [k]: v }));
                  }),
                )}
              </div>
            </div>
          )}

          {error ? (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          ) : null}
          {signedIn ? (
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 size-5"
                checked={toAccount}
                onChange={(e) => {
                  setToAccount(e.target.checked);
                }}
                data-testid="size-save-account"
              />
              <span className="flex flex-col gap-1">
                <span className="font-medium">{t('buyer.sizeSaveToAccount')}</span>
                <span className="text-xs text-gray-600">{t('buyer.sizeSaveHint')}</span>
              </span>
            </label>
          ) : null}
          <div className="flex gap-2">
            <Button className="h-12 flex-1" onClick={submit} data-testid="size-advice-submit">
              {t('sizing.submit')}
            </Button>
            <Button variant="ghost" onClick={clear} data-testid="size-advice-clear">
              {t('sizing.clear')}
            </Button>
          </div>
          {note ? (
            <p role="status" className="text-sm">
              {note}
            </p>
          ) : null}

          {advice && !advice.ok ? (
            <p role="status" className="text-sm" data-testid="size-advice-none">
              {advice.reason === 'NEED_BODY'
                ? t('sizing.none.NEED_BODY', { keys: needKeys() })
                : t(`sizing.none.${advice.reason}`)}
            </p>
          ) : null}

          {advice?.ok ? (
            <section className="flex flex-col gap-2 rounded-lg bg-gray-50 p-3" aria-live="polite">
              <p className="text-lg font-bold" data-testid="size-advice-size">
                {t('sizing.suggested', { size: toFaDigits(advice.size) })}
              </p>
              {advice.second ? (
                <p className="text-sm" data-testid="size-advice-second">
                  {t('sizing.second', { size: toFaDigits(advice.second) })}
                </p>
              ) : null}
              <Because advice={advice} />
              <p className="text-sm font-medium" data-testid="size-advice-confidence">
                {t('sizing.confidence', {
                  level: t(`sizing.confidenceLevels.${advice.confidence}`),
                })}
              </p>
              {advice.reasons.length > 0 ? (
                <ul className="list-disc ps-5 text-xs text-gray-700">
                  {advice.reasons.map((r) => (
                    <li key={r}>{t(`sizing.reasons.${r}`)}</li>
                  ))}
                </ul>
              ) : null}
              <div className="overflow-x-auto">
                <table className="w-full min-w-max text-sm" data-testid="size-advice-table">
                  <thead>
                    <tr>
                      <th className="p-1 text-start">{t('sizing.tableSize')}</th>
                      {advice.sizes[0]?.checks.map((c) => (
                        <th key={c.key} className="p-1 text-start">
                          {keyLabel(c.key)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {advice.sizes.map((v) => (
                      <tr
                        key={v.size}
                        className={cn(v.size === advice.size && 'font-bold')}
                        data-testid={`size-advice-row-${v.size}`}
                      >
                        <td className="p-1">{toFaDigits(v.size)}</td>
                        {v.checks.map((c) => (
                          <td key={c.key} className="p-1">
                            {t(`sizing.labels.${c.label}`)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-gray-600">{t('sizing.disclaimer')}</p>
              {isAvailable(advice.size) ? (
                <Button
                  className="h-12"
                  onClick={() => {
                    onChoose(advice.size);
                    setOpen(false);
                  }}
                  data-testid="size-advice-choose"
                >
                  {t('sizing.choose', { size: toFaDigits(advice.size) })}
                </Button>
              ) : (
                <p className="text-sm text-gray-700">{t('sizing.unavailableSize')}</p>
              )}
            </section>
          ) : null}
        </div>
      </Modal>
    </>
  );
}
