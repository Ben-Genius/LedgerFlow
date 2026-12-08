"use client";

import { useState } from "react";
import { formatCompact, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface CashflowPoint {
  label: string;
  income: number;
  expense: number;
}

const WIDTH = 720;
const HEIGHT = 280;
const PAD = { top: 16, right: 8, bottom: 30, left: 68 };
const RADIUS = 6;

/** A bar with only its outer end rounded: up for money in, down for money out. */
function barPath(x: number, zero: number, width: number, length: number, up: boolean): string {
  if (length <= 0) return "";
  const r = Math.min(RADIUS, width / 2, length);
  const tip = up ? zero - length : zero + length;
  const inward = up ? r : -r;
  const sweep = up ? 1 : 0;
  return [
    `M ${x} ${zero}`,
    `L ${x} ${tip + inward}`,
    `A ${r} ${r} 0 0 ${sweep} ${x + r} ${tip}`,
    `L ${x + width - r} ${tip}`,
    `A ${r} ${r} 0 0 ${sweep} ${x + width} ${tip + inward}`,
    `L ${x + width} ${zero}`,
    "Z",
  ].join(" ");
}

/**
 * Money in above the line, money out below it, one column per month. The latest month is
 * selected until the pointer picks another; the others dim so the selected one reads first.
 */
export function CashflowChart({
  points,
  currency = "GHS",
  className,
}: {
  points: CashflowPoint[];
  currency?: string;
  className?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const active = hover ?? points.length - 1;

  const max = Math.max(1, ...points.flatMap((p) => [p.income, p.expense])) * 1.12;
  const plotWidth = WIDTH - PAD.left - PAD.right;
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const zero = PAD.top + plotHeight / 2;
  const half = plotHeight / 2;
  const band = plotWidth / Math.max(points.length, 1);
  const barWidth = Math.min(46, band * 0.52);
  const scale = (value: number) => (value / max) * half;
  const ticks = [1, 0.5, 0, -0.5, -1];
  const selected = points[active];

  return (
    <div className={cn("relative", className)} onMouseLeave={() => setHover(null)}>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="h-auto w-full"
        role="img"
        aria-label="Money in and money out by month"
      >
        {ticks.map((ratio) => {
          const lineY = zero - ratio * half;
          return (
            <g key={ratio}>
              <line
                x1={PAD.left}
                x2={WIDTH - PAD.right}
                y1={lineY}
                y2={lineY}
                stroke="var(--line)"
                strokeDasharray={ratio === 0 ? undefined : "4 6"}
              />
              <text x={PAD.left - 10} y={lineY + 4} textAnchor="end" fontSize="11" fill="var(--faint)" fontFamily="inherit">
                {ratio === 0 ? "0" : `${ratio < 0 ? "−" : ""}${formatCompact(Math.abs(ratio) * max, currency).replace(/(\.\d)\d+/, "$1")}`}
              </text>
            </g>
          );
        })}

        {points.map((point, index) => {
          const x = PAD.left + band * index + (band - barWidth) / 2;
          const dim = index !== active;
          return (
            <g
              key={point.label + index}
              onMouseEnter={() => setHover(index)}
              style={{ opacity: dim ? 0.38 : 1, transition: "opacity 160ms ease" }}
            >
              {/* Full-height hit area so the pointer does not have to find a thin bar. */}
              <rect x={PAD.left + band * index} y={PAD.top} width={band} height={plotHeight} fill="transparent" />
              {!dim ? (
                <rect
                  x={x - 6}
                  y={PAD.top}
                  width={barWidth + 12}
                  height={plotHeight}
                  rx={6}
                  fill="var(--primary)"
                  fillOpacity={0.07}
                />
              ) : null}
              <path d={barPath(x, zero - 1, barWidth, scale(point.income), true)} fill="var(--primary)" />
              <path d={barPath(x, zero + 1, barWidth, scale(point.expense), false)} fill="var(--accent)" />
              <text
                x={x + barWidth / 2}
                y={HEIGHT - 8}
                textAnchor="middle"
                fontSize="11.5"
                fill={dim ? "var(--faint)" : "var(--foreground)"}
                fontWeight={dim ? 400 : 500}
                fontFamily="inherit"
              >
                {point.label}
              </text>
            </g>
          );
        })}
      </svg>

      {selected ? (
        <div
          className={cn(
            "pointer-events-none absolute top-[8%] w-max rounded-lg border border-line bg-elevated px-3.5 py-2.5 text-[12px] shadow-pop transition-[left] duration-150",
            // Sit beside the selected column, on whichever side has room.
            active >= points.length / 2 ? "-translate-x-[calc(100%+12px)]" : "translate-x-3",
          )}
          style={{
            left: `${((PAD.left + band * active + (active >= points.length / 2 ? (band - barWidth) / 2 - 6 : (band + barWidth) / 2 + 6)) / WIDTH) * 100}%`,
          }}
        >
          <p className="mb-1 font-medium">{selected.label}</p>
          <p className="flex items-center gap-2 text-muted">
            <span className="size-2 rounded-full bg-primary" />
            In
            <span className="money ml-auto pl-4 text-foreground">{formatMoney(selected.income, currency)}</span>
          </p>
          <p className="flex items-center gap-2 text-muted">
            <span className="size-2 rounded-full bg-accent" />
            Out
            <span className="money ml-auto pl-4 text-foreground">{formatMoney(selected.expense, currency)}</span>
          </p>
        </div>
      ) : null}
    </div>
  );
}
