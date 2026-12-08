'use client';
import { ApiError, type GarmentTwinView, TWIN_MAX_BYTES, twinEndpoints } from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, toFaDigits, useToast } from '@stylist/ui';
import { useEffect, useState } from 'react';
import { authedCall, messageOf } from '../../lib/api';

/**
 * M4.3 (ADR 0038): the garment's digital twin. An Enterprise brand uploads the GLB export of
 * CLO / Browzwear / Style3D and the CAD measurement JSON; CAD values fill the table without
 * replacing what the seller entered.
 */
export function TwinPanel({
  shopId,
  productId,
  readOnly,
  onApplied,
}: {
  shopId: string;
  productId: string;
  readOnly: boolean;
  onApplied: () => void;
}) {
  const toast = useToast();
  const params = { shopId, productId };
  const [twin, setTwin] = useState<GarmentTwinView | null>(null);
  const [glb, setGlb] = useState<File | null>(null);
  const [sidecar, setSidecar] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    authedCall(twinEndpoints.get, undefined, { params: { shopId, productId } })
      .then((view) => {
        if (!cancelled) setTwin(view);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        // 404: no twin yet.
        if (!(err instanceof ApiError && err.status === 404)) toast.show(messageOf(err), 'error');
        setTwin(null);
      });
    return () => {
      cancelled = true;
    };
  }, [shopId, productId, toast]);

  async function upload() {
    if (!glb || !sidecar) return;
    if (glb.size > TWIN_MAX_BYTES) {
      toast.show(t('errors.TWIN_TOO_LARGE'), 'error');
      return;
    }
    const form = new FormData();
    form.append('file', glb);
    form.append('measurements', await sidecar.text());
    setBusy(true);
    try {
      const view = await authedCall(twinEndpoints.upload, undefined, { params, formData: form });
      setTwin(view);
      toast.show(t('twin.done'), 'success');
      onApplied();
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await authedCall(twinEndpoints.remove, undefined, { params });
      setTwin(null);
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  const picker = (
    label: string,
    accept: string,
    file: File | null,
    set: (f: File | null) => void,
    testId: string,
  ) => (
    <label className="flex h-11 cursor-pointer items-center justify-between gap-2 rounded-lg border border-dashed border-gray-300 px-3 text-sm">
      <span className="font-medium">{label}</span>
      <span className="min-w-0 truncate text-gray-500" dir="auto">
        {file ? file.name : t('twin.noFile')}
      </span>
      <input
        type="file"
        accept={accept}
        className="sr-only"
        aria-label={label}
        data-testid={testId}
        onChange={(e) => {
          set(e.target.files?.[0] ?? null);
        }}
      />
    </label>
  );

  return (
    <section
      className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm"
      data-testid="twin-panel"
    >
      <h2 className="font-bold">{t('twin.title')}</h2>
      <p className="text-sm text-gray-600">{t('twin.intro')}</p>
      {twin ? (
        <div className="flex flex-col gap-1 text-sm" data-testid="twin-summary">
          <p>
            {t('twin.tool')}: <span dir="ltr">{twin.tool}</span>
            {twin.generator ? (
              <span className="text-gray-500" dir="ltr">
                {' '}
                · {twin.generator}
              </span>
            ) : null}
          </p>
          <p>
            {t('twin.size', {
              w: toFaDigits(twin.bboxCm[0]),
              h: toFaDigits(twin.bboxCm[1]),
              d: toFaDigits(twin.bboxCm[2]),
            })}
          </p>
          <p data-testid="twin-counts">
            {t('twin.counts', { applied: toFaDigits(twin.applied), kept: toFaDigits(twin.kept) })}
          </p>
          {twin.lengthMismatch ? (
            <p role="alert" className="text-amber-700">
              {t('twin.scaleWarning')}
            </p>
          ) : null}
          {twin.rejected.length > 0 ? (
            <ul className="list-inside list-disc text-gray-600" data-testid="twin-rejected">
              {twin.rejected.map((r) => (
                <li key={`${r.size}-${r.key}`}>
                  {t('twin.rejected', {
                    size: r.size,
                    key: t(`measurements.keys.${r.key}.label` as MessageKey),
                    reason: t(`twin.reason.${r.reason}` as MessageKey),
                  })}
                </li>
              ))}
            </ul>
          ) : null}
          <a href={twin.url} className="text-brand-700 underline" download>
            {t('twin.download')}
          </a>
          {!readOnly ? (
            <Button variant="secondary" loading={busy} onClick={() => void remove()}>
              {t('twin.remove')}
            </Button>
          ) : null}
        </div>
      ) : null}
      {!readOnly ? (
        <>
          {picker(t('twin.chooseGlb'), '.glb,model/gltf-binary', glb, setGlb, 'twin-glb')}
          {picker(t('twin.chooseJson'), '.json,application/json', sidecar, setSidecar, 'twin-json')}
          <Button disabled={!glb || !sidecar} loading={busy} onClick={() => void upload()}>
            {twin ? t('twin.replace') : t('twin.upload')}
          </Button>
        </>
      ) : null}
    </section>
  );
}
