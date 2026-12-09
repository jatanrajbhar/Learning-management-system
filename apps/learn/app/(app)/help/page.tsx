import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Alert,
  Button,
  PageHeader,
  Panel,
} from '@codeforge/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { siteLinks } from '@/lib/links';

export const metadata: Metadata = { title: 'Help centre' };

/** Answers about the platform itself. Course questions go to the faculty ("Ask faculty"). */
const TOPICS: { title: string; items: { q: string; a: string }[] }[] = [
  {
    title: 'Watching lectures',
    items: [
      {
        q: 'Why can I not skip ahead in a lecture?',
        a: 'Each lecture has to be watched in full before the test opens, and the test has to be passed before the next lecture opens. You can always go back and rewatch any part you have already seen, and playback resumes where you stopped.',
      },
      {
        q: 'The video will not play or keeps stopping.',
        a: 'Reload the page first. If it persists, check your connection and close other tabs playing video. Use a current version of Chrome, Edge, Firefox or Safari. If it still fails, tell us on the Ask faculty page, with the lecture number and your browser.',
      },
      {
        q: 'Can I download lectures or study PDFs?',
        a: 'No. Lectures and PDFs are for viewing on this site, and are watermarked with your name. Use My notes to keep your own summary of what you learn.',
      },
      {
        q: 'Can I change the playback speed?',
        a: 'Yes, up to the maximum the academy allows. The player shows the speeds available.',
      },
    ],
  },
  {
    title: 'Tests and certificates',
    items: [
      {
        q: 'How do the tests work?',
        a: 'After each lecture you answer three questions drawn at random from a set of six, and you need at least two right to pass. When you get one wrong, the correct answer is shown. If you fail repeatedly you are asked to watch the lecture again before trying once more. Only your first attempt counts towards the leaderboard.',
      },
      {
        q: 'When do I get my certificate?',
        a: 'When you have completed every required lecture and test in a course. You confirm the spelling of your name once, and then the PDF is ready on the Certificates page. Anyone can check it is genuine from the verification link printed on it.',
      },
      {
        q: 'My name is spelled wrongly on my certificate.',
        a: 'Before your first certificate, correct it on Your profile. After you have confirmed it, the name is locked; write to us from the Contact page and we will correct it.',
      },
    ],
  },
  {
    title: 'Your account',
    items: [
      {
        q: 'I forgot my password.',
        a: 'Choose "Forgot password?" on the sign-in page. We email you a link to set a new one, and it signs you out everywhere.',
      },
      {
        q: 'Why was I signed out on another device?',
        a: 'An account can be open on one device at a time. Signing in on a new device signs out the old one. If it was not you, change your password under Password and devices.',
      },
      {
        q: 'How do I get an invoice?',
        a: 'Under Orders and invoices, every payment has a downloadable tax invoice.',
      },
      {
        q: 'Can I delete my account and data?',
        a: 'Yes. Open Your data to download a copy of everything we hold or to ask for your account to be deleted.',
      },
    ],
  },
  {
    title: 'Courses and access',
    items: [
      {
        q: 'My access has ended. What now?',
        a: 'Open the course page and renew. Your progress and notes are kept, so you carry on where you stopped.',
      },
      {
        q: 'I have paid but the course is still locked.',
        a: 'Open Orders and invoices and refresh the page to see whether the payment has been confirmed. If your order still shows as pending a little later, write to us from the Contact page and include the order number.',
      },
    ],
  },
];

export default function HelpPage() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Study tools"
        title="Help centre"
        description="Quick answers about the platform. For a question about the course content itself, ask the faculty."
        actions={
          <Button asChild>
            <Link href="/doubts">Ask faculty</Link>
          </Button>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="flex flex-col gap-6">
          {TOPICS.map((topic) => (
            <Panel key={topic.title} title={topic.title}>
              <Accordion type="single" collapsible>
                {topic.items.map((item, i) => (
                  <AccordionItem key={item.q} value={`${topic.title}-${i}`}>
                    <AccordionTrigger>{item.q}</AccordionTrigger>
                    <AccordionContent>
                      <p className="text-ink-muted">{item.a}</p>
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </Panel>
          ))}
        </div>

        <aside className="flex flex-col gap-4">
          <Panel title="Still stuck?" tone="sunken">
            <div className="flex flex-col gap-3 text-sm text-ink-muted">
              <p>
                <Link href="/doubts" className="text-primary underline underline-offset-4">
                  Ask faculty
                </Link>{' '}
                for anything about a lecture, an exercise or a test.
              </p>
              <p>
                For billing, access or account problems,{' '}
                <a href={siteLinks.contact} className="text-primary underline underline-offset-4">
                  contact the academy
                </a>
                .
              </p>
            </div>
          </Panel>
          <Alert tone="info">Replies from the faculty appear on the Ask faculty page.</Alert>
        </aside>
      </div>
    </div>
  );
}
