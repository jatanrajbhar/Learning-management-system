'use client';

import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogTrigger,
  Field,
  Input,
  Markdown,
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
  Textarea,
} from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import Link from 'next/link';
import { use, useState } from 'react';
import { useCan } from '@/components/admin-context';
import { PageTitle, Panel } from '@/components/admin-shell';
import {
  ConfirmButton,
  FormError,
  LoadError,
  Loading,
  serverFieldErrors,
} from '@/components/common';
import { fmtDate } from '@/lib/can';
import { useAction, useApi } from '@/lib/query';

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

interface Version {
  id: string;
  version: number;
  body: string;
  changeSummary: string | null;
  isDraft: boolean;
  effectiveFrom: string | null;
  publishedAt: string | null;
  createdAt: string;
  createdBy: { fullName: string } | null;
}
interface LegalDoc {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  versions: Version[];
}

export default function LegalDocumentAdminPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const path = `/admin/legal/${slug}`;
  const { data: doc, error, isLoading } = useApi<LegalDoc>(path);
  const startDraft = useAction(() => api(`${path}/versions`, { body: {} }), {
    invalidate: ['/admin/legal'],
    success: 'New draft started from the latest version.',
  });

  if (isLoading) return <Loading />;
  if (error || !doc) return <LoadError error={error} />;

  const latest = doc.versions[0];
  const draft = latest && !latest.publishedAt ? latest : null;
  const live = doc.versions.find((v) => v.publishedAt) ?? null;

  return (
    <>
      <PageTitle
        eyebrow={
          <Link href="/content/legal" className="hover:text-ink">
            Legal pages
          </Link>
        }
        title={doc.title}
        actions={
          <>
            <Button asChild variant="ghost">
              <a href={`${SITE}/legal/${doc.slug}`} target="_blank" rel="noreferrer">
                View on site
              </a>
            </Button>
            {!draft ? (
              <Button loading={startDraft.isPending} onClick={() => startDraft.mutate(undefined)}>
                Start a new version
              </Button>
            ) : null}
          </>
        }
      >
        {live
          ? `Visitors see version ${live.version}${live.isDraft ? ', with the draft notice' : ''}.`
          : 'Nothing is published yet: visitors see the first draft, with the draft notice.'}
      </PageTitle>

      <div className="flex flex-col gap-10">
        <MetaForm doc={doc} path={path} />
        {draft ? <DraftEditor key={draft.id} version={draft} /> : null}
        <Panel title="Version history">
          <Table label="Versions" density="compact">
            <TableHeader>
              <TableRow>
                <TableHead>Version</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Change</TableHead>
                <TableHead>Written by</TableHead>
                <TableHead>Published</TableHead>
                <TableHead>
                  <span className="sr-only">View</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {doc.versions.map((v) => (
                <TableRow key={v.id}>
                  <TableCell className="figures">{v.version}</TableCell>
                  <TableCell>
                    {!v.publishedAt ? (
                      <Badge>Unpublished</Badge>
                    ) : v.id === live?.id ? (
                      <Badge tone="success">Live</Badge>
                    ) : (
                      <Badge>Superseded</Badge>
                    )}{' '}
                    {v.publishedAt && v.isDraft ? <Badge tone="warning">Draft notice</Badge> : null}
                  </TableCell>
                  <TableCell className="text-sm">{v.changeSummary ?? '—'}</TableCell>
                  <TableCell className="text-sm">{v.createdBy?.fullName ?? 'Seed'}</TableCell>
                  <TableCell className="text-sm">{fmtDate(v.publishedAt)}</TableCell>
                  <TableCell className="text-right">
                    <Dialog>
                      <DialogTrigger asChild>
                        <Button size="sm" variant="ghost">
                          Read
                        </Button>
                      </DialogTrigger>
                      <DialogContent title={`${doc.title} — version ${v.version}`} size="lg">
                        <Markdown source={v.body} />
                      </DialogContent>
                    </Dialog>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      </div>
    </>
  );
}

function MetaForm({ doc, path }: { doc: LegalDoc; path: string }) {
  const [title, setTitle] = useState(doc.title);
  const [summary, setSummary] = useState(doc.summary ?? '');
  const save = useAction(() => api(path, { method: 'PATCH', body: { title, summary } }), {
    invalidate: ['/admin/legal'],
    success: 'Title and summary saved.',
  });
  return (
    <Panel title="Title and summary" description="The summary appears on the Legal index page.">
      <form
        className="grid max-w-3xl gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <Field label="Title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Summary">
          <Input value={summary} onChange={(e) => setSummary(e.target.value)} />
        </Field>
        <Button type="submit" variant="secondary" loading={save.isPending} className="self-start">
          Save
        </Button>
      </form>
    </Panel>
  );
}

function DraftEditor({ version }: { version: Version }) {
  const canPublish = useCan('legal.publish');
  const [body, setBody] = useState(version.body);
  const [changeSummary, setChangeSummary] = useState(version.changeSummary ?? '');
  const [errors, setErrors] = useState<{ message: string | null; fields: Record<string, string> }>({
    message: null,
    fields: {},
  });
  const [reviewed, setReviewed] = useState(false);
  const [effective, setEffective] = useState('');
  const dirty = body !== version.body || changeSummary !== (version.changeSummary ?? '');

  const save = useAction(
    () =>
      api(`/admin/legal/versions/${version.id}`, {
        method: 'PATCH',
        body: { body, changeSummary },
      }),
    {
      invalidate: ['/admin/legal'],
      success: 'Draft saved.',
      silentError: true,
    },
  );
  const publish = useAction(
    () =>
      api(`/admin/legal/versions/${version.id}/publish`, {
        body: {
          reviewedByCounsel: reviewed,
          effectiveFrom: effective ? new Date(effective).toISOString() : null,
        },
      }),
    { invalidate: ['/admin/legal'], success: `Version ${version.version} published.` },
  );
  const discard = useAction(
    () => api(`/admin/legal/versions/${version.id}`, { method: 'DELETE' }),
    {
      invalidate: ['/admin/legal'],
      success: 'Draft discarded.',
    },
  );

  return (
    <Panel
      title={`Draft — version ${version.version}`}
      description="Not visible to visitors until published. Formatting: “## ” for headings, “- ” for lists, **bold**, [links](/legal/privacy)."
    >
      <FormError message={errors.message} />
      <Tabs defaultValue="write">
        <TabsList>
          <TabsTrigger value="write">Write</TabsTrigger>
          <TabsTrigger value="preview">Preview</TabsTrigger>
        </TabsList>
        <TabsContent value="write" className="pt-3">
          <Field label="Text" error={errors.fields.body}>
            <Textarea
              rows={24}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="font-mono text-sm leading-relaxed"
            />
          </Field>
        </TabsContent>
        <TabsContent value="preview" className="pt-3">
          <div className="rounded-sm border border-rule bg-canvas p-6">
            <Markdown source={body} />
          </div>
        </TabsContent>
      </Tabs>
      <Field
        label="What changed"
        hint="Kept in the version history."
        error={errors.fields.changeSummary}
      >
        <Input
          value={changeSummary}
          onChange={(e) => setChangeSummary(e.target.value)}
          className="max-w-2xl"
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          loading={save.isPending}
          disabled={!dirty}
          onClick={async () => {
            setErrors({ message: null, fields: {} });
            try {
              await save.mutateAsync(undefined);
            } catch (error) {
              setErrors(serverFieldErrors(error));
            }
          }}
        >
          Save draft
        </Button>
        {canPublish ? (
          <Dialog>
            <DialogTrigger asChild>
              <Button disabled={dirty}>Publish version {version.version}</Button>
            </DialogTrigger>
            <DialogContent title={`Publish version ${version.version}?`}>
              <div className="flex flex-col gap-4 text-sm">
                <p className="text-ink-muted">
                  It replaces what visitors see now. The previous version stays in the history.
                </p>
                <Checkbox
                  label="This version has been reviewed by legal counsel"
                  description="Unticked, the page keeps the “DRAFT — to be reviewed by legal counsel” notice."
                  checked={reviewed}
                  onCheckedChange={(v) => setReviewed(v === true)}
                />
                <Field label="Effective from (optional)" hint="Defaults to now.">
                  <Input
                    type="datetime-local"
                    value={effective}
                    onChange={(e) => setEffective(e.target.value)}
                  />
                </Field>
                {!reviewed ? (
                  <Alert tone="warning">The draft notice will stay on the page.</Alert>
                ) : null}
              </div>
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="ghost">Cancel</Button>
                </DialogClose>
                <DialogClose asChild>
                  <Button loading={publish.isPending} onClick={() => publish.mutate(undefined)}>
                    Publish
                  </Button>
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        ) : (
          <span className="self-center text-sm text-ink-subtle">
            Publishing needs the “Publish legal pages” permission.
          </span>
        )}
        <ConfirmButton
          label="Discard draft"
          variant="ghost"
          title="Discard this draft?"
          description="The unpublished text is deleted. Published versions are not affected."
          confirmLabel="Discard"
          onConfirm={() => discard.mutateAsync(undefined)}
        />
      </div>
      {dirty ? <p className="text-sm text-ink-subtle">Save the draft before publishing.</p> : null}
    </Panel>
  );
}
