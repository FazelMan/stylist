'use client';
import {
  ATTRIBUTE_ENUMS,
  OCCASIONS,
  type ProductView,
  catalogEndpoints,
  isMerchantSource,
  toAsciiDigits,
} from '@stylist/contracts';
import { t, type MessageKey } from '@stylist/i18n';
import { Button, Input, Select, useToast } from '@stylist/ui';
import { useState } from 'react';
import { authedCall, messageOf } from '../../lib/api';

type EnumKey = keyof typeof ATTRIBUTE_ENUMS;
const ENUM_KEYS = Object.keys(ATTRIBUTE_ENUMS) as EnumKey[];

interface Material {
  name: string;
  pct: string;
}

interface State {
  enums: Partial<Record<EnumKey, string>>;
  occasion: string[];
  material: Material[];
  styleTags: string;
}

const valueLabel = (key: string, value: string) =>
  t(`attributes.values.${key}.${value}` as MessageKey);

function stateOf(p: ProductView): State {
  const get = (key: string) => p.attributes.find((a) => a.key === key)?.value;
  const enums: State['enums'] = {};
  for (const k of ENUM_KEYS) {
    const v = get(k);
    if (typeof v === 'string') enums[k] = v;
  }
  const material = get('material');
  const tags = get('style_tags');
  return {
    enums,
    occasion: Array.isArray(get('occasion')) ? (get('occasion') as string[]) : [],
    material: Array.isArray(material)
      ? (material as { name: string; pct: number | null }[]).map((m) => ({
          name: m.name,
          pct: m.pct === null ? '' : String(m.pct),
        }))
      : [],
    styleTags: Array.isArray(tags) ? (tags as string[]).join('، ') : '',
  };
}

/** Body of PUT attributes: every key (null clears it); the server confirms them as the merchant's. */
function bodyOf(s: State): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const k of ENUM_KEYS) body[k] = s.enums[k] ?? null;
  body.occasion = s.occasion.length > 0 ? s.occasion : null;
  const material = s.material
    .filter((m) => m.name.trim())
    .map((m) => {
      const pct = Number(toAsciiDigits(m.pct.trim()));
      return { name: m.name.trim(), pct: m.pct.trim() && Number.isInteger(pct) ? pct : null };
    });
  body.material = material.length > 0 ? material : null;
  const tags = s.styleTags
    .split(/[,،]/)
    .map((x) => x.trim())
    .filter(Boolean);
  body.style_tags = tags.length > 0 ? tags.slice(0, 10) : null;
  return body;
}

/** Structured attributes (docs/02 §2): merchant confirmation → MERCHANT_DECLARED. */
export function AttributesEditor({
  product,
  shopId,
  readOnly,
  onSaved,
}: {
  product: ProductView;
  shopId: string;
  readOnly: boolean;
  onSaved: (p: ProductView) => void;
}) {
  const toast = useToast();
  const [state, setState] = useState<State>(() => stateOf(product));
  const [busy, setBusy] = useState(false);
  const source = (key: string) => product.attributes.find((a) => a.key === key)?.source;

  async function save() {
    setBusy(true);
    try {
      const saved = await authedCall(
        catalogEndpoints.putAttributes,
        { attributes: bodyOf(state) },
        { params: { shopId, productId: product.id } },
      );
      setState(stateOf(saved));
      onSaved(saved);
      toast.show(t('attributes.saved'), 'success');
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  const badge = (key: string) => {
    const s = source(key);
    if (!s) return null;
    return (
      <span className={isMerchantSource(s) ? 'text-xs text-green-700' : 'text-xs text-amber-700'}>
        {isMerchantSource(s) ? t('attributes.verified') : t('attributes.suggested')}
      </span>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-gray-600">{t('attributes.intro')}</p>
      <div className="grid grid-cols-1 gap-3 rounded-xl bg-white p-4 shadow-sm sm:grid-cols-2">
        {ENUM_KEYS.map((key) => (
          <div key={key} className="flex flex-col gap-1">
            <Select
              label={t(`attributes.keys.${key}`)}
              value={state.enums[key] ?? ''}
              disabled={readOnly}
              options={[
                { value: '', label: t('attributes.unset') },
                ...ATTRIBUTE_ENUMS[key].map((v) => ({ value: v, label: valueLabel(key, v) })),
              ]}
              onChange={(e) => {
                setState({
                  ...state,
                  enums: { ...state.enums, [key]: e.target.value || undefined },
                });
              }}
            />
            {badge(key)}
          </div>
        ))}
      </div>
      <fieldset className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm">
        <legend className="text-sm font-medium">{t('attributes.keys.occasion')}</legend>
        <div className="flex flex-wrap gap-3">
          {OCCASIONS.map((o) => (
            <label key={o} className="flex items-center gap-1 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-brand-600"
                disabled={readOnly}
                checked={state.occasion.includes(o)}
                onChange={(e) => {
                  setState({
                    ...state,
                    occasion: e.target.checked
                      ? [...state.occasion, o]
                      : state.occasion.filter((x) => x !== o),
                  });
                }}
              />
              {valueLabel('occasion', o)}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm">
        <legend className="text-sm font-medium">{t('attributes.keys.material')}</legend>
        {badge('material')}
        {state.material.map((m, i) => (
          <div key={i} className="grid grid-cols-[1fr_5rem_auto] items-end gap-2">
            <Input
              label={t('attributes.materialName')}
              value={m.name}
              disabled={readOnly}
              onChange={(e) => {
                const material = [...state.material];
                material[i] = { ...m, name: e.target.value };
                setState({ ...state, material });
              }}
            />
            <Input
              label={t('attributes.materialPct')}
              inputMode="numeric"
              value={m.pct}
              disabled={readOnly}
              onChange={(e) => {
                const material = [...state.material];
                material[i] = { ...m, pct: e.target.value };
                setState({ ...state, material });
              }}
            />
            {readOnly ? null : (
              <button
                type="button"
                className="h-11 rounded-lg px-2 text-gray-500 hover:bg-gray-100"
                aria-label={t('common.remove')}
                onClick={() => {
                  setState({ ...state, material: state.material.filter((_, j) => j !== i) });
                }}
              >
                ×
              </button>
            )}
          </div>
        ))}
        {readOnly || state.material.length >= 6 ? null : (
          <Button
            variant="ghost"
            onClick={() => {
              setState({ ...state, material: [...state.material, { name: '', pct: '' }] });
            }}
          >
            {t('attributes.addMaterial')}
          </Button>
        )}
      </fieldset>
      <Input
        label={t('attributes.styleTags')}
        hint={t('attributes.styleTagsHint')}
        value={state.styleTags}
        disabled={readOnly}
        onChange={(e) => {
          setState({ ...state, styleTags: e.target.value });
        }}
      />
      {readOnly ? null : (
        <Button loading={busy} onClick={() => void save()}>
          {t('common.save')}
        </Button>
      )}
    </div>
  );
}
