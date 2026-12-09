const ist = (opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...opts });
const month = ist({ month: 'short' });
const day = ist({ day: 'numeric' });

/** A calendar-leaf date (month over day, Indian time) for live classes and events. */
export function DateBlock({ iso, muted = false }: { iso: string; muted?: boolean }) {
  const d = new Date(iso);
  return (
    <span
      aria-hidden
      className={`flex w-14 shrink-0 flex-col items-center rounded-sm border border-rule py-2 ${muted ? 'bg-sunken/60' : 'bg-canvas'}`}
    >
      <span
        className={`text-xs uppercase tracking-caps ${muted ? 'text-ink-subtle' : 'text-accent-ink'}`}
      >
        {month.format(d)}
      </span>
      <span className={`figures text-2xl leading-tight ${muted ? 'text-ink-muted' : 'text-ink'}`}>
        {day.format(d)}
      </span>
    </span>
  );
}
