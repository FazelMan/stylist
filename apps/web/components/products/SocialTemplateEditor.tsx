'use client';
import {
  type ProductView,
  SOCIAL_ASPECTS,
  SOCIAL_ASPECT_KEYS,
  SOCIAL_TEMPLATES,
  SOCIAL_ZOOM_MAX,
  type ShopView,
  type SocialAspect,
  type SocialTemplate,
  cropRect,
  saleAllowed,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Select, cn, toFaDigits, useToast } from '@stylist/ui';
import { shopMoney } from '../../lib/market';
import { useEffect, useRef, useState } from 'react';

const HEX = /^#[0-9A-Fa-f]{6}$/;

/**
 * Crop and social templates (M2.5, ADR 0024): drawn on a canvas in the seller's browser, no AI,
 * no credit, no outside font or script (CLAUDE.md rule 9). The image is read with CORS so the
 * canvas can be saved; a storage without CORS shows an honest message instead.
 */
export function SocialTemplateEditor({
  product,
  shop,
}: {
  product: ProductView;
  shop: Pick<ShopView, 'name' | 'brandColor' | 'market'>;
}) {
  const toast = useToast();
  const images = product.media.filter(
    (m) => (m.status === 'APPROVED' || m.status === 'PUBLISHED') && m.urls,
  );
  const [mediaId, setMediaId] = useState(images[0]?.id ?? '');
  const [aspect, setAspect] = useState<SocialAspect>('4:5');
  const [template, setTemplate] = useState<SocialTemplate>('PRICE');
  const [zoom, setZoom] = useState(1);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  const sale = saleAllowed(product.variants);
  const templates = SOCIAL_TEMPLATES.filter((x) => x !== 'SALE' || sale);
  const url = images.find((m) => m.id === mediaId)?.urls?.w1200 ?? null;

  useEffect(() => {
    if (!url) return;
    let live = true;
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => {
      if (live) setImg(el);
    };
    el.src = url;
    return () => {
      live = false;
    };
  }, [url]);

  const available = product.variants.filter((v) => v.isAvailable);
  const cheapestOf = (list: typeof available) =>
    list.reduce<(typeof available)[number] | null>(
      (a, v) => (a === null || BigInt(v.priceRial) < BigInt(a.priceRial) ? v : a),
      null,
    );
  // SALE shows a variant that really is on sale (an old price above the current one).
  const onSale = available.filter(
    (v) => v.compareAtRial !== null && BigInt(v.compareAtRial) > BigInt(v.priceRial),
  );
  const cheapest = cheapestOf(template === 'SALE' && onSale.length > 0 ? onSale : available);

  // The self-hosted Vazirmatn must be loaded before the canvas draws text with it.
  const [fontsReady, setFontsReady] = useState(false);
  useEffect(() => {
    let live = true;
    void document.fonts.ready.then(() => {
      if (live) setFontsReady(true);
    });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx || !img || !fontsReady) return;
    const out = SOCIAL_ASPECTS[aspect];
    c.width = out.width;
    c.height = out.height;
    const r = cropRect(
      { width: img.naturalWidth, height: img.naturalHeight },
      out,
      zoom,
      panX,
      panY,
    );
    ctx.drawImage(img, r.x, r.y, r.width, r.height, 0, 0, out.width, out.height);
    if (template === 'PLAIN') return;

    const brand = shop.brandColor && HEX.test(shop.brandColor) ? shop.brandColor : '#111827';
    const font = getComputedStyle(document.body).fontFamily;
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    // Bottom band: shop name and price.
    const band = Math.round(out.height * 0.16);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillRect(0, out.height - band, out.width, band);
    ctx.fillStyle = brand;
    ctx.fillRect(0, out.height - band, out.width, 8);
    ctx.fillStyle = '#111827';
    ctx.font = `700 52px ${font}`;
    ctx.fillText(product.title, out.width - 48, out.height - band + 80, out.width - 96);
    ctx.font = `400 38px ${font}`;
    ctx.fillStyle = '#4B5563';
    ctx.fillText(shop.name, out.width - 48, out.height - 40, out.width / 2);
    if (cheapest) {
      ctx.textAlign = 'left';
      ctx.fillStyle = brand;
      ctx.font = `700 50px ${font}`;
      ctx.fillText(shopMoney(BigInt(cheapest.priceRial), shop.market), 48, out.height - band + 80);
      if (template === 'SALE' && cheapest.compareAtRial) {
        ctx.fillStyle = '#9CA3AF';
        ctx.font = `400 36px ${font}`;
        const old = shopMoney(BigInt(cheapest.compareAtRial), shop.market);
        ctx.fillText(old, 48, out.height - 40);
        const w = ctx.measureText(old).width;
        ctx.fillRect(48, out.height - 52, w, 3);
      }
      ctx.textAlign = 'right';
    }
    // Corner badge.
    if (template === 'NEW' || template === 'SALE') {
      const text = t(template === 'NEW' ? 'social.editor.badgeNew' : 'social.editor.badgeSale');
      ctx.font = `700 44px ${font}`;
      const w = ctx.measureText(text).width + 64;
      ctx.fillStyle = brand;
      ctx.fillRect(out.width - w - 40, 40, w, 84);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(text, out.width - 72, 98);
    }
  }, [img, fontsReady, aspect, template, zoom, panX, panY, product.title, shop, cheapest]);

  function download() {
    const c = canvas.current;
    if (!c) return;
    try {
      c.toBlob((blob) => {
        if (!blob) return;
        const href = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = href;
        a.download = `${product.id}-${aspect.replace(':', 'x')}-${template.toLowerCase()}.png`;
        a.click();
        URL.revokeObjectURL(href);
      }, 'image/png');
    } catch {
      // A storage without CORS taints the canvas (ADR 0024).
      toast.show(t('social.editor.corsError'), 'error');
    }
  }

  if (images.length === 0) return null;
  const slider = (
    key: 'zoom' | 'panX' | 'panY',
    value: number,
    set: (v: number) => void,
    min: number,
    max: number,
  ) => (
    <label className="flex flex-col gap-1 text-sm">
      {t(`social.editor.${key}`)}
      <input
        type="range"
        min={min}
        max={max}
        step={0.05}
        value={value}
        onChange={(e) => {
          set(Number(e.target.value));
        }}
        className="min-h-11"
        data-testid={`social-editor-${key}`}
      />
    </label>
  );

  return (
    <div className="flex flex-col gap-3" data-testid="social-editor">
      <h3 className="font-medium">{t('social.editor.title')}</h3>
      <p className="text-xs text-gray-600">{t('social.editor.intro')}</p>
      <div className="flex flex-wrap gap-2">
        {images.map((m, i) => (
          <button
            key={m.id}
            type="button"
            aria-pressed={m.id === mediaId}
            aria-label={t('social.editor.image', { n: toFaDigits(i + 1) })}
            className={cn(
              'rounded-lg',
              m.id === mediaId ? 'ring-2 ring-brand-600' : 'ring-1 ring-gray-200',
            )}
            onClick={() => {
              setMediaId(m.id);
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- signed shop-private URL */}
            <img src={m.urls?.w400} alt="" className="h-20 w-14 rounded-lg object-cover" />
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label={t('social.editor.aspect')}
          value={aspect}
          options={SOCIAL_ASPECT_KEYS.map((a) => ({
            value: a,
            label: t(`social.editor.aspects.${a}`),
          }))}
          onChange={(e) => {
            setAspect(e.target.value as SocialAspect);
          }}
          data-testid="social-editor-aspect"
        />
        <Select
          label={t('social.editor.template')}
          value={template}
          options={templates.map((x) => ({ value: x, label: t(`social.editor.templates.${x}`) }))}
          onChange={(e) => {
            setTemplate(e.target.value as SocialTemplate);
          }}
          data-testid="social-editor-template"
        />
        {slider('zoom', zoom, setZoom, 1, SOCIAL_ZOOM_MAX)}
        {slider('panX', panX, setPanX, -1, 1)}
        {slider('panY', panY, setPanY, -1, 1)}
      </div>
      <canvas
        ref={canvas}
        className="w-full max-w-xs self-center rounded-lg border border-gray-200"
        aria-label={t('social.editor.preview')}
        data-testid="social-editor-canvas"
      />
      <Button variant="secondary" onClick={download} data-testid="social-editor-download">
        {t('social.editor.download')}
      </Button>
    </div>
  );
}
