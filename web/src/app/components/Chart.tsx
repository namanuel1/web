/**
 * Self-contained SVG charting library for the widget runtime.
 * API inspired by Apache ECharts' declarative options pattern.
 * No external dependencies — pure React + SVG.
 */

import React, { useState, useRef, useCallback, useMemo } from "react";

/* ══════════════════════════════════════════════════════════════
   Types — ECharts-inspired option schema
   ══════════════════════════════════════════════════════════════ */

export interface ChartOption {
  xAxis?: AxisOption;
  yAxis?: AxisOption;
  series?: SeriesOption[];
  legend?: LegendOption;
  tooltip?: TooltipOption;
  grid?: GridOption;
  color?: string[];
}

export interface AxisOption {
  type?: "category" | "value";
  data?: (string | number)[];
  name?: string;
  min?: number | "auto";
  max?: number | "auto";
  splitNumber?: number;
  axisLine?: { show?: boolean; lineStyle?: LineStyle };
  axisLabel?: { show?: boolean; rotate?: number; fontSize?: number; color?: string; formatter?: (v: string | number) => string };
  splitLine?: { show?: boolean; lineStyle?: LineStyle };
  axisTick?: { show?: boolean };
}

export interface SeriesOption {
  type: "line" | "bar" | "area" | "pie" | "scatter" | "candlestick";
  name?: string;
  data: SeriesDataItem[];
  color?: string;
  lineStyle?: LineStyle;
  areaStyle?: { color?: string; opacity?: number };
  itemStyle?: { color?: string; borderColor?: string; borderWidth?: number; borderRadius?: number; opacity?: number };
  barWidth?: number | string;
  barGap?: string;
  symbol?: "circle" | "rect" | "triangle" | "diamond" | "none";
  symbolSize?: number;
  smooth?: boolean | number;
  stack?: string;
  label?: { show?: boolean; position?: string; fontSize?: number; color?: string; formatter?: (v: SeriesDataItem) => string };
  radius?: [string | number, string | number];
  center?: [string | number, string | number];
  roseType?: false | "radius" | "area";
  emphasis?: { scale?: boolean; scaleSize?: number; itemStyle?: { color?: string } };
}

export type SeriesDataItem =
  | number
  | null
  | { value: number | number[] | null; name?: string; itemStyle?: { color?: string } }
  | [number, number, number, number]; // candlestick: [open, close, low, high]

interface LineStyle {
  color?: string;
  width?: number;
  type?: "solid" | "dashed" | "dotted";
}

interface LegendOption {
  show?: boolean;
  position?: "top" | "bottom" | "left" | "right";
  data?: string[];
  textStyle?: { color?: string; fontSize?: number };
}

interface TooltipOption {
  show?: boolean;
  trigger?: "item" | "axis";
  formatter?: (params: TooltipParams | TooltipParams[]) => string;
}

interface GridOption {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
  containLabel?: boolean;
}

export interface TooltipParams {
  name: string;
  value: number | number[];
  seriesName: string;
  color: string;
  percent?: number;
}

interface ChartProps {
  option: ChartOption;
  style?: React.CSSProperties;
  className?: string;
  onEvents?: Record<string, (params: TooltipParams) => void>;
}

/* ══════════════════════════════════════════════════════════════
   Constants & palette
   ══════════════════════════════════════════════════════════════ */

const DEFAULT_COLORS = [
  "#E1CA96", "#4ade80", "#60a5fa", "#f87171", "#c084fc",
  "#fb923c", "#22d3ee", "#a3e635", "#f472b6", "#fbbf24",
];

const DEFAULT_GRID: Required<GridOption> = { top: 40, right: 20, bottom: 40, left: 50, containLabel: false };

/* ══════════════════════════════════════════════════════════════
   Utilities — axis scale computation (nice numbers algorithm)
   ══════════════════════════════════════════════════════════════ */

function niceNum(range: number, round: boolean): number {
  const exp = Math.floor(Math.log10(range));
  const frac = range / Math.pow(10, exp);
  let nice: number;
  if (round) {
    if (frac < 1.5) nice = 1;
    else if (frac < 3) nice = 2;
    else if (frac < 7) nice = 5;
    else nice = 10;
  } else {
    if (frac <= 1) nice = 1;
    else if (frac <= 2) nice = 2;
    else if (frac <= 5) nice = 5;
    else nice = 10;
  }
  return nice * Math.pow(10, exp);
}

function computeNiceTicks(minVal: number, maxVal: number, splitNumber = 5): { min: number; max: number; ticks: number[]; step: number } {
  if (minVal === maxVal) {
    const pad = minVal === 0 ? 1 : Math.abs(minVal) * 0.1;
    minVal -= pad;
    maxVal += pad;
  }
  const range = niceNum(maxVal - minVal, false);
  const step = niceNum(range / (splitNumber - 1), true);
  const niceMin = Math.floor(minVal / step) * step;
  const niceMax = Math.ceil(maxVal / step) * step;
  const ticks: number[] = [];
  for (let v = niceMin; v <= niceMax + step * 0.5; v += step) {
    ticks.push(parseFloat(v.toFixed(10)));
  }
  return { min: niceMin, max: niceMax, ticks, step };
}

function extractNumeric(d: SeriesDataItem): number | null {
  if (d == null) return null;
  if (typeof d === "number") return d;
  if (Array.isArray(d)) return d[1]; // scatter [x,y] or candle
  if (typeof d === "object" && d.value != null) {
    return typeof d.value === "number" ? d.value : Array.isArray(d.value) ? d.value[1] : null;
  }
  return null;
}

