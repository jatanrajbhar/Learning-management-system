'use client';

import {
  Alert,
  Badge,
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@codeforge/ui';
import { api, ApiRequestError } from '@codeforge/ui/api';
import { useState } from 'react';

export interface SessionRow {
  id: string;
  device: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}

const when = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});

export function SessionList({ initial }: { initial: SessionRow[] }) {
  const [rows, setRows] = useState(initial);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const others = rows.filter((r) => !r.current).length;

  async function signOutOthers() {
    setBusy(true);
    try {
      const res = await api<{ signedOut: number }>('/auth/sessions/sign-out-others', { body: {} });
      setRows((r) => r.filter((row) => row.current));
      setMessage({
        tone: 'success',
        text: `Signed out of ${res.signedOut} other ${res.signedOut === 1 ? 'device' : 'devices'}.`,
      });
    } catch (error) {
      setMessage({
        tone: 'error',
        text: error instanceof ApiRequestError ? error.body.message : 'Please try again.',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      <Table label="Signed-in devices">
        <TableHeader>
          <TableRow>
            <TableHead>Device</TableHead>
            <TableHead>IP address</TableHead>
            <TableHead>Signed in</TableHead>
            <TableHead>Last active</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              <TableCell>
                <span className="flex flex-wrap items-center gap-2">
                  {row.device ?? 'Unknown device'}
                  {row.current ? <Badge tone="primary">This device</Badge> : null}
                </span>
              </TableCell>
              <TableCell className="figures">{row.ipAddress ?? '—'}</TableCell>
              <TableCell>{when.format(new Date(row.createdAt))}</TableCell>
              <TableCell>{when.format(new Date(row.lastSeenAt))}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Button
        variant="secondary"
        className="self-start"
        disabled={others === 0}
        loading={busy}
        onClick={signOutOthers}
      >
        Sign out of all other devices
      </Button>
    </div>
  );
}
