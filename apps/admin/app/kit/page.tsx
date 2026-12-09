import { KitShowcase } from '@codeforge/ui/showcase';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

export const metadata: Metadata = { title: 'Component specimen' };

export default function KitPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <KitShowcase surface="admin" />;
}