function extractXY(d: SeriesDataItem): [number, number] | null {
  if (d == null) return null;
  if (Array.isArray(d) && d.length >= 2) return [d[0], d[1]];
  if (typeof d === "object" && !Array.isArray(d) && d.value != null) {
    if (Array.isArray(d.value) && d.value.length >= 2) return [d.value[0], d.value[1]];
  }
  return null;
}

function extractCandle(d: SeriesDataItem): [number, number, number, number] | null {
  if (Array.isArray(d) && d.length === 4) return d as [number, number, number, number];
  if (d != null && typeof d === "object" && !Array.isArray(d) && d.value != null && Array.isArray(d.value) && d.value.length === 4) {
    return d.value as [number, number, number, number];
  }
  return null;
}

function getItemColor(d: SeriesDataItem): string | undefined {
  if (d != null && typeof d === "object" && !Array.isArray(d) && d.itemStyle?.color) {
    return d.itemStyle.color;
  }
  return undefined;
}

function getItemName(d: SeriesDataItem, i: number): string {
  if (d != null && typeof d === "object" && !Array.isArray(d) && d.name) return d.name;
  return String(i);
}

function dashArray(type?: "solid" | "dashed" | "dotted"): string | undefined {
  if (type === "dashed") return "6,3";
  if (type === "dotted") return "2,2";
  return undefined;
}

function formatTick(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1e12) return (v / 1e12).toFixed(1) + "T";
  if (abs >= 1e9) return (v / 1e9).toFixed(1) + "B";
  if (abs >= 1e6) return (v / 1e6).toFixed(1) + "M";
  if (abs >= 1e3) return (v / 1e3).toFixed(1) + "K";
  if (Number.isInteger(v)) return String(v);
  return v.toFixed(2);
}

function pctToNum(v: string | number, total: number): number {
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.endsWith("%")) return (parseFloat(v) / 100) * total;
  return parseFloat(v) || 0;
}

/* ══════════════════════════════════════════════════════════════
   SVG path builders
   ══════════════════════════════════════════════════════════════ */

function buildLinePath(points: ([number, number] | null)[], smooth?: boolean | number): string {
  const valid = points.filter((p): p is [number, number] => p !== null);
  if (valid.length === 0) return "";

  if (smooth && valid.length > 2) {
    const tension = typeof smooth === "number" ? smooth : 0.4;
    let d = `M${valid[0][0]},${valid[0][1]}`;
    for (let i = 0; i < valid.length - 1; i++) {
      const p0 = valid[Math.max(i - 1, 0)];
      const p1 = valid[i];
      const p2 = valid[i + 1];
      const p3 = valid[Math.min(i + 2, valid.length - 1)];
      const cp1x = p1[0] + (p2[0] - p0[0]) * tension / 3;
      const cp1y = p1[1] + (p2[1] - p0[1]) * tension / 3;
      const cp2x = p2[0] - (p3[0] - p1[0]) * tension / 3;
      const cp2y = p2[1] - (p3[1] - p1[1]) * tension / 3;
      d += ` C${cp1x},${cp1y} ${cp2x},${cp2y} ${p2[0]},${p2[1]}`;
    }
    return d;
  }

  return valid.map((p, i) => `${i === 0 ? "M" : "L"}${p[0]},${p[1]}`).join(" ");
}

function buildAreaPath(points: ([number, number] | null)[], baseline: number, smooth?: boolean | number): string {
  const valid = points.filter((p): p is [number, number] => p !== null);
  if (valid.length === 0) return "";

  const linePart = buildLinePath(valid, smooth);
  const last = valid[valid.length - 1];
  const first = valid[0];
  return `${linePart} L${last[0]},${baseline} L${first[0]},${baseline} Z`;
}

function polarToCartesian(cx: number, cy: number, r: number, angle: number): [number, number] {
  return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number): string {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;
  return `M${start[0]},${start[1]} A${r},${r} 0 ${largeArc} 0 ${end[0]},${end[1]}`;
}

function describeSector(cx: number, cy: number, innerR: number, outerR: number, startAngle: number, endAngle: number): string {
  const fullCircle = endAngle - startAngle >= Math.PI * 2 - 0.001;
  if (fullCircle) {
    // Draw two half-circles to avoid SVG arc rendering issues
    const mid = startAngle + Math.PI;
    const d1 = describeSectorHalf(cx, cy, innerR, outerR, startAngle, mid);
    const d2 = describeSectorHalf(cx, cy, innerR, outerR, mid, endAngle);
    return d1 + " " + d2;
  }

  const outerStart = polarToCartesian(cx, cy, outerR, startAngle);
  const outerEnd = polarToCartesian(cx, cy, outerR, endAngle);
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;

  if (innerR <= 0) {
    return [
      `M${outerStart[0]},${outerStart[1]}`,
      `A${outerR},${outerR} 0 ${largeArc} 1 ${outerEnd[0]},${outerEnd[1]}`,
      `L${cx},${cy}`,
      "Z",
    ].join(" ");
  }

  const innerStart = polarToCartesian(cx, cy, innerR, startAngle);
  const innerEnd = polarToCartesian(cx, cy, innerR, endAngle);
  return [
    `M${outerStart[0]},${outerStart[1]}`,
    `A${outerR},${outerR} 0 ${largeArc} 1 ${outerEnd[0]},${outerEnd[1]}`,
    `L${innerEnd[0]},${innerEnd[1]}`,
    `A${innerR},${innerR} 0 ${largeArc} 0 ${innerStart[0]},${innerStart[1]}`,
    "Z",
  ].join(" ");
}

