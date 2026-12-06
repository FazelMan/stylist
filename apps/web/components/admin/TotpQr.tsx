'use client';
import { t } from '@stylist/i18n';
import { toString as qrSvg } from 'qrcode';
import { useEffect, useState } from 'react';

/**
 * QR code of the otpauth URI for the console's first-login TOTP setup (Q139). Drawn in the
 * browser as SVG: the secret never leaves the page and no external service is used (rule 9).
 */
export function TotpQr({ uri }: { uri: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    qrSvg(uri, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' }).then(
      (svg) => {
        if (live) setSrc(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [uri]);
  if (!src) return null;
  return (
    // A local data URL; next/image adds nothing here.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={t('admin.login.qrAlt')}
      className="mx-auto size-48 rounded bg-white p-1"
      data-testid="totp-qr"
    />
  );
}
