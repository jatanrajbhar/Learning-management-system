import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { AppShell } from '@/components/app-shell';
import { getCurrentStudent } from '@/lib/server-api';

/** Everything under (app) requires a signed-in student; the check runs on the server. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const current = await getCurrentStudent();
  // A cookie was present (proxy.ts let the request through) but the session is no longer valid.
  if (!current) redirect('/login?expired=1');

  return (
    <AppShell user={{ fullName: current.user.fullName, email: current.user.email }}>
      {children}
    </AppShell>
  );
}
