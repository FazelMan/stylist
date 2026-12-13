import { t } from '@stylist/i18n';
import type { MetadataRoute } from 'next';

/** M4.6 (ADR 0041): the installable app (PWA); icons are self-hosted (rule 9). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: t('common.appName'),
    short_name: t('common.appName'),
    description: t('closet.intro'),
    start_url: '/account/closet',
    scope: '/',
    display: 'standalone',
    dir: 'rtl',
    lang: 'fa',
    background_color: '#f9fafb',
    theme_color: '#111827',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    ],
  };
}