function describeSectorHalf(cx: number, cy: number, innerR: number, outerR: number, startAngle: number, endAngle: number): string {
  const outerStart = polarToCartesian(cx, cy, outerR, startAngle);
  const outerEnd = polarToCartesian(cx, cy, outerR, endAngle);
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;

  if (innerR <= 0) {
    return `M${outerStart[0]},${outerStart[1]} A${outerR},${outerR} 0 ${largeArc} 1 ${outerEnd[0]},${outerEnd[1]} L${cx},${cy} Z`;
  }

  const innerStart = polarToCartesian(cx, cy, innerR, startAngle);
  const innerEnd = polarToCartesian(cx, cy, innerR, endAngle);
  return `M${outerStart[0]},${outerStart[1]} A${outerR},${outerR} 0 ${largeArc} 1 ${outerEnd[0]},${outerEnd[1]} L${innerEnd[0]},${innerEnd[1]} A${innerR},${innerR} 0 ${largeArc} 0 ${innerStart[0]},${innerStart[1]} Z`;
}

/* ══════════════════════════════════════════════════════════════
   Stack computation
   ══════════════════════════════════════════════════════════════ */

interface StackedValues {
  positive: number[];
  negative: number[];
}

function computeStacks(seriesList: SeriesOption[]): Map<string, StackedValues> {
  const stacks = new Map<string, StackedValues>();
  const maxLen = Math.max(...seriesList.map((s) => s.data.length));

  for (const s of seriesList) {
    if (!s.stack) continue;
    if (!stacks.has(s.stack)) {
      stacks.set(s.stack, {
        positive: new Array(maxLen).fill(0),
        negative: new Array(maxLen).fill(0),
      });
    }
  }
  return stacks;
}

/* ══════════════════════════════════════════════════════════════
   Sub-renderers for each series type
   ══════════════════════════════════════════════════════════════ */

interface CartesianContext {
  plotX: number;
  plotY: number;
  plotW: number;
  plotH: number;
  xScale: (i: number) => number;
  yScale: (v: number) => number;
  yMin: number;
  yMax: number;
  baseline: number;
  categoryCount: number;
  barSeriesCount: number;
  barSeriesIndex: number;
  stacks: Map<string, StackedValues>;
}

function renderLineSeries(
  s: SeriesOption,
  ctx: CartesianContext,
  color: string,
  seriesIdx: number,
  tooltip: TooltipState,
): React.ReactNode {
  const isArea = s.type === "area";
  const points: ([number, number] | null)[] = s.data.map((d, i) => {
    const v = extractNumeric(d);
    if (v == null) return null;

    let yVal = v;
    if (s.stack && ctx.stacks.has(s.stack)) {
      const st = ctx.stacks.get(s.stack)!;
      const base = v >= 0 ? st.positive[i] : st.negative[i];
      yVal = base + v;
      if (v >= 0) st.positive[i] = yVal;
      else st.negative[i] = yVal;
    }

    return [ctx.xScale(i), ctx.yScale(yVal)] as [number, number];
  });

  const lineColor = s.lineStyle?.color || color;
  const lineWidth = s.lineStyle?.width ?? 2;
  const path = buildLinePath(points, s.smooth);

  return (
    <g key={`series-${seriesIdx}`}>
      {isArea && (
        <path
          d={buildAreaPath(points, ctx.baseline, s.smooth)}
          fill={s.areaStyle?.color || color}
          opacity={s.areaStyle?.opacity ?? 0.15}
        />
      )}
      <path
        d={path}
        fill="none"
        stroke={lineColor}
        strokeWidth={lineWidth}
        strokeDasharray={dashArray(s.lineStyle?.type)}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {s.symbol !== "none" &&
        points.map((p, i) => {
          if (!p) return null;
          const sz = s.symbolSize ?? 4;
          const itemCol = getItemColor(s.data[i]) || color;
          const isHovered = tooltip.seriesIndex === seriesIdx && tooltip.dataIndex === i;
          return (
            <circle
              key={i}
              cx={p[0]}
              cy={p[1]}
              r={isHovered ? sz * 1.5 : sz / 2}
              fill={itemCol}
              stroke={isHovered ? "#fff" : "none"}
              strokeWidth={isHovered ? 1.5 : 0}
              style={{ cursor: "pointer", transition: "r 0.15s" }}
              onMouseEnter={() => tooltip.set(seriesIdx, i, p[0], p[1])}
              onMouseLeave={() => tooltip.clear()}
            />
          );
        })}
    </g>
  );
}

