'use client';
import { FULL_COVER_HEADWEAR, HEADWEAR, type Headwear } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Select } from '@stylist/ui';
import { ArtGrid, HeadArt } from './StyleArt';

/**
 * «فقط تصاویر با حجاب» and «پوشش سر» (owner request 2026-12-08). With hijab-only, only the full
 * covers are offered and «مثل عکس مدل» means a headscarf.
 */
export function HeadwearFields({
  hijabOnly,
  headwear,
  onChange,
  disabled,
  hijabLabel = t('studio.hijabOnly'),
  headwearLabel = t('studio.headwear'),
  testId = 'studio',
  showHijab = true,
}: {
  hijabOnly: boolean;
  headwear: Headwear | null;
  onChange: (next: { hijabOnly: boolean; headwear: Headwear | null }) => void;
  disabled?: boolean;
  hijabLabel?: string;
  headwearLabel?: string;
  testId?: string;
  /** A man's new model has no headscarf choice; headbands and caps still apply. */
  showHijab?: boolean;
}) {
  const offered = hijabOnly ? FULL_COVER_HEADWEAR : HEADWEAR;
  const value = headwear !== null && offered.includes(headwear) ? headwear : '';
  return (
    <div className="flex flex-col gap-2">
      {showHijab ? (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            disabled={disabled}
            checked={hijabOnly}
            onChange={(e) => {
              const on = e.target.checked;
              const keep = headwear !== null && (!on || FULL_COVER_HEADWEAR.includes(headwear));
              onChange({ hijabOnly: on, headwear: keep ? headwear : null });
            }}
            data-testid={`${testId}-hijab`}
          />
          <span className="flex flex-col">
            <span className="font-medium">{hijabLabel}</span>
            <span className="text-xs text-gray-600">{t('studio.hijabOnlyHint')}</span>
          </span>
        </label>
      ) : null}
      <Select
        label={headwearLabel}
        disabled={disabled}
        value={value}
        options={[
          {
            value: '',
            label: hijabOnly ? t('studio.headwearOptions.SCARF') : t('studio.headwearAsIs'),
          },
          ...offered
            .filter((h) => !(hijabOnly && h === 'SCARF'))
            .map((h) => ({ value: h, label: t(`studio.headwearOptions.${h}`) })),
        ]}
        onChange={(e) => {
          onChange({ hijabOnly, headwear: (e.target.value || null) as Headwear | null });
        }}
        data-testid={`${testId}-headwear`}
      />
      {disabled ? null : (
        // ADR 0078: an abstract bust of every covering next to the select (same value).
        <ArtGrid
          options={['AS_IS', ...offered.filter((h) => !(hijabOnly && h === 'SCARF'))] as const}
          value={value === '' ? 'AS_IS' : value}
          onChange={(v) => {
            onChange({ hijabOnly, headwear: v === 'AS_IS' ? null : v });
          }}
          art={(v) => <HeadArt look={v === 'AS_IS' ? (hijabOnly ? 'SCARF' : 'NONE') : v} />}
          label={(v) =>
            v === 'AS_IS'
              ? hijabOnly
                ? t('studio.headwearOptions.SCARF')
                : t('studio.headwearAsIs')
              : t(`studio.headwearOptions.${v}`)
          }
          testId={`${testId}-headwear-art`}
        />
      )}
      <p className="text-xs text-gray-600">{t('studio.headwearHint')}</p>
    </div>
  );
}
