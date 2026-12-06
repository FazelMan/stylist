'use client';
import {
  FABRIC_THICKNESS,
  GARMENT_PHOTO_ROLES,
  type GarmentPhotoRole,
  KNIT_TYPES,
  PHOTO_GOOD_PX,
  type PhotoshootSpecView,
  type ProductView,
  photoshootEndpoints as ep,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Input, Select, Skeleton, toFaDigits, useToast } from '@stylist/ui';
import { useCallback, useEffect, useState } from 'react';
import { authedCall, messageOf } from '../../lib/api';

const GUIDE = ['i1', 'i2', 'i3', 'i4', 'i5', 'i6'] as const;
const HEX = /^#[0-9A-Fa-f]{6}$/;

/** «عکاسی مجازی» tab of a product (M1.7 الف task 1): garment photos with roles and the spec. */
export function PhotoshootTab({
  product,
  shopId,
  readOnly,
}: {
  product: ProductView;
  shopId: string;
  readOnly: boolean;
}) {
  const toast = useToast();
  const params = { shopId, productId: product.id };
  const [spec, setSpec] = useState<PhotoshootSpecView | null>(null);
  const [knit, setKnit] = useState('');
  const [thickness, setThickness] = useState('');
  const [size, setSize] = useState('');
  const [busy, setBusy] = useState(false);
  const [color, setColor] = useState<string>('');
  const [hex, setHex] = useState('');

  const apply = useCallback((s: PhotoshootSpecView) => {
    setSpec(s);
    setKnit(s.knitType ?? '');
    setThickness(s.thickness ?? '');
    setSize(s.modelWearsSize ?? '');
  }, []);

  useEffect(() => {
    let cancelled = false;
    authedCall(ep.specGet, undefined, { params: { shopId, productId: product.id } })
      .then((s) => {
        if (!cancelled) apply(s);
      })
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [shopId, product.id, apply, toast]);

  if (!spec) return <Skeleton className="h-40 w-full" />;

  const colors = [...new Set(product.variants.map((v) => v.colorName))];
  const approved = product.media.filter(
    (m) => (m.status === 'APPROVED' || m.status === 'PUBLISHED') && m.urls,
  );

  async function saveSpec() {
    setBusy(true);
    try {
      apply(
        await authedCall(
          ep.specPut,
          {
            knitType: knit as PhotoshootSpecView['knitType'] & string,
            thickness: thickness as (typeof FABRIC_THICKNESS)[number],
            modelWearsSize: size,
          },
          { params },
        ),
      );
      toast.show(t('common.saved'), 'success');
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function assign(mediaId: string, role: GarmentPhotoRole) {
    if (hex && !HEX.test(hex)) {
      toast.show(t('photoshoot.photos.colorTargetHint'), 'error');
      return;
    }
    setBusy(true);
    try {
      apply(
        await authedCall(
          ep.garmentPhotoAdd,
          {
            role,
            mediaId,
            colorName: color || null,
            colorTarget: hex ? hex.toUpperCase() : null,
          },
          { params },
        ),
      );
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function remove(photoId: string) {
    setBusy(true);
    try {
      apply(await authedCall(ep.garmentPhotoRemove, undefined, { params: { ...params, photoId } }));
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  const ready = Boolean(spec.knitType && spec.thickness && spec.modelWearsSize);

  return (
    <div className="flex flex-col gap-4" data-testid="photoshoot-tab">
      <section className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-medium">{t('photoshoot.spec.title')}</h2>
        {!ready ? <p className="text-sm text-amber-700">{t('photoshoot.spec.missing')}</p> : null}
        <div className="grid gap-3 sm:grid-cols-3">
          <Select
            label={t('photoshoot.spec.knitType')}
            value={knit}
            disabled={readOnly}
            onChange={(e) => {
              setKnit(e.target.value);
            }}
            options={[
              { value: '', label: '—' },
              ...KNIT_TYPES.map((k) => ({ value: k, label: t(`photoshoot.knit.${k}`) })),
            ]}
            data-testid="spec-knit"
          />
          <Select
            label={t('photoshoot.spec.thickness')}
            value={thickness}
            disabled={readOnly}
            onChange={(e) => {
              setThickness(e.target.value);
            }}
            options={[
              { value: '', label: '—' },
              ...FABRIC_THICKNESS.map((k) => ({ value: k, label: t(`photoshoot.thick.${k}`) })),
            ]}
            data-testid="spec-thickness"
          />
          <Select
            label={t('photoshoot.spec.modelWearsSize')}
            value={size}
            disabled={readOnly}
            onChange={(e) => {
              setSize(e.target.value);
            }}
            options={[
              { value: '', label: t('photoshoot.spec.chooseSize') },
              ...spec.sizes.map((s) => ({ value: s, label: toFaDigits(s) })),
            ]}
            data-testid="spec-size"
          />
        </div>
        {readOnly ? null : (
          <div>
            <Button
              loading={busy}
              disabled={!knit || !thickness || !size}
              onClick={() => void saveSpec()}
              data-testid="spec-save"
            >
              {t('photoshoot.spec.save')}
            </Button>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-medium">{t('photoshoot.photos.title')}</h2>
        <p className="text-sm text-gray-600">{t('photoshoot.photos.hint')}</p>
        {spec.photos.length > 0 ? (
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="garment-photos">
            {spec.photos.map((p) => (
              <li key={p.id} className="flex flex-col gap-1 rounded-lg border p-2 text-xs">
                {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
                <img src={p.url} alt="" className="aspect-square w-full rounded object-cover" />
                <span className="font-medium">{t(`photoshoot.roles.${p.role}`)}</span>
                <span className="text-gray-500">
                  {p.colorName ?? t('photoshoot.photos.anyColor')}
                  {p.colorTarget ? <span dir="ltr"> · {p.colorTarget}</span> : null}
                </span>
                <span
                  className={
                    Math.max(p.width, p.height) < PHOTO_GOOD_PX ? 'text-amber-700' : 'text-gray-500'
                  }
                >
                  {t('photoshoot.photos.px', {
                    w: toFaDigits(p.width),
                    h: toFaDigits(p.height),
                  })}
                </span>
                {readOnly ? null : (
                  <Button variant="ghost" disabled={busy} onClick={() => void remove(p.id)}>
                    {t('photoshoot.photos.remove')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : null}
        {approved.length === 0 ? (
          <p className="text-sm text-gray-500">{t('photoshoot.photos.none')}</p>
        ) : readOnly ? null : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Select
                label={t('photoshoot.photos.color')}
                value={color}
                onChange={(e) => {
                  setColor(e.target.value);
                }}
                options={[
                  { value: '', label: t('photoshoot.photos.anyColor') },
                  ...colors.map((c) => ({ value: c, label: c })),
                ]}
              />
              <Input
                label={t('photoshoot.photos.colorTarget')}
                hint={t('photoshoot.photos.colorTargetHint')}
                dir="ltr"
                value={hex}
                placeholder="#C0392B"
                onChange={(e) => {
                  setHex(e.target.value.trim());
                }}
                data-testid="color-target"
              />
            </div>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="assignable-photos">
              {approved.map((m) => (
                <li key={m.id} className="flex flex-col gap-1 rounded-lg border p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
                  <img
                    src={m.urls?.w400}
                    alt=""
                    className="aspect-square w-full rounded object-cover"
                  />
                  <div className="flex flex-wrap gap-1">
                    {GARMENT_PHOTO_ROLES.map((role) => (
                      <button
                        key={role}
                        type="button"
                        disabled={busy}
                        onClick={() => void assign(m.id, role)}
                        className="rounded border px-2 py-1 text-xs hover:bg-gray-50"
                        data-testid={`assign-${role}`}
                      >
                        {t(`photoshoot.roles.${role}`)}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-medium">{t('photoshoot.guide.title')}</h2>
        <ol className="list-decimal ps-5 text-sm text-gray-700">
          {GUIDE.map((k) => (
            <li key={k}>{t(`photoshoot.guide.items.${k}`)}</li>
          ))}
        </ol>
      </section>
    </div>
  );
}
