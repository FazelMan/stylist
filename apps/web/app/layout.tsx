import { t } from '@stylist/i18n';
import { ToastProvider } from '@stylist/ui';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { ImpersonationBanner } from '../components/ImpersonationBanner';
import { MobileNav } from '../components/MobileNav';
import { PwaRegister } from '../components/PwaRegister';
import { vazirmatn } from './fonts';
import './globals.css';

export const metadata: Metadata = { title: t('common.appName') };
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#faf9f6',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl" className={vazirmatn.variable}>
      <body className="min-h-dvh bg-background text-gray-900 antialiased">
        {/* ADR 0042: a demo build (NEXT_PUBLIC_DEMO_MODE at build time) says so on every page. */}
        {process.env.NEXT_PUBLIC_DEMO_MODE === 'true' ? (
          <div
            role="status"
            data-testid="demo-banner"
            className="bg-amber-100 px-3 py-1.5 text-center text-xs text-amber-900 print:hidden"
          >
            {t('common.demoBanner')}
          </div>
        ) : null}
        {/* ADR 0081: an admin signed in as a user sees it on every page of the tab. */}
        <ImpersonationBanner />
        <ToastProvider>{children}</ToastProvider>
        <MobileNav />
        <PwaRegister />
      </body>
    </html>
  );
}
