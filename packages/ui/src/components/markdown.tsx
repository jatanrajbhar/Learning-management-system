import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

/**
 * Minimal, safe Markdown for CMS text (legal pages, FAQ answers). Supports ## / ### headings,
 * paragraphs, "-" and "1." lists, **bold** and [links](url). Everything is rendered as React
 * elements — no HTML is injected — and only relative, https and mailto links are allowed.
 */

type Block =
  | { kind: 'h2' | 'h3'; text: string }
  | { kind: 'p'; text: string }
  | { kind: 'ul' | 'ol'; items: string[] };

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 80);
}

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: { kind: 'ul' | 'ol'; items: string[] } | null = null;

  const flush = () => {
    if (paragraph.length) blocks.push({ kind: 'p', text: paragraph.join(' ') });
    if (list) blocks.push(list);
    paragraph = [];
    list = null;
  };

  for (const raw of source.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ kind: heading[1]!.length === 3 ? 'h3' : 'h2', text: heading[2]! });
      continue;
    }
    const bullet = /^[-*]\s+(.*)$/.exec(line);
    const numbered = /^\d+\.\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      const kind = bullet ? 'ul' : 'ol';
      if (paragraph.length) {
        blocks.push({ kind: 'p', text: paragraph.join(' ') });
        paragraph = [];
      }
      if (!list || list.kind !== kind) {
        if (list) blocks.push(list);
        list = { kind, items: [] };
      }
      list.items.push((bullet ?? numbered)![1]!);
      continue;
    }
    if (list) {
      // Continuation of the previous list item.
      const items = (list as { items: string[] }).items;
      items[items.length - 1] += ` ${line}`;
      continue;
    }
    paragraph.push(line);
  }
  flush();
  return blocks;
}

function safeHref(href: string): string | null {
  if (href.startsWith('/') && !href.startsWith('//')) return href;
  if (/^https:\/\//i.test(href) || /^mailto:/i.test(href)) return href;
  return null;
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/g);
  return parts.map((part, i) => {
    const key = `${keyPrefix}-${i}`;
    const bold = /^\*\*([^*]+)\*\*$/.exec(part);
    if (bold)
      return (
        <strong key={key} className="font-semibold text-ink">
          {bold[1]}
        </strong>
      );
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part);
    if (link) {
      const href = safeHref(link[2]!);
      if (!href) return link[1];
      return (
        <a
          key={key}
          href={href}
          className="text-primary underline decoration-rule-input underline-offset-4 hover:decoration-primary"
        >
          {link[1]}
        </a>
      );
    }
    return part;
  });
}

export interface MarkdownProps {
  source: string;
  className?: string;
}

export function Markdown({ source, className }: MarkdownProps) {
  const blocks = parseMarkdown(source);
  return (
    <div
      className={cn('flex max-w-reading flex-col gap-4 text-md leading-[1.65] text-ink', className)}
    >
      {blocks.map((block, i) => {
        const key = `b${i}`;
        switch (block.kind) {
          case 'h2':
            return (
              <h2
                key={key}
                id={slugify(block.text)}
                className="mt-6 scroll-mt-24 text-xl first:mt-0"
              >
                {renderInline(block.text, key)}
              </h2>
            );
          case 'h3':
            return (
              <h3 key={key} id={slugify(block.text)} className="mt-2 scroll-mt-24 text-lg">
                {renderInline(block.text, key)}
              </h3>
            );
          case 'ul':
            return (
              <ul key={key} className="flex list-disc flex-col gap-2 pl-5 marker:text-ink-subtle">
                {block.items.map((item, j) => (
                  <li key={j}>{renderInline(item, `${key}-${j}`)}</li>
                ))}
              </ul>
            );
          case 'ol':
            return (
              <ol
                key={key}
                className="flex list-decimal flex-col gap-2 pl-5 marker:font-mono marker:text-ink-subtle"
              >
                {block.items.map((item, j) => (
                  <li key={j}>{renderInline(item, `${key}-${j}`)}</li>
                ))}
              </ol>
            );
          default:
            return <p key={key}>{renderInline(block.text, key)}</p>;
        }
      })}
    </div>
  );
}

/** Headings for an "On this page" list. */
export function markdownHeadings(source: string): { id: string; text: string }[] {
  return parseMarkdown(source)
    .filter((b): b is { kind: 'h2'; text: string } => b.kind === 'h2')
    .map((b) => ({ id: slugify(b.text), text: b.text.replace(/\*\*/g, '') }));
}
