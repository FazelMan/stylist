import { t } from '@stylist/i18n';
import { Button } from '@stylist/ui';
import { useEffect, useRef, useState } from 'react';

// The file stays in browser memory until the shopper explicitly submits it.
export function PortraitPreview({
  file,
  onSubmit,
  onCancel,
}: {
  file: File;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  const img = useRef<HTMLImageElement>(null);
  const [quality, setQuality] = useState<
    'loading' | 'ready' | 'small' | 'corrupt' | 'light' | 'wide'
  >('loading');
  useEffect(() => {
    const element = img.current;
    if (!element) return;
    const url = URL.createObjectURL(file);
    element.src = url;
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);
  function inspect() {
    const photo = img.current;
    if (!photo) return;
    if (Math.min(photo.naturalWidth, photo.naturalHeight) < 512) {
      setQuality('small');
      return;
    }
    if (photo.naturalWidth > photo.naturalHeight) {
      setQuality('wide');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 48;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(photo, 0, 0, 48, 48);
      const data = ctx.getImageData(12, 2, 24, 40).data;
      let clipped = 0;
      for (let i = 0; i < data.length; i += 4) {
        const brightness = ((data[i] ?? 0) + (data[i + 1] ?? 0) + (data[i + 2] ?? 0)) / 3;
        if (brightness < 10 || brightness > 247) clipped++;
      }
      if (clipped > 24 * 40 * 0.55) {
        setQuality('light');
        return;
      }
    }
    setQuality('ready');
  }
  return (
    <section className="flex flex-col gap-3" data-testid="tryon-preview">
      <h3 className="font-bold">{t('tryon.preview.title')}</h3>
      <div className="relative mx-auto aspect-[2/3] h-[min(42dvh,360px)] max-w-full overflow-hidden rounded-2xl bg-gray-100">
        {/* eslint-disable-next-line @next/next/no-img-element -- ephemeral local object URL */}
        <img
          ref={img}
          className="size-full object-contain"
          alt={t('tryon.preview.title')}
          onLoad={inspect}
          onError={() => {
            setQuality('corrupt');
          }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-[16%] inset-y-[3%] rounded-[30%] border border-dashed border-white/80"
        />
      </div>
      <p role="status" className="text-sm leading-6">
        {t(`tryon.preview.${quality}`)}
      </p>
      <p className="text-xs leading-5 text-gray-600">{t('tryon.preview.private')}</p>
      <Button
        className="min-h-12"
        data-testid="tryon-confirm-photo"
        disabled={['loading', 'small', 'corrupt'].includes(quality)}
        onClick={onSubmit}
      >
        {t('tryon.preview.submit')}
      </Button>
      <Button variant="secondary" className="min-h-12" onClick={onCancel}>
        {t('tryon.tryAnother')}
      </Button>
    </section>
  );
}
