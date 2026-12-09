'use client';

import { Button, cn } from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import { LogOut } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

export function SignOutButton({ className }: { className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="ghost"
      size="sm"
      loading={busy}
      className={cn('gap-2 text-ink-muted', className)}
      onClick={async () => {
        setBusy(true);
        await api('/auth/logout', { body: {} }).catch(() => undefined);
        router.replace('/login?signed-out=1');
        router.refresh();
      }}
    >
      {busy ? null : <LogOut size={16} strokeWidth={1.5} aria-hidden />}
      Sign out
    </Button>
  );
}
