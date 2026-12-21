import { redirect } from 'next/navigation';

/** ADR 0075: the APINEX pool page became the provider accounts page. */
export default function Page(): never {
  redirect('/admin/ai-accounts');
}
