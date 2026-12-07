// M2.5 (ADR 0024): crop and social templates, drawn in the seller's browser (no AI, no credit).

/** Output sizes of the social formats (Instagram post 1:1 and 4:5, story 9:16). */
export const SOCIAL_ASPECTS = {
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
  '9:16': { width: 1080, height: 1920 },
} as const;
export type SocialAspect = keyof typeof SOCIAL_ASPECTS;
export const SOCIAL_ASPECT_KEYS = Object.keys(SOCIAL_ASPECTS) as SocialAspect[];

/** PLAIN: the image only; PRICE: a price tag; NEW: «جدید»; SALE: old and new price. */
export const SOCIAL_TEMPLATES = ['PLAIN', 'PRICE', 'NEW', 'SALE'] as const;
export type SocialTemplate = (typeof SOCIAL_TEMPLATES)[number];

export const SOCIAL_ZOOM_MAX = 3;

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The part of the source image drawn into an output of `out` size: «cover» at zoom 1, smaller
 * (closer) up to SOCIAL_ZOOM_MAX. `panX`/`panY` in -1…1 move the window from one edge to the
 * other; the window never leaves the image, so the output never has empty bands.
 */
export function cropRect(
  src: { width: number; height: number },
  out: { width: number; height: number },
  zoom: number,
  panX: number,
  panY: number,
): CropRect {
  const z = Math.min(SOCIAL_ZOOM_MAX, Math.max(1, zoom));
  const clamp = (v: number) => Math.min(1, Math.max(-1, v));
  const outRatio = out.width / out.height;
  // The largest window of the output's ratio that fits the source, then zoomed in.
  let width = src.width;
  let height = width / outRatio;
  if (height > src.height) {
    height = src.height;
    width = height * outRatio;
  }
  width /= z;
  height /= z;
  const x = ((src.width - width) / 2) * (1 + clamp(panX));
  const y = ((src.height - height) / 2) * (1 + clamp(panY));
  return { x, y, width, height };
}

/** SALE is offered only when the product really has an old price above the current one. */
export function saleAllowed(
  variants: readonly { priceRial: string; compareAtRial: string | null }[],
) {
  return variants.some(
    (v) => v.compareAtRial !== null && BigInt(v.compareAtRial) > BigInt(v.priceRial),
  );
}
