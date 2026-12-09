'use client';

import { cn } from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

export function AdminSignOut({ className }: { className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      className={cn(
        'self-start text-sm text-primary underline underline-offset-4 disabled:opacity-50',
        className,
      )}
      onClick={async () => {
        setBusy(true);
        await api('/admin/auth/logout', { body: {} }).catch(() => undefined);
        router.replace('/login?signed-out=1');
        router.refresh();
      }}
    >
      {busy ? 'Signing out…' : 'Sign out'}
    </button>
  );
}
