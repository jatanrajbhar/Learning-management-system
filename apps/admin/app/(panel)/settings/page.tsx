'use client';

import { Alert, Button, Checkbox, Field, Input, Select, Textarea } from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import { GST_STATES, settingsSchema, type SettingsData } from '@codeforge/validation';
import { useState } from 'react';
import { Controller, useForm, type Path } from 'react-hook-form';
import { PageTitle, Panel } from '@/components/admin-shell';
import { FormError, LoadError, Loading, serverFieldErrors } from '@/components/common';
import { fmtDate } from '@/lib/can';
import { useAction, useApi } from '@/lib/query';

interface SettingsResponse {
  updatedAt: string | null;
  isPlaceholder: boolean;
  values: SettingsData;
}

/** The form keeps numbers and the allow-list as text; the shared schema checks them on submit. */
type FormValues = Omit<SettingsData, 'gst' | 'security' | 'chat'> & {
  gst: { sacCode: string; ratePercent: string };
  security: { adminIpAllowList: string };
  chat: { blockedWords: string };
};

const lines = (text: string) =>
  text
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);

const STATE_OPTIONS = GST_STATES.map((s) => ({ value: s.code, label: `${s.code} — ${s.name}` }));
const SPEED_OPTIONS = ['1', '1.25', '1.5', '1.75', '2'].map((v) => ({ value: v, label: `${v}×` }));
const SESSION_OPTIONS = ['1', '2', '3', '4', '5'].map((v) => ({ value: v, label: v }));

function toForm(v: SettingsData): FormValues {
  return {
    ...v,
    gst: { sacCode: v.gst.sacCode, ratePercent: String(v.gst.rateBps / 100) },
    security: { adminIpAllowList: v.security.adminIpAllowList.join('\n') },
    chat: { blockedWords: v.chat.blockedWords.join('\n') },
  };
}

function toBody(f: FormValues) {
  return {
    ...f,
    gst: { sacCode: f.gst.sacCode, rateBps: Math.round(Number(f.gst.ratePercent) * 100) },
    security: { adminIpAllowList: lines(f.security.adminIpAllowList) },
    chat: { blockedWords: lines(f.chat.blockedWords) },
  };
}

/** Error paths from the schema/API → form field names. */
function fieldName(path: string): Path<FormValues> {
  if (path === 'gst.rateBps') return 'gst.ratePercent';
  if (path.startsWith('security.adminIpAllowList')) return 'security.adminIpAllowList';
  if (path.startsWith('chat.blockedWords')) return 'chat.blockedWords';
  return path as Path<FormValues>;
}

export default function SettingsPage() {
  const { data, error, isLoading } = useApi<SettingsResponse>('/admin/settings');
  if (isLoading) return <Loading />;
  if (error || !data) return <LoadError error={error} />;
  return <SettingsForm key={data.updatedAt ?? 'new'} data={data} />;
}

