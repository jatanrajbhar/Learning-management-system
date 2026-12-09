'use client';

import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogTrigger,
  EmptyState,
  Field,
  Input,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import { couponInputSchema, type CouponInput } from '@codeforge/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useCan } from '@/components/admin-context';
import { PageTitle } from '@/components/admin-shell';
import {
  ConfirmButton,
  FormError,
  LoadError,
  Loading,
  serverFieldErrors,
  StatusBadge,
} from '@/components/common';
import { fmtDay, rupees } from '@/lib/can';
import { useAction, useApi } from '@/lib/query';

interface Coupon {
  id: string;
  code: string;
  description: string | null;
  type: 'PERCENT' | 'FLAT';
  value: number;
  maxDiscountPaise: number | null;
  minOrderPaise: number | null;
  validFrom: string | null;
  validUntil: string | null;
  usageLimit: number | null;
  perUserLimit: number;
  firstPurchaseOnly: boolean;
  showOnPricing: boolean;
  appliesToAllCourses: boolean;
  active: boolean;
  courses: { id: string; title: string }[];
  redemptionCount: number;
  totalDiscountPaise: number;
  state: string;
}

const KEY = '/admin/coupons';

const discountLabel = (c: Coupon) =>
  c.type === 'PERCENT'
    ? `${c.value}%${c.maxDiscountPaise ? `, up to ${rupees(c.maxDiscountPaise)}` : ''}`
    : `${rupees(c.value)} off`;

