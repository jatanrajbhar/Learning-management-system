import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Badge,
  Button,
  Checkbox,
  EmptyState,
  Field,
  Input,
  SectionLabel,
  Table,
  TableBody,
  TableCell,
  TableRow,
} from '../index';

describe('Field + Input', () => {
  it('labels the control and links hint and error text', () => {
    render(
      <Field label="Email" hint="We send the receipt here." error="Enter a valid email address.">
        <Input type="email" />
      </Field>,
    );
    const input = screen.getByLabelText('Email');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription(
      'We send the receipt here. Enter a valid email address.',
    );
  });

  it('marks required fields', () => {
    render(
      <Field label="Full name" required>
        <Input />
      </Field>,
    );
    expect(screen.getByRole('textbox', { name: /full name/i })).toBeRequired();
  });
});

describe('Button', () => {
  it('defaults to type="button" so it never submits a form by accident', () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute('type', 'button');
  });

  it('is disabled and busy while loading', () => {
    render(<Button loading>Pay</Button>);
    const button = screen.getByRole('button', { name: 'Pay' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
  });

  it('renders a child link with button styling via asChild', () => {
    render(
      <Button asChild>
        <a href="/pricing">See pricing</a>
      </Button>,
    );
    const link = screen.getByRole('link', { name: 'See pricing' });
    expect(link).toHaveAttribute('href', '/pricing');
    expect(link.className).toContain('bg-primary');
  });
});

describe('Checkbox', () => {
  it('toggles when its label is clicked', async () => {
    const user = userEvent.setup();
    render(<Checkbox label="I agree to the Terms of Use" />);
    const box = screen.getByRole('checkbox', { name: 'I agree to the Terms of Use' });
    expect(box).toHaveAttribute('aria-checked', 'false');
    await user.click(screen.getByText('I agree to the Terms of Use'));
    expect(box).toHaveAttribute('aria-checked', 'true');
  });
});

describe('Accordion', () => {
  it('expands an item from the keyboard', async () => {
    const user = userEvent.setup();
    render(
      <Accordion type="single" collapsible>
        <AccordionItem value="a">
          <AccordionTrigger>Is the course live or recorded?</AccordionTrigger>
          <AccordionContent>Both.</AccordionContent>
        </AccordionItem>
      </Accordion>,
    );
    const trigger = screen.getByRole('button', { name: 'Is the course live or recorded?' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    trigger.focus();
    await user.keyboard('{Enter}');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Both.')).toBeVisible();
  });
});

describe('display components', () => {
  it('right-aligns numeric cells in tabular figures', () => {
    render(
      <Table>
        <TableBody>
          <TableRow>
            <TableCell>IGST</TableCell>
            <TableCell numeric>19,980</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );
    const cell = screen.getByText('19,980');
    expect(cell.className).toContain('text-right');
    expect(cell.className).toContain('figures');
  });

  it('renders section numbers in the house style', () => {
    render(<SectionLabel number={1}>Classification</SectionLabel>);
    expect(screen.getByText('01')).toBeInTheDocument();
    expect(screen.getByText('Classification')).toBeInTheDocument();
  });

  it('applies badge tones', () => {
    render(<Badge tone="error">Revoked</Badge>);
    expect(screen.getByText('Revoked').className).toContain('text-error');
  });

  it('renders an empty state with a heading', () => {
    render(<EmptyState title="No open enquiries" />);
    expect(screen.getByRole('heading', { name: 'No open enquiries' })).toBeInTheDocument();
  });
});
