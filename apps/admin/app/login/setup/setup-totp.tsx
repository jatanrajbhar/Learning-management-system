'use client';

import { Alert, Button, Checkbox, Field, Input } from '@codeforge/ui';
import { api, ApiRequestError, applyServerErrors } from '@codeforge/ui/api';
import { adminTotpEnrolSchema } from '@codeforge/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';

type Setup = { secret: string; otpauthUrl: string; qrSvg: string };

export function SetupTotp() {
  const router = useRouter();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  useEffect(() => {
    api<{ secret: string; otpauthUrl: string }>('/admin/auth/totp/setup')
      .then(async (data) => {
        const qrSvg = await QRCode.toString(data.otpauthUrl, {
          type: 'svg',
          margin: 0,
          errorCorrectionLevel: 'M',
          color: { dark: '#1c2025', light: '#ffffff' },
        });
        setSetup({ ...data, qrSvg });
      })
      .catch((error: unknown) => {
        if (error instanceof ApiRequestError && error.status === 401)
          router.replace('/login?expired=1');
        else setLoadError('Could not start two-factor setup. Reload the page to try again.');
      });
  }, [router]);

  if (recoveryCodes) return <RecoveryCodes codes={recoveryCodes} />;
  if (loadError) return <Alert tone="error">{loadError}</Alert>;
  if (!setup)
    return (
      <p className="text-ink-muted" role="status">
        Preparing your setup code…
      </p>
    );

  return (
    <ol className="flex flex-col gap-8">
      <li className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">1. Scan this code with your authenticator app</h2>
        <div
          className="size-44 rounded-sm border border-rule bg-white p-3"
          role="img"
          aria-label="QR code for setting up two-factor authentication"
          dangerouslySetInnerHTML={{ __html: setup.qrSvg }}
        />
        <p className="text-sm text-ink-muted">Cannot scan it? Enter this key in the app instead:</p>
        <p className="figures select-all break-all rounded-xs bg-sunken px-3 py-2 text-sm">
          {setup.secret.match(/.{1,4}/g)?.join(' ')}
        </p>
      </li>
      <li className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">2. Enter the 6-digit code the app shows</h2>
        <ConfirmCode onDone={setRecoveryCodes} />
      </li>
    </ol>
  );
}

function ConfirmCode({ onDone }: { onDone: (codes: string[]) => void }) {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    resetField,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof adminTotpEnrolSchema>>({
    resolver: zodResolver(adminTotpEnrolSchema),
    defaultValues: { code: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const res = await api<{ recoveryCodes: string[] }>('/admin/auth/totp/enrol', {
        body: values,
      });
      onDone(res.recoveryCodes);
    } catch (error) {
      resetField('code');
      setFormError(applyServerErrors(error, setError, ['code']));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {formError ? <Alert tone="error">{formError}</Alert> : null}
      <Field label="Authentication code" error={errors.code?.message}>
        <Input
          mono
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          className="max-w-48 text-lg tracking-[0.2em]"
          {...register('code')}
        />
      </Field>
      <Button type="submit" loading={isSubmitting} className="self-start">
        Confirm and continue
      </Button>
    </form>
  );
}

function RecoveryCodes({ codes }: { codes: string[] }) {
  const router = useRouter();
  const [saved, setSaved] = useState(false);

  function download() {
    const text = [
      'Webwright Academy — admin recovery codes',
      `Generated ${new Date().toISOString()}`,
      'Each code can be used once if you lose access to your authenticator app.',
      '',
      ...codes,
    ].join('\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'codeforge-admin-recovery-codes.txt';
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-col gap-5">
      <Alert tone="success" title="Two-factor authentication is on">
        Save these recovery codes now. They are shown only once. Each one lets you sign in once if
        you lose your phone.
      </Alert>
      <ol className="figures grid grid-cols-2 gap-x-6 gap-y-2 rounded-sm border border-rule bg-surface p-4 text-sm">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" onClick={download}>
          Download as text file
        </Button>
        <Button
          variant="secondary"
          onClick={() => void navigator.clipboard?.writeText(codes.join('\n'))}
        >
          Copy
        </Button>
      </div>
      <Checkbox
        label="I have saved my recovery codes somewhere safe"
        checked={saved}
        onCheckedChange={(v) => setSaved(v === true)}
      />
      <Button
        disabled={!saved}
        onClick={() => {
          router.replace('/');
          router.refresh();
        }}
        className="self-start"
      >
        Continue to the admin panel
      </Button>
    </div>
  );
}
