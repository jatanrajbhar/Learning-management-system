'use client';

import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogTrigger,
  Field,
  Input,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import { PERMISSION_KEYS, PERMISSIONS, type Permission } from '@codeforge/validation';
import { useState } from 'react';
import { useAdmin } from '@/components/admin-context';
import { PageTitle } from '@/components/admin-shell';
import {
  ConfirmButton,
  FormError,
  LoadError,
  Loading,
  SecretValue,
  serverFieldErrors,
  StatusBadge,
} from '@/components/common';
import { fmtDate } from '@/lib/can';
import { useAction, useApi } from '@/lib/query';

interface StaffRow {
  id: string;
  email: string;
  fullName: string;
  role: { id: string; name: string };
  status: 'ACTIVE' | 'DISABLED';
  twoFactorEnabled: boolean;
  recoveryCodesRemaining: number | null;
  lastLoginAt: string | null;
}
interface RoleRow {
  id: string;
  name: string;
  description: string | null;
  permissions: string[];
  isSystem: boolean;
  memberCount: number;
}

export default function UsersPage() {
  return (
    <>
      <PageTitle eyebrow="Administration" title="Staff and roles">
        Every staff account belongs to one role. A role is a list of permissions; the server checks
        them on every request.
      </PageTitle>
      <Tabs defaultValue="staff">
        <TabsList>
          <TabsTrigger value="staff">Staff</TabsTrigger>
          <TabsTrigger value="roles">Roles</TabsTrigger>
        </TabsList>
        <TabsContent value="staff">
          <StaffTab />
        </TabsContent>
        <TabsContent value="roles">
          <RolesTab />
        </TabsContent>
      </Tabs>
    </>
  );
}

// ---------------------------------------------------------------------------

