import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DevPanel } from '../../components/dev/DevPanel';

export const metadata: Metadata = { title: 'Dev panel', robots: { index: false } };
export const dynamic = 'force-dynamic';

/** Dev panel (ADR 0023): never part of a production build's pages. */
export default function DevPage() {
  if (process.env.NODE_ENV === 'production' && process.env.DEV_PANEL_WEB !== '1') notFound();
  return <DevPanel />;
}