function renderBarSeries(
  s: SeriesOption,
  ctx: CartesianContext,
  color: string,
  seriesIdx: number,
  tooltip: TooltipState,
): React.ReactNode {
  const totalBarWidth = ctx.plotW / ctx.categoryCount;
  const gap = parseFloat(s.barGap || "30%") / 100;
  const groupWidth = totalBarWidth * (1 - gap * 0.5);
  const singleBarWidth = s.barWidth
    ? typeof s.barWidth === "number"
      ? s.barWidth
      : (parseFloat(s.barWidth) / 100) * groupWidth
    : groupWidth / ctx.barSeriesCount;
  const groupOffset = (totalBarWidth - singleBarWidth * ctx.barSeriesCount) / 2;
  const barOffset = groupOffset + ctx.barSeriesIndex * singleBarWidth;
  const borderRadius = s.itemStyle?.borderRadius ?? 0;

  return (
    <g key={`series-${seriesIdx}`}>
      {s.data.map((d, i) => {
        const v = extractNumeric(d);
        if (v == null) return null;

        let yVal = v;
        let yBase = 0;
        if (s.stack && ctx.stacks.has(s.stack)) {
          const st = ctx.stacks.get(s.stack)!;
          if (v >= 0) {
            yBase = st.positive[i];
            yVal = yBase + v;
            st.positive[i] = yVal;
          } else {
            yBase = st.negative[i];
            yVal = yBase + v;
            st.negative[i] = yVal;
          }
        }

        const x = ctx.xScale(i) - totalBarWidth / 2 + barOffset;
        const yTop = ctx.yScale(Math.max(yVal, yBase));
        const yBot = ctx.yScale(Math.min(yVal, yBase));
        const h = Math.max(yBot - yTop, 0.5);
        const itemCol = getItemColor(d) || s.itemStyle?.color || color;
        const isHovered = tooltip.seriesIndex === seriesIdx && tooltip.dataIndex === i;

        return (
          <rect
            key={i}
            x={x}
            y={yTop}
            width={singleBarWidth}
            height={h}
            rx={borderRadius}
            ry={borderRadius}
            fill={itemCol}
            opacity={s.itemStyle?.opacity ?? (isHovered ? 0.85 : 1)}
            stroke={isHovered ? "#fff" : s.itemStyle?.borderColor || "none"}
            strokeWidth={isHovered ? 1 : s.itemStyle?.borderWidth || 0}
            style={{ cursor: "pointer", transition: "opacity 0.15s" }}
            onMouseEnter={() => tooltip.set(seriesIdx, i, x + singleBarWidth / 2, yTop)}
            onMouseLeave={() => tooltip.clear()}
          />
        );
      })}
      {s.label?.show &&
        s.data.map((d, i) => {
          const v = extractNumeric(d);
          if (v == null) return null;
          const x = ctx.xScale(i) - totalBarWidth / 2 + barOffset + singleBarWidth / 2;
          const y = ctx.yScale(v) - 6;
          const text = s.label?.formatter ? s.label.formatter(d) : formatTick(v);
          return (
            <text key={`lbl-${i}`} x={x} y={y} textAnchor="middle" fontSize={s.label?.fontSize || 10} fill={s.label?.color || "#ACA885"}>
              {text}
            </text>
          );
        })}
    </g>
  );
}

function renderScatterSeries(
  s: SeriesOption,
  ctx: CartesianContext,
  color: string,
  seriesIdx: number,
  tooltip: TooltipState,
): React.ReactNode {
  return (
    <g key={`series-${seriesIdx}`}>
      {s.data.map((d, i) => {
        const pt = extractXY(d);
        if (!pt) {
          // Fall back to category index
          const v = extractNumeric(d);
          if (v == null) return null;
          const px = ctx.xScale(i);
          const py = ctx.yScale(v);
          const sz = s.symbolSize ?? 6;
          const itemCol = getItemColor(d) || color;
          const isHovered = tooltip.seriesIndex === seriesIdx && tooltip.dataIndex === i;
          return (
            <circle
              key={i}
              cx={px}
              cy={py}
              r={isHovered ? sz * 1.3 : sz / 2}
              fill={itemCol}
              opacity={s.itemStyle?.opacity ?? 0.8}
              style={{ cursor: "pointer", transition: "r 0.15s" }}
              onMouseEnter={() => tooltip.set(seriesIdx, i, px, py)}
              onMouseLeave={() => tooltip.clear()}
            />
          );
        }
        const px = ctx.plotX + ((pt[0] - ctx.yMin) / (ctx.yMax - ctx.yMin)) * ctx.plotW; // x uses its own scale
        const py = ctx.yScale(pt[1]);
        const sz = s.symbolSize ?? 6;
        const itemCol = getItemColor(d) || color;
        const isHovered = tooltip.seriesIndex === seriesIdx && tooltip.dataIndex === i;
        return (
          <circle
            key={i}
            cx={px}
            cy={py}
            r={isHovered ? sz * 1.3 : sz / 2}
            fill={itemCol}
            opacity={s.itemStyle?.opacity ?? 0.8}
            style={{ cursor: "pointer", transition: "r 0.15s" }}
            onMouseEnter={() => tooltip.set(seriesIdx, i, px, py)}
            onMouseLeave={() => tooltip.clear()}
          />
        );
      })}
    </g>
  );
}

