import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Markdown, markdownHeadings, parseMarkdown } from '../index';

const SOURCE = `
## 1. Who we are

We are **the academy**. Read the [Privacy Policy](/legal/privacy).

- First item
  continued on the next line
- Second item

1. Step one
2. Step two
`;

describe('Markdown', () => {
  it('parses headings, paragraphs and both kinds of list', () => {
    expect(parseMarkdown(SOURCE).map((b) => b.kind)).toEqual(['h2', 'p', 'ul', 'ol']);
    const list = parseMarkdown(SOURCE)[2];
    expect(list && 'items' in list && list.items[0]).toBe('First item continued on the next line');
  });

  it('renders bold text and internal links with anchors on headings', () => {
    render(<Markdown source={SOURCE} />);
    expect(screen.getByRole('heading', { level: 2, name: '1. Who we are' })).toHaveAttribute(
      'id',
      '1-who-we-are',
    );
    expect(screen.getByText('the academy').tagName).toBe('STRONG');
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute(
      'href',
      '/legal/privacy',
    );
  });

  it('never renders HTML or unsafe links from CMS text', () => {
    const { container } = render(
      <Markdown
        source={
          '<script>alert(1)</script> [click](javascript:alert(1)) [ok](https://developer.mozilla.org) [x](//evil.example)'
        }
      />,
    );
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toContain('<script>alert(1)</script>');
    const links = screen.getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://developer.mozilla.org']);
  });

  it('lists h2 headings for an "On this page" menu', () => {
    expect(markdownHeadings(SOURCE)).toEqual([{ id: '1-who-we-are', text: '1. Who we are' }]);
  });
});
