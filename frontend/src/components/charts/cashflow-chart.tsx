"use client";

import { useId } from "react";
import { formatCompact } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface CashflowPoint {
  label: string;
  income: number;
  expense: number;
}

const WIDTH = 720;
const HEIGHT = 236;
const PAD = { top: 18, right: 10, bottom: 28, left: 46 };

function smoothPath(points: Array<{ x: number; y: number }>): string {
  if (!points.length) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  const path = [`M ${points[0].x} ${points[0].y}`];
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    path.push(`C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`);
  }
  return path.join(" ");
}

export function CashflowChart({
  points,
  currency = "GHS",
  className,
}: {
  points: CashflowPoint[];
  currency?: string;
  className?: string;
}) {
  const gradientId = useId().replace(/:/g, "");
  const max = Math.max(1, ...points.flatMap((p) => [p.income, p.expense]));
  const ceiling = max * 1.15;
  const plotWidth = WIDTH - PAD.left - PAD.right;
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const step = points.length > 1 ? plotWidth / (points.length - 1) : 0;
  const x = (index: number) => PAD.left + index * step + (points.length === 1 ? plotWidth / 2 : 0);
  const y = (value: number) => PAD.top + plotHeight - (value / ceiling) * plotHeight;

  const incomePoints = points.map((point, index) => ({ x: x(index), y: y(point.income) }));
  const expensePoints = points.map((point, index) => ({ x: x(index), y: y(point.expense) }));
  const incomePath = smoothPath(incomePoints);
  const expensePath = smoothPath(expensePoints);
  const areaPath = incomePath
    ? `${incomePath} L ${incomePoints[incomePoints.length - 1].x} ${PAD.top + plotHeight} L ${incomePoints[0].x} ${PAD.top + plotHeight} Z`
    : "";
  const grid = [0, 0.33, 0.66, 1];

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className={cn("h-auto w-full", className)}
      role="img"
      aria-label="Money in and money out by month"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.22" />
          <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.01" />
        </linearGradient>
      </defs>

      {grid.map((ratio) => {
        const lineY = PAD.top + plotHeight * ratio;
        return (
          <g key={ratio}>
            <line
              x1={PAD.left}
              x2={WIDTH - PAD.right}
              y1={lineY}
              y2={lineY}
              stroke="var(--line)"
              strokeDasharray={ratio === 1 ? undefined : "3 5"}
              strokeOpacity={ratio === 1 ? 1 : 0.8}
            />
            <text
              x={PAD.left - 8}
              y={lineY + 3.5}
              textAnchor="end"
              fontSize="9.5"
              fill="var(--faint)"
              fontFamily="inherit"
            >
              {formatCompact(ceiling * (1 - ratio), currency).replace(/(\.\d)\d+/, "$1")}
            </text>
          </g>
        );
      })}

      {areaPath ? <path d={areaPath} fill={`url(#${gradientId})`} /> : null}
      <path d={expensePath} fill="none" stroke="var(--accent)" strokeWidth="1.6" strokeDasharray="5 5" strokeOpacity="0.75" />
      <path d={incomePath} fill="none" stroke="var(--primary)" strokeWidth="2.2" strokeLinecap="round" />

      {incomePoints.map((point, index) => (
        <circle
          key={`income-${index}`}
          cx={point.x}
          cy={point.y}
          r={index === incomePoints.length - 1 ? 3.6 : 2.4}
          fill="var(--surface)"
          stroke="var(--primary)"
          strokeWidth="1.8"
        />
      ))}

      {points.map((point, index) => (
        <text
          key={point.label + index}
          x={x(index)}
          y={HEIGHT - 8}
          textAnchor="middle"
          fontSize="9.5"
          fill="var(--faint)"
          fontFamily="inherit"
        >
          {point.label}
        </text>
      ))}
    </svg>
  );
}

export function Sparkline({
  values,
  className,
  tone = "primary",
}: {
  values: number[];
  className?: string;
  tone?: "primary" | "accent" | "danger";
}) {
  const width = 96;
  const height = 30;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const points = values.map((value, index) => ({
    x: (index / Math.max(values.length - 1, 1)) * width,
    y: height - 3 - ((value - min) / span) * (height - 6),
  }));
  const stroke =
    tone === "accent" ? "var(--accent)" : tone === "danger" ? "var(--danger)" : "var(--primary)";
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className={cn("h-7 w-24", className)} aria-hidden>
      <path d={smoothPath(points)} fill="none" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