function renderCandlestickSeries(
  s: SeriesOption,
  ctx: CartesianContext,
  _color: string,
  seriesIdx: number,
  tooltip: TooltipState,
): React.ReactNode {
  const totalBarWidth = ctx.plotW / ctx.categoryCount;
  const bodyWidth = totalBarWidth * 0.6;

  return (
    <g key={`series-${seriesIdx}`}>
      {s.data.map((d, i) => {
        const candle = extractCandle(d);
        if (!candle) return null;
        const [open, close, low, high] = candle;
        const bullish = close >= open;
        const col = getItemColor(d) || (bullish ? "#4ade80" : "#f87171");
        const x = ctx.xScale(i);
        const yOpen = ctx.yScale(open);
        const yClose = ctx.yScale(close);
        const yHigh = ctx.yScale(high);
        const yLow = ctx.yScale(low);
        const bodyTop = Math.min(yOpen, yClose);
        const bodyH = Math.max(Math.abs(yOpen - yClose), 1);
        const isHovered = tooltip.seriesIndex === seriesIdx && tooltip.dataIndex === i;

        return (
          <g
            key={i}
            style={{ cursor: "pointer" }}
            onMouseEnter={() => tooltip.set(seriesIdx, i, x, bodyTop)}
            onMouseLeave={() => tooltip.clear()}
          >
            {/* Wick */}
            <line x1={x} x2={x} y1={yHigh} y2={yLow} stroke={col} strokeWidth={1} />
            {/* Body */}
            <rect
              x={x - bodyWidth / 2}
              y={bodyTop}
              width={bodyWidth}
              height={bodyH}
              fill={bullish ? col : col}
              fillOpacity={bullish ? 0.3 : 0.8}
              stroke={col}
              strokeWidth={isHovered ? 1.5 : 1}
            />
          </g>
        );
      })}
    </g>
  );
}

/* ── Pie renderer ──────────────────────────────────────────── */

interface PieContext {
  cx: number;
  cy: number;
  innerR: number;
  outerR: number;
}