function StaffTab() {
  const me = useAdmin();
  const staff = useApi<{ admins: StaffRow[] }>('/admin/users');
  const roles = useApi<{ roles: RoleRow[] }>('/admin/roles');
  const [secret, setSecret] = useState<{ title: string; value: string } | null>(null);

  const resetPassword = useAction(
    (id: string) =>
      api<{ temporaryPassword: string }>(`/admin/users/${id}/reset-password`, { body: {} }),
    {
      invalidate: ['/admin/users'],
    },
  );
  const resetTwoFactor = useAction(
    (id: string) => api(`/admin/users/${id}/reset-two-factor`, { body: {} }),
    {
      invalidate: ['/admin/users'],
      success: 'Two-factor reset. They will set it up again at their next sign-in.',
    },
  );

  if (staff.isLoading || roles.isLoading) return <Loading />;
  if (staff.error) return <LoadError error={staff.error} />;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <AddStaffDialog
          roles={roles.data?.roles ?? []}
          onCreated={(name, value) => setSecret({ title: `One-time password for ${name}`, value })}
        />
      </div>
      {secret ? (
        <Alert tone="success" title={secret.title}>
          <div className="flex flex-col gap-3 pt-1">
            <SecretValue value={secret.value} />
            <p>
              Shown once. Give it to them in person or by phone, not by email. They will set up
              two-factor authentication at their first sign-in.
            </p>
            <Button
              size="sm"
              variant="ghost"
              className="self-start"
              onClick={() => setSecret(null)}
            >
              Done
            </Button>
          </div>
        </Alert>
      ) : null}
      <Table label="Staff" density="compact">
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Role</TableHead>
            <TableHead>Two-factor</TableHead>
            <TableHead>Last sign-in</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {staff.data!.admins.map((a) => (
            <TableRow key={a.id}>
              <TableCell>
                {a.fullName}
                {a.id === me.id ? <Badge className="ml-2">You</Badge> : null}
                <span className="block text-xs text-ink-subtle">{a.email}</span>
              </TableCell>
              <TableCell className="text-sm">{a.role.name}</TableCell>
              <TableCell className="text-sm">
                {a.twoFactorEnabled
                  ? `On · ${a.recoveryCodesRemaining} recovery codes left`
                  : 'Not set up'}
              </TableCell>
              <TableCell className="text-sm">{fmtDate(a.lastLoginAt)}</TableCell>
              <TableCell>
                <StatusBadge status={a.status} />
              </TableCell>
              <TableCell className="text-right">
                <span className="inline-flex flex-wrap justify-end gap-1">
                  <EditStaffDialog
                    staff={a}
                    roles={roles.data?.roles ?? []}
                    self={a.id === me.id}
                  />
                  <ConfirmButton
                    label="Reset password"
                    variant="ghost"
                    title={`Reset the password for ${a.fullName}?`}
                    description="A new one-time password is shown to you once, and they are signed out everywhere."
                    confirmLabel="Reset password"
                    onConfirm={async () => {
                      const res = await resetPassword.mutateAsync(a.id);
                      setSecret({
                        title: `New one-time password for ${a.fullName}`,
                        value: res.temporaryPassword,
                      });
                    }}
                  />
                  {a.twoFactorEnabled && a.id !== me.id ? (
                    <ConfirmButton
                      label="Reset two-factor"
                      variant="ghost"
                      title={`Reset two-factor for ${a.fullName}?`}
                      description="Use this if they have lost their phone. They are signed out and set up a new authenticator at their next sign-in."
                      confirmLabel="Reset two-factor"
                      onConfirm={() => resetTwoFactor.mutateAsync(a.id)}
                    />
                  ) : null}
                </span>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function AddStaffDialog({
  roles,
  onCreated,
}: {
  roles: RoleRow[];
  onCreated: (name: string, password: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [roleId, setRoleId] = useState('');
  const [errors, setErrors] = useState<{ message: string | null; fields: Record<string, string> }>({
    message: null,
    fields: {},
  });
  const create = useAction(
    () => api<{ temporaryPassword: string }>('/admin/users', { body: { fullName, email, roleId } }),
    {
      invalidate: ['/admin/users', '/admin/roles'],
      success: 'Staff account created.',
      silentError: true,
    },
  );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>Add staff</Button>
      </DialogTrigger>
      <DialogContent title="Add a staff account" size="md">
        <form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setErrors({ message: null, fields: {} });
            try {
              const res = await create.mutateAsync(undefined);
              onCreated(fullName, res.temporaryPassword);
              setOpen(false);
              setFullName('');
              setEmail('');
            } catch (error) {
              setErrors(serverFieldErrors(error));
            }
          }}
        >
          <FormError message={errors.message} />
          <Field label="Full name" error={errors.fields.fullName}>
            <Input value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </Field>
          <Field label="Email" error={errors.fields.email}>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Role" error={errors.fields.roleId}>
            <Select
              value={roleId || undefined}
              onValueChange={setRoleId}
              placeholder="Choose a role"
              options={roles.map((r) => ({ value: r.id, label: r.name }))}
            />
          </Field>
          <p className="text-sm text-ink-subtle">
            A one-time password is shown after creating the account.
          </p>
          <Button type="submit" loading={create.isPending} className="self-start">
            Create account
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditStaffDialog({
  staff,
  roles,
  self,
}: {
  staff: StaffRow;
  roles: RoleRow[];
  self: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState(staff.fullName);
  const [roleId, setRoleId] = useState(staff.role.id);
  const [active, setActive] = useState(staff.status === 'ACTIVE');
  const [errors, setErrors] = useState<{ message: string | null; fields: Record<string, string> }>({
    message: null,
    fields: {},
  });
  const save = useAction(
    () =>
      api(`/admin/users/${staff.id}`, {
        method: 'PATCH',
        body: { fullName, roleId, status: active ? 'ACTIVE' : 'DISABLED' },
      }),
    {
      invalidate: ['/admin/users', '/admin/roles'],
      success: 'Staff account saved.',
      silentError: true,
    },
  );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost">
          Edit
        </Button>
      </DialogTrigger>
      <DialogContent title={`Edit ${staff.fullName}`} size="md">
        <form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setErrors({ message: null, fields: {} });
            try {
              await save.mutateAsync(undefined);
              setOpen(false);
            } catch (error) {
              setErrors(serverFieldErrors(error));
            }
          }}
        >
          <FormError message={errors.message} />
          <Field label="Full name" error={errors.fields.fullName}>
            <Input value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </Field>
          <Field
            label="Role"
            hint={
              self
                ? 'Another Super Admin must change your role.'
                : 'Changing the role signs them out.'
            }
          >
            <Select
              value={roleId}
              onValueChange={setRoleId}
              disabled={self}
              options={roles.map((r) => ({ value: r.id, label: r.name }))}
            />
          </Field>
          <Checkbox
            label="Account active"
            description={
              self ? 'You cannot disable your own account.' : 'Disabling signs them out everywhere.'
            }
            checked={active}
            disabled={self}
            onCheckedChange={(v) => setActive(v === true)}
          />
          <Button type="submit" loading={save.isPending} className="self-start">
            Save
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------

const AREAS: { label: string; keys: Permission[] }[] = [
  {
    label: 'Courses',
    keys: [
      'courses.read',
      'courses.write',
      'quizzes.write',
      'faculty.write',
      'coupons.read',
      'coupons.write',
    ],
  },
  {
    label: 'Public site',
    keys: ['content.write', 'legal.publish', 'enquiries.read', 'enquiries.write'],
  },
  {
    label: 'Students and payments',
    keys: [
      'students.read',
      'students.write',
      'doubts.read',
      'doubts.write',
      'feedback.read',
      'feedback.write',
      'payments.read',
      'payments.refund',
      'analytics.read',
    ],
  },
  { label: 'Live classes', keys: ['live.host', 'live.moderate'] },
  { label: 'Administration', keys: ['settings.write', 'admins.manage', 'audit.read'] },
];

function RolesTab() {
  const roles = useApi<{ roles: RoleRow[] }>('/admin/roles');
  const remove = useAction((id: string) => api(`/admin/roles/${id}`, { method: 'DELETE' }), {
    invalidate: ['/admin/roles'],
    success: 'Role deleted.',
  });
  if (roles.isLoading) return <Loading />;
  if (roles.error) return <LoadError error={roles.error} />;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <RoleDialog trigger={<Button>New role</Button>} />
      </div>
      <ul className="flex flex-col border-t border-rule">
        {roles.data!.roles.map((r) => (
          <li
            key={r.id}
            className="flex flex-col gap-2 border-b border-rule py-4 md:flex-row md:items-start md:justify-between"
          >
            <div className="flex min-w-0 flex-col gap-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{r.name}</span>
                {r.isSystem ? <Badge>Built-in</Badge> : null}
                <span className="text-sm text-ink-subtle">
                  {r.memberCount} member{r.memberCount === 1 ? '' : 's'}
                </span>
              </span>
              {r.description ? (
                <span className="text-sm text-ink-muted">{r.description}</span>
              ) : null}
              <span className="text-xs text-ink-subtle">
                {r.permissions.includes('*')
                  ? 'Every permission'
                  : r.permissions.map((p) => PERMISSIONS[p as Permission] ?? p).join(' · ') ||
                    'No permissions'}
              </span>
            </div>
            <span className="flex shrink-0 gap-1">
              {!r.permissions.includes('*') ? (
                <RoleDialog
                  role={r}
                  trigger={
                    <Button size="sm" variant="ghost">
                      Edit
                    </Button>
                  }
                />
              ) : null}
              {!r.isSystem ? (
                <ConfirmButton
                  label="Delete"
                  variant="ghost"
                  title={`Delete the ${r.name} role?`}
                  description="Only roles with no staff can be deleted."
                  confirmLabel="Delete role"
                  disabled={r.memberCount > 0}
                  onConfirm={() => remove.mutateAsync(r.id)}
                />
              ) : null}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RoleDialog({ role, trigger }: { role?: RoleRow; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(role?.name ?? '');
  const [description, setDescription] = useState(role?.description ?? '');
  const [permissions, setPermissions] = useState<string[]>(
    role?.permissions.filter((p) => (PERMISSION_KEYS as readonly string[]).includes(p)) ?? [],
  );
  const [errors, setErrors] = useState<{ message: string | null; fields: Record<string, string> }>({
    message: null,
    fields: {},
  });
  const save = useAction(
    () =>
      role
        ? api(`/admin/roles/${role.id}`, {
            method: 'PATCH',
            body: { name, description, permissions },
          })
        : api('/admin/roles', { body: { name, description, permissions } }),
    {
      invalidate: ['/admin/roles'],
      success: 'Role saved. Staff with this role get the change at their next request.',
      silentError: true,
    },
  );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent title={role ? `Edit ${role.name}` : 'New role'} size="lg">
        <form
          className="flex flex-col gap-5"
          onSubmit={async (e) => {
            e.preventDefault();
            setErrors({ message: null, fields: {} });
            try {
              await save.mutateAsync(undefined);
              setOpen(false);
            } catch (error) {
              setErrors(serverFieldErrors(error));
            }
          }}
        >
          <FormError message={errors.message} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" error={errors.fields.name}>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={role?.isSystem}
              />
            </Field>
            <Field label="Description">
              <Input value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
          </div>
          {AREAS.map((area) => (
            <fieldset key={area.label} className="flex flex-col gap-2 border-t border-rule pt-3">
              <legend className="eyebrow pr-2">{area.label}</legend>
              {area.keys.map((key) => (
                <Checkbox
                  key={key}
                  label={PERMISSIONS[key]}
                  checked={permissions.includes(key)}
                  onCheckedChange={(v) =>
                    setPermissions((ps) =>
                      v === true ? [...ps, key] : ps.filter((p) => p !== key),
                    )
                  }
                />
              ))}
            </fieldset>
          ))}
          <Button type="submit" loading={save.isPending} className="self-start">
            Save role
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