export default function CouponsPage() {
  const canWrite = useCan('coupons.write');
  const { data, error, isLoading } = useApi<{ coupons: Coupon[] }>(KEY);

  return (
    <>
      <PageTitle
        eyebrow="Courses"
        title="Coupons"
        actions={
          <span className="flex flex-wrap gap-2">
            <Button asChild variant="secondary">
              <a href="/api/admin/coupons/redemptions.csv">Export usage CSV</a>
            </Button>
            {canWrite ? <CouponDialog trigger={<Button>New coupon</Button>} /> : null}
          </span>
        }
      >
        A coupon reduces the taxable value; GST is charged on the reduced amount. One coupon per
        order.
      </PageTitle>
      {isLoading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : !data?.coupons.length ? (
        <EmptyState title="No coupons yet" />
      ) : (
        <Table label="Coupons" density="compact">
          <TableHeader>
            <TableRow>
              <TableHead>Code</TableHead>
              <TableHead>Discount</TableHead>
              <TableHead>Applies to</TableHead>
              <TableHead>Valid</TableHead>
              <TableHead numeric>Used</TableHead>
              <TableHead numeric>Given away</TableHead>
              <TableHead>State</TableHead>
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.coupons.map((c) => (
              <TableRow key={c.id}>
                <TableCell>
                  <span className="figures font-medium">{c.code}</span>
                  <span className="flex flex-wrap gap-1 pt-1">
                    {c.showOnPricing ? <Badge tone="accent">On pricing page</Badge> : null}
                    {c.firstPurchaseOnly ? <Badge>First purchase</Badge> : null}
                  </span>
                </TableCell>
                <TableCell>
                  {discountLabel(c)}
                  {c.minOrderPaise ? (
                    <span className="block text-xs text-ink-subtle">
                      Min. order {rupees(c.minOrderPaise)}
                    </span>
                  ) : null}
                </TableCell>
                <TableCell className="text-sm">
                  {c.appliesToAllCourses ? 'All courses' : c.courses.map((x) => x.title).join(', ')}
                </TableCell>
                <TableCell className="text-sm">
                  {c.validFrom || c.validUntil
                    ? `${fmtDay(c.validFrom)} – ${fmtDay(c.validUntil)}`
                    : 'No end date'}
                </TableCell>
                <TableCell numeric>
                  {c.redemptionCount}
                  {c.usageLimit ? ` / ${c.usageLimit}` : ''}
                </TableCell>
                <TableCell numeric>{rupees(c.totalDiscountPaise)}</TableCell>
                <TableCell>
                  <StatusBadge status={c.state} />
                </TableCell>
                <TableCell className="text-right">
                  {canWrite ? <CouponActions coupon={c} /> : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}

function CouponActions({ coupon }: { coupon: Coupon }) {
  const remove = useAction(() => api(`${KEY}/${coupon.id}`, { method: 'DELETE' }), {
    invalidate: [KEY],
    success: 'Coupon deleted.',
  });
  return (
    <span className="inline-flex gap-1">
      <CouponDialog
        coupon={coupon}
        trigger={
          <Button size="sm" variant="ghost">
            Edit
          </Button>
        }
      />
      <ConfirmButton
        label="Delete"
        variant="ghost"
        title={`Delete ${coupon.code}?`}
        description="Only unused coupons can be deleted. A used coupon can be turned off instead."
        confirmLabel="Delete coupon"
        disabled={coupon.redemptionCount > 0}
        onConfirm={() => remove.mutateAsync(undefined)}
      />
    </span>
  );
}

const toLocalInput = (iso: string | null) =>
  iso
    ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16)
    : '';

function CouponDialog({ coupon, trigger }: { coupon?: Coupon; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const courses = useApi<{ courses: { id: string; title: string }[] }>(
    open ? '/admin/courses' : null,
  );
  const save = useAction(
    (values: CouponInput) =>
      coupon
        ? api(`${KEY}/${coupon.id}`, { method: 'PATCH', body: values })
        : api(KEY, { body: values }),
    { invalidate: [KEY], success: coupon ? 'Coupon saved.' : 'Coupon created.', silentError: true },
  );
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CouponInput>({
    // raw: send what was typed; the API converts rupees to paise.
    resolver: zodResolver(couponInputSchema, undefined, { raw: true }),
    defaultValues: coupon
      ? {
          code: coupon.code,
          description: coupon.description ?? '',
          type: coupon.type,
          value: coupon.type === 'FLAT' ? coupon.value / 100 : coupon.value,
          maxDiscountRupees: coupon.maxDiscountPaise ? String(coupon.maxDiscountPaise / 100) : '',
          minOrderRupees: coupon.minOrderPaise ? String(coupon.minOrderPaise / 100) : '',
          validFrom: toLocalInput(coupon.validFrom),
          validUntil: toLocalInput(coupon.validUntil),
          usageLimit: coupon.usageLimit ?? '',
          perUserLimit: coupon.perUserLimit,
          firstPurchaseOnly: coupon.firstPurchaseOnly,
          showOnPricing: coupon.showOnPricing,
          appliesToAllCourses: coupon.appliesToAllCourses,
          courseIds: coupon.courses.map((c) => c.id),
          active: coupon.active,
        }
      : {
          code: '',
          type: 'PERCENT',
          value: '' as unknown as number,
          perUserLimit: 1,
          appliesToAllCourses: true,
          courseIds: [],
          active: true,
        },
  });
  const type = useWatch({ control, name: 'type' });
  const allCourses = useWatch({ control, name: 'appliesToAllCourses' });

  // datetime-local has no timezone: convert the admin's local time to an exact instant.
  const instant = (v: unknown) => (typeof v === 'string' && v ? new Date(v).toISOString() : null);

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await save.mutateAsync({
        ...values,
        validFrom: instant(values.validFrom),
        validUntil: instant(values.validUntil),
      });
      setOpen(false);
    } catch (error) {
      const { message, fields } = serverFieldErrors(error);
      for (const [k, v] of Object.entries(fields)) setError(k as keyof CouponInput, { message: v });
      setFormError(message);
    }
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent title={coupon ? `Edit ${coupon.code}` : 'New coupon'} size="lg">
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <FormError message={formError} />
          {coupon?.redemptionCount ? (
            <p className="text-sm text-ink-subtle">
              This coupon has been used, so its code and type are fixed.
            </p>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Code"
              hint="Letters, digits and hyphens."
              error={errors.code?.message}
              required
            >
              <Input mono autoCapitalize="characters" {...register('code')} />
            </Field>
            <Field label="Type" error={errors.type?.message}>
              <Controller
                control={control}
                name="type"
                render={({ field }) => (
                  <Select
                    options={[
                      { value: 'PERCENT', label: 'Percentage off' },
                      { value: 'FLAT', label: 'Fixed amount off (₹)' },
                    ]}
                    value={field.value}
                    onValueChange={field.onChange}
                  />
                )}
              />
            </Field>
            <Field
              label={type === 'PERCENT' ? 'Percentage' : 'Amount (₹)'}
              error={errors.value?.message}
              required
            >
              <Input mono inputMode="decimal" {...register('value')} />
            </Field>
            {type === 'PERCENT' ? (
              <Field
                label="Maximum discount (₹, optional)"
                error={errors.maxDiscountRupees?.message}
              >
                <Input mono inputMode="decimal" {...register('maxDiscountRupees')} />
              </Field>
            ) : (
              <span />
            )}
            <Field label="Minimum order (₹, optional)" error={errors.minOrderRupees?.message}>
              <Input mono inputMode="decimal" {...register('minOrderRupees')} />
            </Field>
            <Field label="Description (shown with the offer)" error={errors.description?.message}>
              <Input {...register('description')} />
            </Field>
            <Field label="Valid from (optional)" error={errors.validFrom?.message}>
              <Input type="datetime-local" {...register('validFrom')} />
            </Field>
            <Field label="Valid until (optional)" error={errors.validUntil?.message}>
              <Input type="datetime-local" {...register('validUntil')} />
            </Field>
            <Field label="Total uses (optional)" error={errors.usageLimit?.message}>
              <Input mono inputMode="numeric" {...register('usageLimit')} />
            </Field>
            <Field label="Uses per student" error={errors.perUserLimit?.message}>
              <Input mono inputMode="numeric" {...register('perUserLimit')} />
            </Field>
          </div>
          <div className="flex flex-col gap-3">
            {(
              [
                ['appliesToAllCourses', 'Applies to every course'],
                ['firstPurchaseOnly', 'First purchase only'],
                ['showOnPricing', 'Show as an offer on the pricing page'],
                ['active', 'Active'],
              ] as const
            ).map(([name, label]) => (
              <Controller
                key={name}
                control={control}
                name={name}
                render={({ field }) => (
                  <Checkbox
                    label={label}
                    checked={field.value === true}
                    onCheckedChange={(v) => field.onChange(v === true)}
                  />
                )}
              />
            ))}
          </div>
          {!allCourses ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">Courses</legend>
              <Controller
                control={control}
                name="courseIds"
                render={({ field }) => (
                  <>
                    {(courses.data?.courses ?? []).map((c) => (
                      <Checkbox
                        key={c.id}
                        label={c.title}
                        checked={(field.value ?? []).includes(c.id)}
                        onCheckedChange={(v) =>
                          field.onChange(
                            v === true
                              ? [...(field.value ?? []), c.id]
                              : (field.value ?? []).filter((id) => id !== c.id),
                          )
                        }
                      />
                    ))}
                  </>
                )}
              />
              {errors.courseIds?.message ? (
                <p className="text-sm text-error">{errors.courseIds.message}</p>
              ) : null}
            </fieldset>
          ) : null}
          <Button type="submit" loading={isSubmitting} className="self-start">
            {coupon ? 'Save coupon' : 'Create coupon'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
