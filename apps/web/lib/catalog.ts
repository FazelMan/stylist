'use client';
import {
  ApiError,
  type CategoryView,
  MEDIA_CONTENT_TYPES,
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

/** Client-side check before asking for a signed URL; the worker checks the real file again. */
export function precheckImage(file: File): string | null {
  if (!(MEDIA_CONTENT_TYPES as readonly string[]).includes(file.type)) {
    return errorMessage('MEDIA_TYPE_UNSUPPORTED');
  }
  if (file.size > MEDIA_MAX_BYTES) return errorMessage('MEDIA_TOO_LARGE');
  return null;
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
  const signed = await authedCall(
    catalogEndpoints.uploadUrl,
    { contentType: file.type as (typeof MEDIA_CONTENT_TYPES)[number], bytes: file.size, productId },
    { params: { shopId } },
  );
  const put = await fetch(signed.uploadUrl, {
    method: 'PUT',
    headers: signed.headers,
    body: file,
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
