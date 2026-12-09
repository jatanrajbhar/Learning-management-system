'use client';

import { Badge, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@codeforge/ui';
import Link from 'next/link';
import { PageTitle } from '@/components/admin-shell';
import { LoadError, Loading } from '@/components/common';
import { fmtDay } from '@/lib/can';
import { useApi } from '@/lib/query';

interface LegalRow {
  id: string;
  slug: string;
  title: string;
  versionCount: number;
  published: { version: number; isDraft: boolean; publishedAt: string } | null;
  pendingDraft: { version: number; createdAt: string } | null;
  showsDraftNotice: boolean;
}

export default function LegalAdminPage() {
  const { data, error, isLoading } = useApi<{ documents: LegalRow[] }>('/admin/legal');
  return (
    <>
      <PageTitle eyebrow="Public site" title="Legal pages">
        Each change is a new version. Published versions are kept as records and never edited. Until
        a version is marked as reviewed by legal counsel, the page shows “DRAFT — to be reviewed by
        legal counsel”.
      </PageTitle>
      {isLoading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : (
        <Table label="Legal pages" density="compact">
          <TableHeader>
            <TableRow>
              <TableHead>Page</TableHead>
              <TableHead>Visitors see</TableHead>
              <TableHead>Notice</TableHead>
              <TableHead>Unpublished draft</TableHead>
              <TableHead numeric>Versions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data!.documents.map((d) => (
              <TableRow key={d.id}>
                <TableCell>
                  <Link
                    href={`/content/legal/${d.slug}`}
                    className="font-medium text-primary hover:underline"
                  >
                    {d.title}
                  </Link>
                </TableCell>
                <TableCell className="text-sm">
                  {d.published
                    ? `Version ${d.published.version}, published ${fmtDay(d.published.publishedAt)}`
                    : 'The first draft (nothing published yet)'}
                </TableCell>
                <TableCell>
                  {d.showsDraftNotice ? (
                    <Badge tone="warning">Draft notice</Badge>
                  ) : (
                    <Badge tone="success">Reviewed</Badge>
                  )}
                </TableCell>
                <TableCell className="text-sm">
                  {d.pendingDraft ? `Version ${d.pendingDraft.version}` : '—'}
                </TableCell>
                <TableCell numeric>{d.versionCount}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}
