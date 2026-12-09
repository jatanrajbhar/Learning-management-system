import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { AdminProvider } from '@/components/admin-context';
import { AdminShell } from '@/components/admin-shell';
import { QueryProvider } from '@/lib/query';
import { getCurrentAdmin, stepPath } from '@/lib/server-api';

/** Every admin page requires a session with two-factor complete — checked on the server. */
export default async function PanelLayout({ children }: { children: ReactNode }) {
  const current = await getCurrentAdmin();
  if (!current) redirect('/login?expired=1');
  if (current.mfa !== 'complete') redirect(stepPath(current.mfa));

  return (
    <AdminProvider admin={current.admin}>
      <QueryProvider>
        <AdminShell>{children}</AdminShell>
      </QueryProvider>
    </AdminProvider>
  );
}