function renderPieSeries(
  s: SeriesOption,
  pieCtx: PieContext,
  colors: string[],
  seriesIdx: number,
  tooltip: TooltipState,
  svgW: number,
  svgH: number,
): React.ReactNode {
  const { cx, cy, innerR, outerR } = pieCtx;
  const items = s.data.map((d, i) => ({
    value: extractNumeric(d) ?? 0,
    name: getItemName(d, i),
    color: getItemColor(d) || colors[i % colors.length],
    raw: d,
  }));
  const total = items.reduce((sum, it) => sum + Math.abs(it.value), 0);
  if (total === 0) return null;

  let angle = -Math.PI / 2;
  const scaleEmphasis = s.emphasis?.scale !== false;
  const scaleSize = s.emphasis?.scaleSize ?? 6;

  return (
    <g key={`series-${seriesIdx}`}>
      {items.map((item, i) => {
        const pct = item.value / total;
        const sliceAngle = pct * Math.PI * 2;
        const startAngle = angle;
        const endAngle = angle + sliceAngle;
        angle = endAngle;

        const r = s.roseType === "radius" ? innerR + (outerR - innerR) * (item.value / Math.max(...items.map((it) => it.value))) : outerR;
        const isHovered = tooltip.seriesIndex === seriesIdx && tooltip.dataIndex === i;
        const hoverR = scaleEmphasis && isHovered ? r + scaleSize : r;

        const midAngle = (startAngle + endAngle) / 2;
        const labelR = hoverR + 14;
        const [lx, ly] = polarToCartesian(cx, cy, labelR, midAngle);

        return (
          <g key={i}>
            <path
              d={describeSector(cx, cy, innerR, hoverR, startAngle, endAngle)}
              fill={isHovered && s.emphasis?.itemStyle?.color ? s.emphasis.itemStyle.color : item.color}
              opacity={isHovered ? 1 : 0.9}
              style={{ cursor: "pointer", transition: "d 0.2s, opacity 0.15s" }}
              onMouseEnter={() => tooltip.set(seriesIdx, i, cx, cy)}
              onMouseLeave={() => tooltip.clear()}
            />
            {s.label?.show !== false && pct > 0.04 && (
              <text
                x={lx}
                y={ly}
                textAnchor={lx > cx ? "start" : "end"}
                dominantBaseline="central"
                fontSize={s.label?.fontSize || 10}
                fill={s.label?.color || "#ACA885"}
              >
                {item.name} {(pct * 100).toFixed(1)}%
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}

/* ══════════════════════════════════════════════════════════════
   Tooltip state helper
   ══════════════════════════════════════════════════════════════ */

interface TooltipState {
  seriesIndex: number | null;
  dataIndex: number | null;
  x: number;
  y: number;
  set: (si: number, di: number, x: number, y: number) => void;
  clear: () => void;
}

function useTooltipState(): TooltipState {
  const [state, setState] = useState<{ si: number | null; di: number | null; x: number; y: number }>({
    si: null,
    di: null,
    x: 0,
    y: 0,
  });
  const set = useCallback((si: number, di: number, x: number, y: number) => setState({ si, di, x, y }), []);
  const clear = useCallback(() => setState({ si: null, di: null, x: 0, y: 0 }), []);
  return { seriesIndex: state.si, dataIndex: state.di, x: state.x, y: state.y, set, clear };
}

/* ══════════════════════════════════════════════════════════════
   Tooltip bubble
   ══════════════════════════════════════════════════════════════ */

function TooltipBubble({
  tooltip,
  option,
  colors,
  svgW,
}: {
  tooltip: TooltipState;
  option: ChartOption;
  colors: string[];
  svgW: number;
}) {
  if (option.tooltip?.show === false) return null;
  if (tooltip.seriesIndex == null || tooltip.dataIndex == null) return null;
  const si = tooltip.seriesIndex;
  const di = tooltip.dataIndex;
  const s = option.series?.[si];
  if (!s) return null;

  const d = s.data[di];
  const val = extractNumeric(d);
  const name = getItemName(d, di);
  const seriesName = s.name || `Series ${si}`;
  const color = getItemColor(d) || s.color || s.itemStyle?.color || colors[si % colors.length];

  // Category name from xAxis
  const catName = option.xAxis?.data?.[di];
  const displayName = catName != null ? String(catName) : name;

  let text: string;
  if (option.tooltip?.formatter) {
    const params: TooltipParams = { name: displayName, value: val ?? 0, seriesName, color };
    const result = option.tooltip.formatter(params);
    text = result;
  } else if (s.type === "candlestick") {
    const candle = extractCandle(d);
    text = candle
      ? `${displayName}\nO: ${candle[0]}  C: ${candle[1]}\nL: ${candle[2]}  H: ${candle[3]}`
      : `${displayName}: ${val}`;
  } else if (s.type === "pie") {
    const total = s.data.reduce((sum: number, dd) => sum + (extractNumeric(dd) ?? 0), 0);
    const pct = total > 0 && val != null ? ((val / total) * 100).toFixed(1) : "0";
    text = `${name}: ${val != null ? formatTick(val) : "—"} (${pct}%)`;
  } else {
    text = `${seriesName}: ${val != null ? formatTick(val) : "—"}`;
  }

  const left = tooltip.x > svgW / 2;
  const lines = text.split("\n");

  return (
    <g transform={`translate(${tooltip.x + (left ? -10 : 10)}, ${tooltip.y - 10})`} style={{ pointerEvents: "none" }}>
      <rect
        x={left ? -lines.reduce((mx, l) => Math.max(mx, l.length), 0) * 6.5 - 16 : 0}
        y={-8}
        width={lines.reduce((mx, l) => Math.max(mx, l.length), 0) * 6.5 + 16}
        height={lines.length * 16 + 12}
        rx={4}
        fill="#1c261b"
        fillOpacity={0.95}
        stroke="#3a4a3a"
        strokeWidth={0.5}
      />
      <circle cx={left ? -8 : 8} cy={lines.length * 8} r={4} fill={color} />
      {lines.map((line, li) => (
        <text
          key={li}
          x={left ? -lines.reduce((mx, l) => Math.max(mx, l.length), 0) * 6.5 - 16 + 20 : 20}
          y={li * 16 + 8}
          fontSize={11}
          fill="#e0e0e0"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          {line}
        </text>
      ))}
    </g>
  );
}

/* ══════════════════════════════════════════════════════════════
   Axis crosshair (for axis-trigger tooltips)
   ══════════════════════════════════════════════════════════════ */

function AxisCrosshair({
  tooltip,
  option,
  plotX,
  plotY,
  plotH,
  xScale,
}: {
  tooltip: TooltipState;
  option: ChartOption;
  plotX: number;
  plotY: number;
  plotH: number;
  xScale: (i: number) => number;
}) {
  if (option.tooltip?.show === false || option.tooltip?.trigger !== "axis") return null;
  if (tooltip.dataIndex == null) return null;
  const x = xScale(tooltip.dataIndex);
  return <line x1={x} x2={x} y1={plotY} y2={plotY + plotH} stroke="#ACA885" strokeOpacity={0.2} strokeWidth={1} strokeDasharray="3,2" />;
}

/* ══════════════════════════════════════════════════════════════
   Legend
   ══════════════════════════════════════════════════════════════ */

function Legend({
  option,
  colors,
  svgW,
  top,
}: {
  option: ChartOption;
  colors: string[];
  svgW: number;
  top: number;
}) {
  if (option.legend?.show === false || !option.series) return null;
  const items = option.series
    .filter((s) => s.name)
    .map((s, i) => ({
      name: s.name!,
      color: s.color || s.itemStyle?.color || colors[i % colors.length],
      type: s.type,
    }));
  if (items.length === 0) return null;

  const fontSize = option.legend?.textStyle?.fontSize || 11;
  const textColor = option.legend?.textStyle?.color || "#ACA885";
  const itemWidth = 100;
  const totalW = items.length * itemWidth;
  const startX = (svgW - totalW) / 2;

  return (
    <g>
      {items.map((item, i) => {
        const x = startX + i * itemWidth;
        return (
          <g key={i} transform={`translate(${x}, ${top})`}>
            {item.type === "line" || item.type === "area" ? (
              <>
                <line x1={0} y1={6} x2={16} y2={6} stroke={item.color} strokeWidth={2} />
                <circle cx={8} cy={6} r={3} fill={item.color} />
              </>
            ) : (
              <rect x={0} y={2} width={12} height={8} rx={1} fill={item.color} />
            )}
            <text x={20} y={10} fontSize={fontSize} fill={textColor} fontFamily="system-ui, -apple-system, sans-serif">
              {item.name}
            </text>
          </g>
        );
      })}
    </g>
  );
}

/* ══════════════════════════════════════════════════════════════
   Main Chart component
   ══════════════════════════════════════════════════════════════ */

export default function Chart({ option, style, className }: ChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const tooltip = useTooltipState();
  const colors = option.color || DEFAULT_COLORS;

  // Use a resize observer to get actual container dimensions
  const [dims, setDims] = useState<{ w: number; h: number }>({ w: 400, h: 300 });
  const resizeRef = useRef<ResizeObserver | null>(null);

  const containerCallback = useCallback(
    (node: HTMLDivElement | null) => {
      if (resizeRef.current) {
        resizeRef.current.disconnect();
        resizeRef.current = null;
      }
      if (node) {
        containerRef.current = node;
        const rect = node.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          setDims({ w: rect.width, h: rect.height });
        }
        resizeRef.current = new ResizeObserver((entries) => {
          const entry = entries[0];
          if (entry) {
            const { width, height } = entry.contentRect;
            if (width > 0 && height > 0) {
              setDims({ w: width, h: height });
            }
          }
        });
        resizeRef.current.observe(node);
      }
    },
    [],
  );

  const svgW = dims.w;
  const svgH = dims.h;

  // Determine if this is a pie-only chart
  const seriesList = option.series || [];
  const isPieOnly = seriesList.length > 0 && seriesList.every((s) => s.type === "pie");

  const rendered = useMemo(() => {
    if (isPieOnly) {
      return renderPieChart(option, seriesList, colors, svgW, svgH, tooltip);
    }
    return renderCartesianChart(option, seriesList, colors, svgW, svgH, tooltip);
  // We include tooltip state in deps so hover triggers re-render
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [option, seriesList, colors, svgW, svgH, tooltip.seriesIndex, tooltip.dataIndex]);

  return (
    <div
      ref={containerCallback}
      className={className}
      style={{ width: "100%", height: "100%", ...style }}
    >
      <svg
        width={svgW}
        height={svgH}
        viewBox={`0 0 ${svgW} ${svgH}`}
        style={{ display: "block", overflow: "visible" }}
        fontFamily="system-ui, -apple-system, sans-serif"
      >
        {rendered}
        <TooltipBubble tooltip={tooltip} option={option} colors={colors} svgW={svgW} />
      </svg>
    </div>
  );
}

/* ── Cartesian chart (line, bar, area, scatter, candlestick) ── */

function renderCartesianChart(
  option: ChartOption,
  seriesList: SeriesOption[],
  colors: string[],
  svgW: number,
  svgH: number,
  tooltip: TooltipState,
): React.ReactNode {
  const grid = { ...DEFAULT_GRID, ...option.grid };
  const hasLegend = option.legend?.show !== false && seriesList.some((s) => s.name);
  if (hasLegend && !option.grid?.top) grid.top = Math.max(grid.top, 50);

  const plotX = grid.left;
  const plotY = grid.top;
  const plotW = svgW - grid.left - grid.right;
  const plotH = svgH - grid.top - grid.bottom;

  if (plotW <= 0 || plotH <= 0) return null;

  // xAxis
  const xAxis = option.xAxis || {};
  const isCategory = xAxis.type !== "value";
  const categories = xAxis.data || [];
  const categoryCount = isCategory
    ? Math.max(categories.length, ...seriesList.map((s) => s.data.length))
    : Math.max(...seriesList.map((s) => s.data.length));

  const xScale = (i: number) => {
    if (categoryCount <= 1) return plotX + plotW / 2;
    return plotX + (i / (categoryCount - 1)) * plotW;
  };

  // yAxis — compute from data
  const yAxis = option.yAxis || {};
  let dataMin = Infinity;
  let dataMax = -Infinity;

  // For candlestick, include all OHLC values
  for (const s of seriesList) {
    for (const d of s.data) {
      if (s.type === "candlestick") {
        const c = extractCandle(d);
        if (c) { for (const v of c) { dataMin = Math.min(dataMin, v); dataMax = Math.max(dataMax, v); } }
      } else {
        const v = extractNumeric(d);
        if (v != null) { dataMin = Math.min(dataMin, v); dataMax = Math.max(dataMax, v); }
      }
    }
  }

  // Account for stacking
  const stacks = computeStacks(seriesList);
  if (stacks.size > 0) {
    const tempStacks = computeStacks(seriesList);
    for (const s of seriesList) {
      if (!s.stack || !tempStacks.has(s.stack)) continue;
      const st = tempStacks.get(s.stack)!;
      for (let i = 0; i < s.data.length; i++) {
        const v = extractNumeric(s.data[i]);
        if (v == null) continue;
        if (v >= 0) { st.positive[i] += v; dataMax = Math.max(dataMax, st.positive[i]); }
        else { st.negative[i] += v; dataMin = Math.min(dataMin, st.negative[i]); }
      }
    }
  }

  if (!isFinite(dataMin)) dataMin = 0;
  if (!isFinite(dataMax)) dataMax = 100;

  // Include zero for bar charts
  const hasBar = seriesList.some((s) => s.type === "bar" || s.type === "candlestick");
  if (hasBar && dataMin > 0) dataMin = 0;

  const forcedMin = yAxis.min != null && yAxis.min !== "auto" ? yAxis.min : undefined;
  const forcedMax = yAxis.max != null && yAxis.max !== "auto" ? yAxis.max : undefined;

  const { min: niceMin, max: niceMax, ticks } = computeNiceTicks(
    forcedMin ?? dataMin,
    forcedMax ?? dataMax,
    yAxis.splitNumber ?? 5,
  );

  const yMin = forcedMin ?? niceMin;
  const yMax = forcedMax ?? niceMax;
  const yRange = yMax - yMin || 1;
  const yScale = (v: number) => plotY + plotH - ((v - yMin) / yRange) * plotH;
  const baseline = yScale(Math.max(0, yMin));

  // Separate bar series for offset calculation
  const barSeries = seriesList.filter((s) => s.type === "bar");
  const barStacks = new Set(barSeries.filter((s) => s.stack).map((s) => s.stack));
  const barSeriesCount = barStacks.size + barSeries.filter((s) => !s.stack).length || 1;

  // Reset stacks for actual rendering
  const renderStacks = computeStacks(seriesList);

  let barIdx = 0;
  const barStackIdx = new Map<string, number>();

  return (
    <>
      {/* Grid lines */}
      {yAxis.splitLine?.show !== false &&
        ticks.map((t, i) => (
          <line
            key={`gl-${i}`}
            x1={plotX}
            x2={plotX + plotW}
            y1={yScale(t)}
            y2={yScale(t)}
            stroke={yAxis.splitLine?.lineStyle?.color || "#2B362B"}
            strokeWidth={yAxis.splitLine?.lineStyle?.width || 0.5}
            strokeDasharray={dashArray(yAxis.splitLine?.lineStyle?.type)}
          />
        ))}

      {/* Y axis labels */}
      {yAxis.axisLabel?.show !== false &&
        ticks.map((t, i) => (
          <text
            key={`yl-${i}`}
            x={plotX - 8}
            y={yScale(t)}
            textAnchor="end"
            dominantBaseline="central"
            fontSize={yAxis.axisLabel?.fontSize || 10}
            fill={yAxis.axisLabel?.color || "#626C66"}
          >
            {yAxis.axisLabel?.formatter ? yAxis.axisLabel.formatter(t) : formatTick(t)}
          </text>
        ))}

      {/* Y axis name */}
      {yAxis.name && (
        <text
          x={plotX - 8}
          y={plotY - 12}
          textAnchor="end"
          fontSize={10}
          fill="#626C66"
        >
          {yAxis.name}
        </text>
      )}

      {/* X axis line */}
      {xAxis.axisLine?.show !== false && (
        <line x1={plotX} x2={plotX + plotW} y1={plotY + plotH} y2={plotY + plotH} stroke={xAxis.axisLine?.lineStyle?.color || "#2B362B"} strokeWidth={1} />
      )}

      {/* X axis labels */}
      {xAxis.axisLabel?.show !== false &&
        Array.from({ length: categoryCount }).map((_, i) => {
          const label = categories[i] != null ? String(categories[i]) : String(i);
          const x = xScale(i);
          const rotate = xAxis.axisLabel?.rotate || 0;
          // Skip some labels if too crowded
          const maxLabels = Math.floor(plotW / 50);
          if (categoryCount > maxLabels && i % Math.ceil(categoryCount / maxLabels) !== 0 && i !== categoryCount - 1) return null;
          return (
            <text
              key={`xl-${i}`}
              x={x}
              y={plotY + plotH + 16}
              textAnchor={rotate ? "end" : "middle"}
              dominantBaseline="central"
              fontSize={xAxis.axisLabel?.fontSize || 10}
              fill={xAxis.axisLabel?.color || "#626C66"}
              transform={rotate ? `rotate(${rotate}, ${x}, ${plotY + plotH + 16})` : undefined}
            >
              {xAxis.axisLabel?.formatter ? xAxis.axisLabel.formatter(label) : label}
            </text>
          );
        })}

      {/* X axis name */}
      {xAxis.name && (
        <text
          x={plotX + plotW}
          y={plotY + plotH + 32}
          textAnchor="end"
          fontSize={10}
          fill="#626C66"
        >
          {xAxis.name}
        </text>
      )}

      {/* Crosshair */}
      <AxisCrosshair tooltip={tooltip} option={option} plotX={plotX} plotY={plotY} plotH={plotH} xScale={xScale} />

      {/* Series */}
      {seriesList.map((s, si) => {
        const color = s.color || s.itemStyle?.color || colors[si % colors.length];
        const ctx: CartesianContext = {
          plotX, plotY, plotW, plotH, xScale, yScale, yMin, yMax, baseline, categoryCount,
          barSeriesCount,
          barSeriesIndex: 0,
          stacks: renderStacks,
        };

        switch (s.type) {
          case "line":
          case "area":
            return renderLineSeries(s, ctx, color, si, tooltip);
          case "bar": {
            let bi: number;
            if (s.stack && barStackIdx.has(s.stack)) {
              bi = barStackIdx.get(s.stack)!;
            } else {
              bi = barIdx++;
              if (s.stack) barStackIdx.set(s.stack, bi);
            }
            ctx.barSeriesIndex = bi;
            return renderBarSeries(s, ctx, color, si, tooltip);
          }
          case "scatter":
            return renderScatterSeries(s, ctx, color, si, tooltip);
          case "candlestick":
            return renderCandlestickSeries(s, ctx, color, si, tooltip);
          default:
            return null;
        }
      })}

      {/* Legend */}
      {hasLegend && <Legend option={option} colors={colors} svgW={svgW} top={12} />}
    </>
  );
}

/* ── Pie chart layout ─────────────────────────────────────── */

function renderPieChart(
  option: ChartOption,
  seriesList: SeriesOption[],
  colors: string[],
  svgW: number,
  svgH: number,
  tooltip: TooltipState,
): React.ReactNode {
  return (
    <>
      {seriesList.map((s, si) => {
        const center = s.center || ["50%", "50%"];
        const radius = s.radius || [0, "70%"];
        const cx = pctToNum(center[0], svgW);
        const cy = pctToNum(center[1], svgH);
        const maxR = Math.min(svgW, svgH) / 2;
        const innerR = pctToNum(radius[0], maxR);
        const outerR = pctToNum(radius[1], maxR);

        return renderPieSeries(s, { cx, cy, innerR, outerR }, colors, si, tooltip, svgW, svgH);
      })}
    </>
  );
}
