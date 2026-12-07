import { fa, t } from '@stylist/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  LEGAL_DOCS as DOCS,
  type LegalDoc as Doc,
  LegalLinks,
} from '../../../components/LegalLinks';

// M1.12 task 6 (docs/04 §9): terms, privacy and the seller agreement. Draft text, marked for
// legal review [تأیید شود با مشاور]; the owner replaces it in fa.json after the review.

const isDoc = (d: string): d is Doc => (DOCS as readonly string[]).includes(d);

export const dynamicParams = false;
export function generateStaticParams() {
  return DOCS.map((doc) => ({ doc }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ doc: string }>;
}): Promise<Metadata> {
  const { doc } = await params;
  return isDoc(doc) ? { title: fa.legal[doc].title } : {};
}

export default async function LegalPage({ params }: { params: Promise<{ doc: string }> }) {
  const { doc } = await params;
  if (!isDoc(doc)) notFound();
  const page = fa.legal[doc];
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-5 p-6 leading-8" data-testid="legal-page">
      <h1 className="text-2xl font-bold">{page.title}</h1>
      <p
        className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
        data-testid="legal-draft"
      >
        {t('legal.draft')}
      </p>
      {Object.entries(page.sections).map(([key, s]) => (
        <section key={key} className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold">{s.title}</h2>
          <p className="text-gray-800">{s.body}</p>
        </section>
      ))}
      <LegalLinks current={doc} />
    </main>
  );
}
