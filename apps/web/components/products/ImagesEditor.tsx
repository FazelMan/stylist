'use client';
import { type MediaView, type ProductView, catalogEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { toFaDigits, useToast } from '@stylist/ui';
import { useRef, useState } from 'react';
import { authedCall, messageOf } from '../../lib/api';
import { mediaErrorMessage, precheckImage, uploadImage } from '../../lib/catalog';

interface Item {
  key: string;
  media: MediaView | null;
  /** Message shown for a refused or failed file. */
  error: string | null;
}

const toItem = (m: MediaView): Item => ({ key: m.id, media: m, error: null });
const order = (i: Item): number => i.media?.position ?? Number.MAX_SAFE_INTEGER;

/** Product images (task 4): concurrent signed uploads, worker status, order and color. */
export function ImagesEditor({
  product,
  shopId,
  readOnly,
  onChanged,
}: {
  product: ProductView;
  shopId: string;
  readOnly: boolean;
  onChanged: () => Promise<void>;
}) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>(() => product.media.map(toItem));
  const colors = [...new Set(product.variants.map((v) => v.colorName))];

  const replace = (key: string, patch: Partial<Item>) => {
    setItems((prev) => prev.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  };

  async function add(files: FileList | null) {
    if (!files || files.length === 0) return;
    const jobs = Array.from(files).map(async (file, n) => {
      const key = `local-${String(Date.now())}-${String(n)}`;
      const refused = precheckImage(file);
      setItems((prev) => [...prev, { key, media: null, error: refused }]);
      if (refused) return;
      try {
        await uploadImage(shopId, product.id, file, (media) => {
          replace(key, { media });
        });
      } catch (err) {
        replace(key, { error: messageOf(err) });
      }
    });
    await Promise.all(jobs);
    // Show the stored order (positions are given in upload-url order, not file order).
    setItems((prev) => {
      const placed = prev.filter((i) => i.media).sort((a, b) => order(a) - order(b));
      return [...placed, ...prev.filter((i) => !i.media)];
    });
    if (fileRef.current) fileRef.current.value = '';
    await onChanged();
  }

  async function patch(item: Item, body: { colorName?: string | null; position?: number }) {
    if (!item.media) return;
    try {
      const media = await authedCall(catalogEndpoints.patchMedia, body, {
        params: { shopId, mediaId: item.media.id },
      });
      replace(item.key, { media });
    } catch (err) {
      toast.show(messageOf(err), 'error');
    }
  }

  async function move(index: number, delta: -1 | 1) {
    const next = [...items];
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(index + delta, 0, moved);
    setItems(next);
    await Promise.all(
      next.flatMap((item, position) =>
        item.media && item.media.position !== position ? [patch(item, { position })] : [],
      ),
    );
    await onChanged();
  }

  async function remove(item: Item) {
    if (item.media) {
      try {
        await authedCall(catalogEndpoints.deleteMedia, undefined, {
          params: { shopId, mediaId: item.media.id },
        });
      } catch (err) {
        toast.show(messageOf(err), 'error');
        return;
      }
    }
    setItems((prev) => prev.filter((i) => i.key !== item.key));
    await onChanged();
  }

  return (
    <div className="flex flex-col gap-4">
      {readOnly ? null : (
        <div className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm">
          <label className="inline-flex h-11 cursor-pointer items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700">
            {t('images.add')}
            <input
              ref={fileRef}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              aria-label={t('images.add')}
              onChange={(e) => void add(e.target.files)}
            />
          </label>
          <p className="text-sm text-gray-500">{t('images.hint')}</p>
        </div>
      )}
      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500">
          {t('images.empty')}
        </p>
      ) : null}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {items.map((item, index) => {
          const m = item.media;
          const rejected = m?.status === 'REJECTED';
          const message = item.error ?? (rejected ? mediaErrorMessage(m.errorCode) : null);
          const ready = m?.urls ?? null;
          return (
            <li
              key={item.key}
              className="flex min-w-0 flex-col gap-2 rounded-xl bg-white p-2 shadow-sm"
              data-testid="image-tile"
              data-status={message ? 'error' : (m?.status ?? 'UPLOADING')}
            >
              <div className="flex aspect-[4/5] items-center justify-center overflow-hidden rounded-lg bg-gray-100 text-center text-xs text-gray-500">
                {ready ? (
                  // Short-lived signed URL of our own storage (docs/04 §3).
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={ready.w400}
                    alt={t('images.alt', { n: toFaDigits(index + 1) })}
                    className="size-full object-cover"
                  />
                ) : message ? (
                  <p role="alert" className="p-2 text-red-600">
                    <span className="block font-medium">{t('images.rejected')}</span>
                    {message}
                  </p>
                ) : (
                  <span className="flex items-center gap-2">
                    <span className="size-4 animate-spin rounded-full border-2 border-gray-400 border-t-transparent" />
                    {m ? t('images.processing') : t('images.uploading')}
                  </span>
                )}
              </div>
              {m && !rejected && !readOnly ? (
                <select
                  aria-label={`${t('images.color')} ${toFaDigits(index + 1)}`}
                  value={m.colorName ?? ''}
                  onChange={(e) => void patch(item, { colorName: e.target.value || null })}
                  className="h-9 w-full min-w-0 rounded-lg border border-gray-300 bg-white px-2 text-sm"
                >
                  <option value="">{t('images.noColor')}</option>
                  {colors.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              ) : null}
              {readOnly ? null : (
                <div className="flex items-center justify-between gap-1 text-xs">
                  <button
                    type="button"
                    className="rounded px-2 py-1 hover:bg-gray-100 disabled:opacity-40"
                    disabled={index === 0 || !m}
                    onClick={() => void move(index, -1)}
                  >
                    {t('images.moveEarlier')}
                  </button>
                  <button
                    type="button"
                    className="rounded px-2 py-1 hover:bg-gray-100 disabled:opacity-40"
                    disabled={index === items.length - 1 || !m}
                    onClick={() => void move(index, 1)}
                  >
                    {t('images.moveLater')}
                  </button>
                  <button
                    type="button"
                    className="rounded px-2 py-1 text-red-600 hover:bg-red-50"
                    aria-label={`${t('images.remove')} ${toFaDigits(index + 1)}`}
                    onClick={() => void remove(item)}
                  >
                    {t('common.remove')}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
