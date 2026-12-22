'use client';
import {
  ApiError,
  type CategoryView,
  type MEDIA_CONTENT_TYPES,
  MEDIA_MAX_BYTES,
  type MediaView,
  catalogEndpoints,
} from '@stylist/contracts';
import { errorMessage, t, type MessageKey } from '@stylist/i18n';
import { useEffect, useState } from 'react';
import { api, authedCall } from './api';

let categoriesPromise: Promise<CategoryView[]> | null = null;

/** The public Taxonomy, fetched once per page load. */
export function loadCategories(): Promise<CategoryView[]> {
  categoriesPromise ??= api
    .call(catalogEndpoints.categories)
    .then((r) => r.categories)
    .catch((err: unknown) => {
      categoriesPromise = null;
      throw err;
    });
  return categoriesPromise;
}

export function useCategories(): CategoryView[] | null {
  const [list, setList] = useState<CategoryView[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadCategories()
      .then((c) => {
        if (!cancelled) setList(c);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return list;
}

/** Display name with its parent, e.g. «پایین‌تنه › شلوار جین». */
export function categoryLabel(categories: readonly CategoryView[], id: string): string {
  const c = categories.find((x) => x.id === id);
  if (!c) return id;
  const parent = c.parentId ? categories.find((x) => x.id === c.parentId) : undefined;
  return parent ? `${parent.nameFa} › ${c.nameFa}` : c.nameFa;
}

/** Persian message for a worker rejection code (Decision Q63). */
export function mediaErrorMessage(code: string | null): string {
  const key = `mediaErrors.${code ?? 'IMAGE_PROCESSING_FAILED'}` as MessageKey;
  try {
    return t(key);
  } catch {
    return t('mediaErrors.IMAGE_PROCESSING_FAILED');
  }
}

type MediaContentType = (typeof MEDIA_CONTENT_TYPES)[number];
// [پیکربندی] A picture made smaller here: the long side stays above what any model reads.
const RESIZED_LONG_SIDE = 4096;
// The worker refuses more pixels than this (MAX_PIXELS of media/processing.py) as a bomb.
const MAX_PIXELS = 60_000_000;

/** The real type from the first bytes: a name like «photo.jpg» often hides another format. */
async function sniffType(file: Blob): Promise<MediaContentType | null> {
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const text = String.fromCharCode(...b);
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (text.startsWith('\x89PNG')) return 'image/png';
  if (text.startsWith('RIFF') && text.slice(8) === 'WEBP') return 'image/webp';
  return null;
}

/**
 * Any photo of any size and shape (owner request 2026-12-22, ADR 0085): JPEG, PNG and WebP go as
 * they are; another format the browser can open, a file over the limit or a huge picture becomes
 * a JPEG. Only a file that is no picture for this browser is refused.
 */
export async function prepareImage(file: File): Promise<{ blob: Blob; type: MediaContentType }> {
  const type = await sniffType(file);
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    const opened = await img.decode().then(
      () => img.naturalWidth > 0 && img.naturalHeight > 0,
      () => false,
    );
    const pixels = img.naturalWidth * img.naturalHeight;
    // The worker has the last word on a damaged file of a known type.
    if (type && file.size <= MEDIA_MAX_BYTES && (!opened || pixels <= MAX_PIXELS)) {
      return { blob: file, type };
    }
    if (opened) {
      const scale = Math.min(1, RESIZED_LONG_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        // JPEG has no transparency: a cut-out garment gets a white background, not a black one.
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        for (const quality of [0.95, 0.8]) {
          const blob = await new Promise<Blob | null>((resolve) => {
            canvas.toBlob(resolve, 'image/jpeg', quality);
          });
          if (blob && blob.size <= MEDIA_MAX_BYTES) return { blob, type: 'image/jpeg' };
        }
      }
    }
  } finally {
    URL.revokeObjectURL(url);
  }
  throw new ApiError('MEDIA_TYPE_UNSUPPORTED', errorMessage('MEDIA_TYPE_UNSUPPORTED'), 400);
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Signed upload straight to storage (Decision Q61), confirmation, then polling until the worker
 * approves or rejects the image. `onUpdate` receives the media item as it changes.
 */
export async function uploadImage(
  shopId: string,
  productId: string | null,
  file: File,
  onUpdate: (media: MediaView) => void,
): Promise<MediaView> {
  const { blob, type } = await prepareImage(file);
  const signed = await authedCall(
    catalogEndpoints.uploadUrl,
    { contentType: type, bytes: blob.size, productId },
    { params: { shopId } },
  );
  const put = await fetch(signed.uploadUrl, {
    method: 'PUT',
    headers: signed.headers,
    body: blob,
  });
  if (!put.ok) throw new ApiError('MEDIA_NOT_UPLOADED', errorMessage('MEDIA_NOT_UPLOADED'), 409);
  const params = { shopId, mediaId: signed.mediaId };
  let media = await authedCall(catalogEndpoints.completeUpload, undefined, { params });
  onUpdate(media);
  for (let i = 0; i < 120 && media.status === 'PENDING'; i++) {
    await sleep(i < 10 ? 500 : 1500);
    media = await authedCall(catalogEndpoints.getMedia, undefined, { params });
    onUpdate(media);
  }
  return media;
}
