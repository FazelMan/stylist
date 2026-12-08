'use client';
import {
  type BrandKit,
  type IdentityPackView,
  SHOT_TYPES,
  type ShotType,
  brandKitSchema,
  garmentKindSchema,
  photoshootEndpoints as ep,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Input, Select, useToast } from '@stylist/ui';
import { useState } from 'react';
import { authedCall, messageOf } from '../../lib/api';
import { HeadwearFields } from '../studio/HeadwearFields';

const GARMENT_KINDS = garmentKindSchema.options;

/** Brand Kit and Shot List (docs/08 §1.2). */
export function BrandKitSection({
  shopId,
  initial,
  packs,
  readOnly,
  onSaved,
}: {
  shopId: string;
  initial: BrandKit;
  /** Locked packs can be the «Persona برند» (M2.5, ADR 0024). */
  packs: IdentityPackView[];
  readOnly: boolean;
  onSaved: (kit: BrandKit) => void;
}) {
  const toast = useToast();
  const [kit, setKit] = useState<BrandKit>(initial);
  const [busy, setBusy] = useState(false);

  function toggleShot(kind: (typeof GARMENT_KINDS)[number], shot: ShotType) {
    const list = kit.shotList[kind];
    const next = list.includes(shot) ? list.filter((s) => s !== shot) : [...list, shot];
    if (next.length === 0) return;
    setKit({
      ...kit,
      shotList: { ...kit.shotList, [kind]: SHOT_TYPES.filter((s) => next.includes(s)) },
    });
  }

  async function save() {
    const parsed = brandKitSchema.safeParse(kit);
    if (!parsed.success) {
      toast.show(t('errors.VALIDATION_FAILED'), 'error');
      return;
    }
    setBusy(true);
    try {
      const saved = await authedCall(ep.brandKitPut, parsed.data, { params: { shopId } });
      setKit(saved);
      onSaved(saved);
      toast.show(t('common.saved'), 'success');
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  const num = (key: 'outputWidthPx' | 'headroomPct' | 'grainLevel', min: number, max: number) => (
    <Input
      label={t(`photoshoot.brand.${key}`)}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      disabled={readOnly}
      value={kit[key]}
      onChange={(e) => {
        setKit({ ...kit, [key]: Number(e.target.value) });
      }}
    />
  );

  return (
    <section
      className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm"
      data-testid="brand-kit"
    >
      <h2 className="font-medium">{t('photoshoot.brand.title')}</h2>
      <Select
        label={t('studio.brandPersona')}
        disabled={readOnly}
        value={kit.identityPackId ?? ''}
        onChange={(e) => {
          setKit({ ...kit, identityPackId: e.target.value || null });
        }}
        options={[
          { value: '', label: t('photoshoot.brand.noBrandPersona') },
          ...packs
            .filter((p) => p.status === 'LOCKED' || p.id === kit.identityPackId)
            .map((p) => ({ value: p.id, label: p.name })),
        ]}
        data-testid="brand-persona"
      />
      <p className="text-xs text-gray-600">{t('studio.brandPersonaHint')}</p>
      <HeadwearFields
        hijabOnly={kit.hijabOnly}
        headwear={kit.headwear}
        disabled={readOnly}
        testId="brand"
        hijabLabel={t('studio.hijabOnlyDefault')}
        headwearLabel={t('studio.headwearDefault')}
        onChange={(next) => {
          setKit({ ...kit, ...next });
        }}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <Input
          label={t('photoshoot.brand.backgroundColor')}
          dir="ltr"
          disabled={readOnly}
          value={kit.background.value}
          onChange={(e) => {
            setKit({ ...kit, background: { type: 'COLOR', value: e.target.value.trim() } });
          }}
        />
        <Select
          label={t('photoshoot.brand.lighting')}
          disabled={readOnly}
          value={kit.lighting}
          onChange={(e) => {
            setKit({ ...kit, lighting: e.target.value as BrandKit['lighting'] });
          }}
          options={(['SOFT_STUDIO', 'DAYLIGHT'] as const).map((v) => ({
            value: v,
            label: t(`photoshoot.brand.lightingValues.${v}`),
          }))}
        />
        <Select
          label={t('photoshoot.brand.aspectRatio')}
          disabled={readOnly}
          value={kit.aspectRatio}
          onChange={(e) => {
            setKit({ ...kit, aspectRatio: e.target.value as BrandKit['aspectRatio'] });
          }}
          options={(['4:5', '2:3', '3:4', '1:1'] as const).map((v) => ({ value: v, label: v }))}
        />
        {num('outputWidthPx', 800, 3000)}
        {num('headroomPct', 0, 20)}
        {num('grainLevel', 0, 5)}
      </div>
      <h3 className="text-sm font-medium">{t('photoshoot.brand.shotList')}</h3>
      <div className="flex flex-col gap-2">
        {GARMENT_KINDS.map((kind) => (
          <div key={kind} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="w-20 shrink-0 text-gray-600">{t(`photoshoot.kinds.${kind}`)}</span>
            {SHOT_TYPES.map((shot) => (
              <label key={shot} className="flex items-center gap-1">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={kit.shotList[kind].includes(shot)}
                  onChange={() => {
                    toggleShot(kind, shot);
                  }}
                />
                {t(`photoshoot.shots.${shot}`)}
              </label>
            ))}
          </div>
        ))}
      </div>
      {readOnly ? null : (
        <div>
          <Button loading={busy} onClick={() => void save()}>
            {t('photoshoot.brand.save')}
          </Button>
        </div>
      )}
    </section>
  );
}