function SettingsForm({ data }: { data: SettingsResponse }) {
  const [formError, setFormError] = useState<string | null>(null);
  const save = useAction(
    (body: ReturnType<typeof toBody>) => api('/admin/settings', { method: 'PUT', body }),
    {
      invalidate: ['/admin/settings'],
      success: 'Settings saved. They apply from the next request.',
      silentError: true,
    },
  );
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<FormValues>({ defaultValues: toForm(data.values) });

  const err = (path: string) => {
    let node: unknown = errors;
    for (const part of path.split('.'))
      node = (node as Record<string, unknown> | undefined)?.[part];
    return (node as { message?: string } | undefined)?.message;
  };

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const body = toBody(values);
    const parsed = settingsSchema.safeParse(body);
    if (!parsed.success) {
      for (const issue of parsed.error.issues)
        setError(fieldName(issue.path.join('.')), { message: issue.message });
      setFormError('Some fields need attention.');
      return;
    }
    try {
      await save.mutateAsync(body);
    } catch (error) {
      const { message, fields } = serverFieldErrors(error);
      for (const [k, v] of Object.entries(fields)) setError(fieldName(k), { message: v });
      setFormError(message);
    }
  });

  return (
    <>
      <PageTitle eyebrow="Administration" title="Settings">
        Company details printed on invoices and certificates, and the rules the platform enforces.
        {data.updatedAt ? ` Last changed ${fmtDate(data.updatedAt)}.` : ''}
      </PageTitle>
      {data.isPlaceholder ? (
        <Alert tone="warning" title="Company details are placeholders" className="mb-6">
          Invoices show placeholder text until the legal name, address and GSTIN are entered and
          saved here.
        </Alert>
      ) : null}
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-10">
        <FormError message={formError} />

        <Panel
          title="01 — Company"
          description="As registered for GST. Printed on every tax invoice."
        >
          <div className="grid max-w-3xl gap-4 md:grid-cols-2">
            <Field label="Legal name" error={err('company.legalName')} className="md:col-span-2">
              <Input {...register('company.legalName')} />
            </Field>
            <Field
              label="Registered address"
              error={err('company.address')}
              className="md:col-span-2"
            >
              <Textarea rows={3} {...register('company.address')} />
            </Field>
            <Field label="GSTIN" hint="Leave empty until registered." error={err('company.gstin')}>
              <Input
                mono
                maxLength={15}
                {...register('company.gstin', {
                  setValueAs: (v: string) => v.trim().toUpperCase(),
                })}
              />
            </Field>
            <Field
              label="State of registration"
              hint="Decides CGST + SGST or IGST on invoices."
              error={err('company.stateCode')}
            >
              <Controller
                control={control}
                name="company.stateCode"
                render={({ field }) => (
                  <Select
                    value={field.value || undefined}
                    onValueChange={field.onChange}
                    placeholder="Choose a state"
                    options={STATE_OPTIONS}
                  />
                )}
              />
            </Field>
          </div>
        </Panel>

        <Panel
          title="02 — Grievance officer"
          description="Named on the Grievance Redressal page, as the IT Rules require."
        >
          <div className="grid max-w-3xl gap-4 md:grid-cols-3">
            <Field label="Name" error={err('grievanceOfficer.name')}>
              <Input {...register('grievanceOfficer.name')} />
            </Field>
            <Field label="Email" error={err('grievanceOfficer.email')}>
              <Input type="email" {...register('grievanceOfficer.email')} />
            </Field>
            <Field label="Phone" error={err('grievanceOfficer.phone')}>
              <Input type="tel" {...register('grievanceOfficer.phone')} />
            </Field>
          </div>
        </Panel>

        <Panel
          title="03 — GST on courses"
          description="Applies to new orders only. Issued invoices keep the rate they were issued at."
        >
          <div className="grid max-w-xl gap-4 md:grid-cols-2">
            <Field
              label="SAC code"
              hint="999293 — commercial training and coaching."
              error={err('gst.sacCode')}
            >
              <Input mono inputMode="numeric" maxLength={6} {...register('gst.sacCode')} />
            </Field>
            <Field label="Rate (%)" error={err('gst.ratePercent')}>
              <Input mono inputMode="decimal" {...register('gst.ratePercent')} />
            </Field>
          </div>
        </Panel>

        <Panel title="04 — Learning rules">
          <div className="grid max-w-3xl gap-4 md:grid-cols-3">
            <Field
              label="Failed quiz attempts before re-watch"
              hint="The student must watch the video again after this many failures."
              error={err('quiz.failuresBeforeRewatch')}
            >
              <Input
                mono
                inputMode="numeric"
                {...register('quiz.failuresBeforeRewatch', { valueAsNumber: true })}
              />
            </Field>
            <Field label="Highest playback speed" error={err('playback.maxSpeed')}>
              <Controller
                control={control}
                name="playback.maxSpeed"
                render={({ field }) => (
                  <Select
                    value={String(field.value)}
                    onValueChange={(v) => field.onChange(Number(v))}
                    options={SPEED_OPTIONS}
                  />
                )}
              />
            </Field>
            <Field
              label="Devices signed in at once"
              hint="Per student. The oldest session is signed out."
              error={err('auth.maxActiveSessions')}
            >
              <Controller
                control={control}
                name="auth.maxActiveSessions"
                render={({ field }) => (
                  <Select
                    value={String(field.value)}
                    onValueChange={(v) => field.onChange(Number(v))}
                    options={SESSION_OPTIONS}
                  />
                )}
              />
            </Field>
          </div>
          <Controller
            control={control}
            name="playback.pauseOnHiddenTab"
            render={({ field }) => (
              <Checkbox
                label="Pause the video when the student switches tab"
                description="Watched time is only counted while the video is visible either way."
                checked={field.value}
                onCheckedChange={(v) => field.onChange(v === true)}
              />
            )}
          />
        </Panel>

        <Panel title="05 — Certificates">
          <div className="grid max-w-3xl gap-4 md:grid-cols-2">
            <Field label="Signatory name" error={err('certificate.signatoryName')}>
              <Input {...register('certificate.signatoryName')} />
            </Field>
            <Field
              label="Signatory title"
              hint="For example, Director, Webwright Academy."
              error={err('certificate.signatoryTitle')}
            >
              <Input {...register('certificate.signatoryTitle')} />
            </Field>
          </div>
        </Panel>

        <Panel
          title="06 — Live chat"
          description="Whole words masked in live-class chat, in addition to a built-in list of common English and Hindi abuse."
        >
          <Field
            label="Extra words to mask"
            hint="One per line. Matching ignores case; only whole words are masked."
            error={err('chat.blockedWords')}
            className="max-w-xl"
          >
            <Textarea rows={4} className="font-mono text-sm" {...register('chat.blockedWords')} />
          </Field>
        </Panel>

        <Panel
          title="07 — Admin panel access"
          description="Only these addresses can reach the admin panel. Leave empty to allow any address (two-factor still applies)."
        >
          <Field
            label="Allowed IP addresses"
            hint="One per line: a single address (203.0.113.7) or a range (203.0.113.0/24)."
            error={err('security.adminIpAllowList')}
            className="max-w-xl"
          >
            <Textarea
              rows={5}
              className="font-mono text-sm"
              {...register('security.adminIpAllowList')}
            />
          </Field>
        </Panel>

        <div className="sticky bottom-0 -mx-4 flex items-center gap-3 border-t border-rule bg-canvas px-4 py-3 md:-mx-8 md:px-8">
          <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
            Save settings
          </Button>
          {isDirty ? <span className="text-sm text-ink-subtle">Unsaved changes.</span> : null}
        </div>
      </form>
    </>
  );
}
