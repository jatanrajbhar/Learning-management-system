'use client';

import { Button, Field, Input } from '@codeforge/ui';
import { certificateLookupSchema } from '@codeforge/validation';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

export function VerifyForm({ initial = '' }: { initial?: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = certificateLookupSchema.safeParse(value);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Enter the certificate number.');
      return;
    }
    setError(null);
    setBusy(true);
    router.push(`/verify/${encodeURIComponent(parsed.data)}`);
  }

  return (
    <form onSubmit={submit} noValidate className="flex max-w-md flex-col gap-4">
      <Field
        label="Certificate number"
        hint="Printed on the certificate, for example CFA-2026-000123."
        error={error ?? undefined}
      >
        <Input
          mono
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoComplete="off"
          autoCapitalize="characters"
        />
      </Field>
      <Button type="submit" loading={busy} className="self-start">
        Check certificate
      </Button>
    </form>
  );
}
