/**
 * The hero's background: faint ruled lines, like ruled notebook paper or an editor's gutter, with a column
 * rule. Thin strokes at low opacity only: no gradient, glow or blur.
 */
export function HeroLines() {
  return (
    <svg
      aria-hidden
      className="pointer-events-none absolute inset-0 -z-10 h-full w-full text-ink-inverse"
      preserveAspectRatio="none"
    >
      <defs>
        <pattern id="hero-ledger" width="100%" height="44" patternUnits="userSpaceOnUse">
          <line x1="0" y1="43.5" x2="100%" y2="43.5" stroke="currentColor" strokeOpacity="0.06" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#hero-ledger)" />
      {/* Two column rules on the right, as on a schedule. */}
      <line x1="72%" y1="0" x2="72%" y2="100%" stroke="currentColor" strokeOpacity="0.07" />
      <line x1="72.6%" y1="0" x2="72.6%" y2="100%" stroke="currentColor" strokeOpacity="0.05" />
    </svg>
  );
}
