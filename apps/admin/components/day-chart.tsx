'use client';

import { useEffect, useRef, useState } from 'react';

export interface DayPoint {
  day: string;
  value: number;
}

const dayLabel = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const dayLong = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const fmtDay = (d: string, long = false) =>
  (long ? dayLong : dayLabel).format(new Date(`${d}T00:00:00Z`));

/** 1, 2, 2.5, 5 × 10^n steps (whole numbers for counts), so the axis reads in round numbers. */
function niceMax(max: number, integer: boolean): { top: number; step: number } {
  if (max <= 0) return { top: 1, step: 1 };
  const rough = max / 4;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const steps = (integer ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10]).map((m) => m * pow);
  const step = Math.max(
    integer ? 1 : 0,
    steps.find((s) => s >= rough)!,
  );
  return { top: Math.ceil(max / step) * step, step };
}

const HEIGHT = 180;
const PAD = { top: 10, right: 8, bottom: 24, left: 52 };

/**
 * One series of daily values as columns (SPEC §3 "charts over time"). Hover or focus a day for
 * its value; the same figures are in the table below and in the CSV export.
 */
export function DayChart({
  title,
  points,
  format,
  axisFormat = format,
  summary,
  integer = false,
}: {
  title: string;
  points: DayPoint[];
  format: (v: number) => string;
  axisFormat?: (v: number) => string;
  summary?: string;
  /** Counts: whole-number ticks only. */
  integer?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) =>
      setWidth(Math.max(240, Math.round(entry!.contentRect.width))),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const max = Math.max(0, ...points.map((p) => p.value));
  const { top, step } = niceMax(max, integer);
  const empty = max === 0;
  // An empty period gets one baseline, not a column of identical zero ticks.
  const ticks = empty
    ? [0]
    : Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const band = plotW / Math.max(1, points.length);
  const barW = Math.max(2, Math.min(24, band - 2)); // capped at 24px, always a 2px gap
  const y = (v: number) => PAD.top + plotH - (v / top) * plotH;
  const labelEvery = Math.ceil(points.length / Math.max(2, Math.floor(plotW / 64)));
  const tip = active === null ? null : points[active];

  return (
    <figure className="flex min-w-0 flex-col gap-2">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-medium text-ink">{title}</span>
        {summary ? <span className="figures text-sm text-ink-muted">{summary}</span> : null}
      </figcaption>
      <div ref={box} className="relative" onMouseLeave={() => setActive(null)}>
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={`${title}${summary ? `, ${summary}` : ''}`}
          className="block"
        >
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={PAD.left}
                x2={width - PAD.right}
                y1={y(t)}
                y2={y(t)}
                stroke="var(--color-rule)"
                strokeWidth={1}
              />
              <text
                x={PAD.left - 8}
                y={y(t)}
                dy="0.32em"
                textAnchor="end"
                className="fill-ink-subtle font-mono text-[11px]"
              >
                {axisFormat(t)}
              </text>
            </g>
          ))}
          {empty ? (
            <text
              x={PAD.left + plotW / 2}
              y={PAD.top + plotH / 2}
              textAnchor="middle"
              className="fill-ink-subtle text-xs"
            >
              None in this period
            </text>
          ) : null}
          {points.map((p, i) => {
            const x = PAD.left + i * band + (band - barW) / 2;
            const h = Math.max(0, PAD.top + plotH - y(p.value));
            const r = Math.min(4, h, barW / 2);
            const base = PAD.top + plotH;
            return (
              <g key={p.day}>
                {h > 0 ? (
                  <path
                    d={`M${x},${base} V${base - h + r} Q${x},${base - h} ${x + r},${base - h} H${x + barW - r} Q${x + barW},${base - h} ${x + barW},${base - h + r} V${base} Z`}
                    fill="var(--color-primary)"
                    opacity={active === null || active === i ? 1 : 0.45}
                  />
                ) : null}
                {i === points.length - 1 ||
                (i % labelEvery === 0 && points.length - 1 - i >= labelEvery * 0.75) ? (
                  <text
                    x={
                      i === 0
                        ? PAD.left
                        : i === points.length - 1
                          ? width - PAD.right
                          : x + barW / 2
                    }
                    y={HEIGHT - 6}
                    textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}
                    className="fill-ink-subtle text-[11px]"
                  >
                    {fmtDay(p.day)}
                  </text>
                ) : null}
                {/* The whole column is the hover target, not just the bar. */}
                <rect
                  x={PAD.left + i * band}
                  y={PAD.top}
                  width={band}
                  height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setActive(i)}
                />
              </g>
            );
          })}
          <line
            x1={PAD.left}
            x2={width - PAD.right}
            y1={PAD.top + plotH}
            y2={PAD.top + plotH}
            stroke="var(--color-rule-strong)"
            strokeWidth={1}
          />
        </svg>
        {tip ? (
          <div
            role="status"
            className="pointer-events-none absolute top-0 z-10 rounded-sm border border-rule bg-surface px-2.5 py-1.5 text-xs"
            style={{
              left: Math.min(width - 150, Math.max(0, PAD.left + active! * band + band / 2 - 75)),
              width: 150,
            }}
          >
            <span className="block text-ink-muted">{fmtDay(tip.day, true)}</span>
            <span className="figures font-medium text-ink">{format(tip.value)}</span>
          </div>
        ) : null}
      </div>
      <details className="text-xs text-ink-muted">
        <summary className="cursor-pointer select-none hover:text-ink">Show as a table</summary>
        <div className="mt-2 max-h-56 overflow-y-auto border-t border-rule">
          <table className="w-full">
            <caption className="sr-only">{title}</caption>
            <tbody>
              {[...points].reverse().map((p) => (
                <tr key={p.day} className="border-b border-rule">
                  <th scope="row" className="py-1 text-left font-normal">
                    {fmtDay(p.day, true)}
                  </th>
                  <td className="figures py-1 text-right">{format(p.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
