'use client';
import { t } from '@stylist/i18n';
import { useEffect, useRef, useState } from 'react';
import { messageOf } from '../../lib/api';
import { mediaErrorMessage, uploadImage } from '../../lib/catalog';

export interface GarmentPhoto {
  /** A local preview of the file, shown while it uploads. */
  preview: string;
  name: string;
  /** Set once the worker approved the image; only then a job may use it. */
  mediaId: string | null;
  error: string | null;
}

/**
 * «تصویر لباس» of the studio (owner request 2026-12-22): drop a photo of the garment on the box or
 * pick it from the computer. It uploads as a shop image without a product; with a product chosen
 * it is used instead of the product's own photo.
 */
export function GarmentDrop({
  shopId,
  photo,
  hasProduct,
  onChange,
}: {
  shopId: string;
  photo: GarmentPhoto | null;
  hasProduct: boolean;
  onChange: (photo: GarmentPhoto | null) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  // The upload in progress: the answer of a replaced or removed photo is ignored.
  const turn = useRef(0);
  const preview = photo?.preview;

  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  useEffect(
    () => () => {
      turn.current += 1;
    },
    [],
  );

  // A file dropped beside the box must not make the browser leave the page and lose the form.
  useEffect(() => {
    const stop = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    window.addEventListener('dragover', stop);
    window.addEventListener('drop', stop);
    return () => {
      window.removeEventListener('dragover', stop);
      window.removeEventListener('drop', stop);
    };
  }, []);

  async function take(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    const mine = ++turn.current;
    const base = { preview: URL.createObjectURL(file), name: file.name, mediaId: null };
    const refused = files.length > 1 ? t('studio.garmentPhoto.onlyOne') : null;
    onChange({ ...base, error: refused });
    if (fileRef.current) fileRef.current.value = '';
    if (refused) return;
    let next: GarmentPhoto;
    try {
      const media = await uploadImage(shopId, null, file, () => undefined);
      next =
        media.status === 'APPROVED' || media.status === 'PUBLISHED'
          ? { ...base, mediaId: media.id, error: null }
          : {
              ...base,
              error:
                media.status === 'REJECTED'
                  ? mediaErrorMessage(media.errorCode)
                  : t('studio.garmentPhoto.slow'),
            };
    } catch (err) {
      next = { ...base, error: messageOf(err) };
    }
    if (turn.current === mine) onChange(next);
  }

  const uploading = photo !== null && photo.mediaId === null && photo.error === null;
  return (
    <div
      className="flex flex-col gap-1"
      data-testid="studio-garment-drop"
      data-state={
        photo === null ? 'empty' : photo.error ? 'error' : uploading ? 'uploading' : 'ready'
      }
    >
      <span className="text-sm font-medium">{t('studio.freeImage')}</span>
      <label
        className={`flex min-h-36 cursor-pointer items-center justify-center gap-4 rounded-xl border-2 border-dashed p-4 focus-within:ring-2 focus-within:ring-brand-600 ${
          over
            ? 'border-brand-600 bg-brand-50'
            : 'border-gray-300 bg-gray-50 hover:border-brand-600'
        }`}
        onDragEnter={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          setOver(true);
        }}
        onDragLeave={(e) => {
          // Moving over a child of the box is not leaving it.
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void take(e.dataTransfer.files);
        }}
      >
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="sr-only"
          aria-label={t('studio.garmentPhoto.pick')}
          onChange={(e) => void take(e.target.files)}
          data-testid="studio-garment-file"
        />
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element -- a local preview of the chosen file
          <img
            src={photo.preview}
            alt={t('studio.freeImage')}
            className="h-32 w-24 shrink-0 rounded-lg bg-white object-contain"
          />
        ) : null}
        <span
          className={`flex min-w-0 flex-col gap-1 text-sm ${photo ? '' : 'items-center text-center'}`}
        >
          {photo ? (
            <>
              <span className="max-w-full self-start truncate font-medium" dir="auto">
                {photo.name}
              </span>
              {photo.error ? null : (
                <span
                  role="status"
                  className={uploading ? 'flex items-center gap-2 text-gray-600' : 'text-green-800'}
                >
                  {uploading ? (
                    <span className="size-4 animate-spin rounded-full border-2 border-gray-400 border-t-transparent" />
                  ) : null}
                  {t(uploading ? 'studio.garmentPhoto.uploading' : 'studio.garmentPhoto.ready')}
                </span>
              )}
              <span className="text-xs text-gray-600">{t('studio.garmentPhoto.replace')}</span>
            </>
          ) : (
            <>
              <span className="font-medium">{t('studio.garmentPhoto.drop')}</span>
              <span className="text-brand-700 underline">{t('studio.garmentPhoto.pick')}</span>
              <span className="text-xs text-gray-600">{t('studio.garmentPhoto.formats')}</span>
            </>
          )}
        </span>
      </label>
      {photo?.error ? (
        <p role="alert" className="text-sm text-red-700">
          {photo.error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
        <span>
          {t(
            hasProduct
              ? photo
                ? 'studio.garmentPhoto.insteadOfProduct'
                : 'studio.garmentPhoto.productOptional'
              : 'studio.garmentPhoto.hint',
          )}
        </span>
        {photo ? (
          <button
            type="button"
            className="rounded px-2 py-1 text-red-700 hover:bg-red-50"
            onClick={() => {
              turn.current += 1;
              onChange(null);
            }}
            data-testid="studio-garment-remove"
          >
            {t('studio.garmentPhoto.remove')}
          </button>
        ) : null}
      </div>
    </div>
  );
}
