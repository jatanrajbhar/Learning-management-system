'use client';

import { useState } from 'react';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogTrigger,
  EmptyState,
  Field,
  Input,
  SectionLabel,
  Select,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  toast,
} from '../index';

const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

const TIMING_ROWS = [
  { label: 'Request', basis: 'Network, browser to server', rate: '42%', amount: 38 },
  { label: 'Routing and validation', basis: 'Express · zod', rate: '3%', amount: 3 },
  { label: 'Database query', basis: 'INSERT … RETURNING', rate: '10%', amount: 9 },
  { label: 'Response', basis: 'Network, server to browser', rate: '45%', amount: 41 },
];

const PROFESSIONS = [
  { value: 'dev', label: 'Working developer' },
  { value: 'switcher', label: 'Career switcher' },
  { value: 'cs', label: 'Computer science student' },
  { value: 'bootcamp', label: 'Bootcamp graduate' },
  { value: 'other', label: 'Other' },
];

/** Development-only specimen of every packages/ui component. Rendered at /kit in SITE and ADMIN. */
export function KitShowcase({ surface }: { surface: 'site' | 'admin' }) {
  const [profession, setProfession] = useState<string>();
  const [agreed, setAgreed] = useState(false);
  const totalMs = TIMING_ROWS.reduce((sum, r) => sum + r.amount, 0);

  return (
    <div className="mx-auto flex max-w-page flex-col gap-16 px-4 py-12 md:px-8">
      <header className="flex flex-col gap-3 border-b border-rule pb-8">
        <p className="eyebrow">
          Design system · {surface === 'admin' ? 'Admin palette' : 'Site palette'}
        </p>
        <h1 className="text-3xl md:text-4xl">Component specimen</h1>
        <p className="prose-reading text-ink-muted">
          Every shared component in its default state. This page is available in development only.
        </p>
      </header>

      <section className="flex flex-col gap-6">
        <SectionLabel number={1}>Typography</SectionLabel>
        <div className="grid gap-8 md:grid-cols-[1fr_1fr]">
          <div className="flex flex-col gap-3">
            <h2 className="text-4xl">Asynchronous JavaScript</h2>
            <h3 className="text-2xl">The event loop and the task queues</h3>
            <h4 className="text-xl">Microtasks run before the next macrotask</h4>
          </div>
          <p className="prose-reading">
            When the call stack empties, the runtime drains every queued microtask, such as promise
            callbacks, before it takes the next task from the timer queue. A{' '}
            <span className="figures">setTimeout(fn, 0)</span> therefore runs after every{' '}
            <code>.then()</code> callback that was already queued.
          </p>
        </div>
      </section>

      <section className="flex flex-col gap-6">
        <SectionLabel number={2}>Table</SectionLabel>
        <div className="max-w-xl">
          <Table label="Request timing breakdown">
            <TableHeader>
              <TableRow>
                <TableHead>Component</TableHead>
                <TableHead>Basis</TableHead>
                <TableHead numeric>Share</TableHead>
                <TableHead numeric>Time (ms)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {TIMING_ROWS.map((row) => (
                <TableRow key={row.label}>
                  <TableCell>{row.label}</TableCell>
                  <TableCell className="text-ink-muted">{row.basis}</TableCell>
                  <TableCell numeric>{row.rate}</TableCell>
                  <TableCell numeric>{inr.format(row.amount)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell colSpan={3}>Round trip</TableCell>
                <TableCell numeric>{inr.format(totalMs)}</TableCell>
              </TableRow>
            </TableFooter>
            <TableCaption>
              Illustrative timings. Real numbers depend on the network, the server and the
              database.
            </TableCaption>
          </Table>
        </div>
      </section>

      <section className="flex flex-col gap-6">
        <SectionLabel number={3}>Buttons and badges</SectionLabel>
        <div className="flex flex-wrap items-center gap-3">
          <Button>Enrol</Button>
          <Button variant="secondary">View curriculum</Button>
          <Button variant="ghost">Cancel</Button>
          <Button variant="danger">Revoke access</Button>
          <Button variant="link">Read the refund policy</Button>
          <Button loading>Saving</Button>
          <Button size="sm" variant="secondary">
            Small
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge>Draft</Badge>
          <Badge tone="primary">Published</Badge>
          <Badge tone="success">Passed 3/3</Badge>
          <Badge tone="warning">Rewatch required</Badge>
          <Badge tone="error">Revoked</Badge>
          <Badge tone="accent">Live</Badge>
          <Badge mono>HTTP 201</Badge>
        </div>
      </section>

      <section className="flex flex-col gap-6">
        <SectionLabel number={4}>Form controls</SectionLabel>
        <form className="grid max-w-xl gap-5" onSubmit={(e) => e.preventDefault()}>
          <Field label="Full name" hint="As it should appear on your certificate." required>
            <Input autoComplete="name" />
          </Field>
          <Field label="Email" error="Enter a valid email address.">
            <Input type="email" defaultValue="partner@" autoComplete="email" />
          </Field>
          <Field label="GSTIN (optional)" hint="For a B2B invoice.">
            <Input mono placeholder="27AAPFU0939F1ZV" />
          </Field>
          <Field label="Profession">
            <Select
              options={PROFESSIONS}
              value={profession}
              onValueChange={setProfession}
              placeholder="Select your profession"
            />
          </Field>
          <Field label="Your question">
            <Textarea placeholder="Describe the issue, including the error message and what you expected to happen." />
          </Field>
          <Checkbox
            label="I agree to the Terms of Use and Privacy Policy."
            description="We use your details only to answer this enquiry."
            checked={agreed}
            onCheckedChange={(v) => setAgreed(v === true)}
          />
          <div className="flex gap-3">
            <Button type="submit" disabled={!agreed}>
              Send question
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                toast({
                  title: 'Question received',
                  description: 'We reply within two working days.',
                  tone: 'success',
                })
              }
            >
              Show toast
            </Button>
            <Button
              variant="ghost"
              onClick={() =>
                toast({
                  title: 'Payment could not be verified',
                  description: 'No amount was charged.',
                  tone: 'error',
                })
              }
            >
              Error toast
            </Button>
          </div>
        </form>
      </section>

      <section className="flex flex-col gap-6">
        <SectionLabel number={5}>Tabs and dialog</SectionLabel>
        <Tabs defaultValue="all" className="max-w-xl">
          <TabsList>
            <TabsTrigger value="all">All time</TabsTrigger>
            <TabsTrigger value="month">This month</TabsTrigger>
          </TabsList>
          <TabsContent value="all">
            <p className="text-ink-muted">Points from first attempts across the course.</p>
          </TabsContent>
          <TabsContent value="month">
            <p className="text-ink-muted">Points from first attempts made this calendar month.</p>
          </TabsContent>
        </Tabs>
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="secondary" className="self-start">
              Confirm name on certificate
            </Button>
          </DialogTrigger>
          <DialogContent
            title="Confirm the name on your certificate"
            description="You can confirm this once. After that, only the academy can correct it."
          >
            <p className="font-serif text-2xl font-semibold">Aditi Rao</p>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="ghost">Edit name</Button>
              </DialogClose>
              <DialogClose asChild>
                <Button>Confirm</Button>
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </section>

      <section className="flex flex-col gap-6">
        <SectionLabel number={6}>Accordion</SectionLabel>
        <Accordion type="single" collapsible className="max-w-reading">
          <AccordionItem value="format">
            <AccordionTrigger>Is the course live or recorded?</AccordionTrigger>
            <AccordionContent>
              Both. Recorded sub-chapters are watched in order; faculty hold scheduled live classes
              for questions and recent developments.
            </AccordionContent>
          </AccordionItem>
          <AccordionItem value="tests">
            <AccordionTrigger>How do the tests work?</AccordionTrigger>
            <AccordionContent>
              Three questions are drawn from a set of six. Two correct answers open the next
              sub-chapter.
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </section>

      <section className="flex flex-col gap-6">
        <SectionLabel number={7}>Empty state</SectionLabel>
        <EmptyState
          eyebrow="Enquiries"
          title="No open enquiries"
          description="Questions submitted from the public site appear here with the sender's details."
          action={<Button variant="secondary">View closed enquiries</Button>}
        />
      </section>
    </div>
  );
}
