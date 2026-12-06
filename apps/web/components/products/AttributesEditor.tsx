'use client';
import {
  ATTRIBUTE_ENUMS,
  ATTRIBUTE_KEYS,
  type AttributeKey,
  ENRICH_LOW_CONFIDENCE,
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

/** The form holds the merchant's own values only; AI values are shown as suggestions beside it. */
function stateOf(p: ProductView): State {
  const get = (key: string) =>
    p.attributes.find((a) => a.key === key && isMerchantSource(a.source))?.value;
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

/** Every key's value in the form (null when empty), shaped like the PUT body. */
function valuesOf(s: State): Record<AttributeKey, unknown> {
  const body = {} as Record<AttributeKey, unknown>;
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

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Body of PUT attributes: only the keys the merchant changed (null clears one). A key left alone
 * is not sent, so saving never confirms or removes an AI suggestion by accident (M1.8).
 */
function changedBody(s: State, initial: State): Record<string, unknown> {
  const now = valuesOf(s);
  const before = valuesOf(initial);
  const body: Record<string, unknown> = {};
  for (const k of ATTRIBUTE_KEYS) if (!same(now[k], before[k])) body[k] = now[k];
  return body;
}

/** Copies one key from `from` into `into` (keeps an unsaved edit after a suggestion click). */
function withKey(into: State, from: State, key: AttributeKey): State {
  if (key === 'occasion') return { ...into, occasion: from.occasion };
  if (key === 'material') return { ...into, material: from.material };
  if (key === 'style_tags') return { ...into, styleTags: from.styleTags };
  return { ...into, enums: { ...into.enums, [key]: from.enums[key] } };
}

function suggestionText(key: AttributeKey, value: unknown): string {
  if (Array.isArray(value)) {
    return value
      .map((v) =>
        key === 'occasion'
          ? valueLabel('occasion', String(v))
          : key === 'material'
            ? (v as { name: string }).name
            : String(v),
      )
      .join('، ');
  }
  return valueLabel(key, String(value));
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
  const [initial, setInitial] = useState<State>(() => stateOf(product));
  const [state, setState] = useState<State>(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const attr = (key: string) => product.attributes.find((a) => a.key === key);
  /** AI values waiting for the merchant (source not a merchant one). */
  const suggestions = product.attributes.filter(
    (a) => !isMerchantSource(a.source) && (ATTRIBUTE_KEYS as string[]).includes(a.key),
  );

  async function put(attributes: Record<string, unknown>, what: string): Promise<boolean> {
    setBusy(what);
    try {
      const saved = await authedCall(
        catalogEndpoints.putAttributes,
        { attributes },
        { params: { shopId, productId: product.id } },
      );
      const fresh = stateOf(saved);
      // Keys sent are now saved; other unsaved edits stay in the form.
      let next = fresh;
      for (const k of ATTRIBUTE_KEYS) {
        if (!(k in attributes) && !same(valuesOf(state)[k], valuesOf(initial)[k])) {
          next = withKey(next, state, k);
        }
      }
      setInitial(fresh);
      setState(next);
      onSaved(saved);
      return true;
    } catch (err) {
      toast.show(messageOf(err), 'error');
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (await put(changedBody(state, initial), 'save')) {
      toast.show(t('attributes.saved'), 'success');
    }
  }

  async function acceptAll() {
    const body = Object.fromEntries(suggestions.map((a) => [a.key, a.value]));
    if (await put(body, 'all')) toast.show(t('attributes.acceptedAll'), 'success');
  }

  const badge = (key: AttributeKey) => {
    const a = attr(key);
    if (!a) return null;
    if (isMerchantSource(a.source)) {
      return <span className="text-xs text-green-700">{t('attributes.verified')}</span>;
    }
    return (
      <div
        className="flex flex-wrap items-center gap-2 rounded-lg bg-violet-50 px-2 py-1.5 text-xs text-violet-900"
        data-testid={`ai-attr-${key}`}
      >
        <span className="rounded bg-violet-200 px-1.5 font-medium">{t('attributes.aiBadge')}</span>
        <span>{t('attributes.aiSuggests', { value: suggestionText(key, a.value) })}</span>
        {a.confidence < ENRICH_LOW_CONFIDENCE ? (
          <span className="rounded bg-amber-100 px-1.5 text-amber-800">
            {t('attributes.lowConfidence')}
          </span>
        ) : null}
        {readOnly ? null : (
          <span className="ms-auto flex gap-1">
            <button
              type="button"
              className="rounded px-2 py-1 font-medium text-green-800 hover:bg-green-100 disabled:opacity-50"
              disabled={busy !== null}
              onClick={() => void put({ [key]: a.value }, `accept:${key}`)}
            >
              {t('attributes.accept')}
            </button>
            <button
              type="button"
              className="rounded px-2 py-1 text-gray-700 hover:bg-gray-200 disabled:opacity-50"
              disabled={busy !== null}
              onClick={() => {
                void put({ [key]: null }, `reject:${key}`).then((ok) => {
                  if (ok) toast.show(t('attributes.rejected'), 'success');
                });
              }}
            >
              {t('attributes.reject')}
            </button>
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-gray-600">{t('attributes.intro')}</p>
      {suggestions.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-violet-50 p-3">
          <p className="text-xs text-violet-900">{t('attributes.aiHint')}</p>
          {readOnly ? null : (
            <Button
              variant="secondary"
              loading={busy === 'all'}
              disabled={busy !== null && busy !== 'all'}
              onClick={() => void acceptAll()}
              data-testid="ai-accept-all"
            >
              {t('attributes.acceptAll')}
            </Button>
          )}
        </div>
      ) : null}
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
        {badge('occasion')}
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
      <div className="flex flex-col gap-1">
        <Input
          label={t('attributes.styleTags')}
          hint={t('attributes.styleTagsHint')}
          value={state.styleTags}
          disabled={readOnly}
          onChange={(e) => {
            setState({ ...state, styleTags: e.target.value });
          }}
        />
        {badge('style_tags')}
      </div>
      {readOnly ? null : (
        <Button
          loading={busy === 'save'}
          disabled={busy !== null && busy !== 'save'}
          onClick={() => void save()}
        >
          {t('common.save')}
        </Button>
      )}
    </div>
  );
}
