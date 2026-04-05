import type { WidgetData } from "@/app/components/Widget";
import { extractTextAnnotationPlainText } from "@/lib/text-annotation";

const MAX_TEXT_PREVIEW = 1200;
const MAX_WIDGET_DESCRIPTION = 240;
const MAX_PRIORITY_ITEMS = 12;
const MAX_OBJECTIVE_HINTS = 6;

export interface DashboardContextItem {
  id: string;
  kind: "widget" | "text_annotation";
  widgetType: WidgetData["type"] | "unknown";
  title: string;
  description: string;
  layout: WidgetData["layout"];
  region: string;
  textContent?: string;
  textRole?: "heading" | "instruction" | "note";
}

export interface DashboardContextPayload {
  version: 1;
  requestPrompt: string;
  editingWidgetId: string | null;
  totals: {
    elements: number;
    widgets: number;
    textAnnotations: number;
  };
  visibleRegions: string[];
  objectiveHints: string[];
  omittedItemCount: number;
  focalRegion: string | null;
  items: DashboardContextItem[];
}

function tokenize(text: string): string[] {
  return compactWhitespace(text)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3);
}

function getCenter(layout: WidgetData["layout"]) {
  return {
    x: layout.x + layout.w / 2,
    y: layout.y + layout.h / 2,
  };
}

function distanceBetween(a: WidgetData["layout"], b: WidgetData["layout"]): number {
  const ca = getCenter(a);
  const cb = getCenter(b);
  return Math.hypot(ca.x - cb.x, ca.y - cb.y);
}

function clip(text: string, maxLength: number): string {
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
}

function compactWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function inferTextRole(text: string): "heading" | "instruction" | "note" {
  const compact = compactWhitespace(text);
  if (!compact) return "note";
  const words = compact.split(" ");
  if (compact.length <= 70 && words.length <= 8 && !/[.!?]$/.test(compact)) {
    return "heading";
  }
  if (/^(build|show|compare|track|focus|watch|use|add|note)\b/i.test(compact) || compact.endsWith(":")) {
    return "instruction";
  }
  return "note";
}

function getRegion(
  layout: WidgetData["layout"],
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
): string {
  const width = Math.max(bounds.maxX - bounds.minX, 1);
  const height = Math.max(bounds.maxY - bounds.minY, 1);
  const cx = layout.x + layout.w / 2;
  const cy = layout.y + layout.h / 2;
  const nx = (cx - bounds.minX) / width;
  const ny = (cy - bounds.minY) / height;

  const horizontal = nx < 0.33 ? "left" : nx > 0.66 ? "right" : "center";
  const vertical = ny < 0.33 ? "top" : ny > 0.66 ? "bottom" : "middle";
  return `${vertical}-${horizontal}`;
}

export function buildDashboardContext(
  widgets: WidgetData[],
  editingWidgetId: string | null,
  requestPrompt: string,
): DashboardContextPayload {
  if (widgets.length === 0) {
    return {
      version: 1,
      requestPrompt,
      editingWidgetId,
      totals: { elements: 0, widgets: 0, textAnnotations: 0 },
      visibleRegions: [],
      objectiveHints: [],
      omittedItemCount: 0,
      focalRegion: null,
      items: [],
    };
  }

  const bounds = widgets.reduce(
    (acc, widget) => ({
      minX: Math.min(acc.minX, widget.layout.x),
      maxX: Math.max(acc.maxX, widget.layout.x + widget.layout.w),
      minY: Math.min(acc.minY, widget.layout.y),
      maxY: Math.max(acc.maxY, widget.layout.y + widget.layout.h),
    }),
    {
      minX: Number.POSITIVE_INFINITY,
      maxX: Number.NEGATIVE_INFINITY,
      minY: Number.POSITIVE_INFINITY,
      maxY: Number.NEGATIVE_INFINITY,
    },
  );

  const items: DashboardContextItem[] = widgets.map((widget) => {
    const region = getRegion(widget.layout, bounds);
    const isText = widget.type === "text";
    const textContent = isText ? clip(compactWhitespace(extractTextAnnotationPlainText(widget.code || "")), MAX_TEXT_PREVIEW) : undefined;
    return {
      id: widget.id,
      kind: isText ? "text_annotation" : "widget",
      widgetType: widget.type || "unknown",
      title: compactWhitespace(widget.title || "Untitled"),
      description: clip(compactWhitespace(widget.description || ""), MAX_WIDGET_DESCRIPTION),
      layout: widget.layout,
      region,
      textContent,
      textRole: textContent ? inferTextRole(textContent) : undefined,
    };
  });

  const promptTokens = new Set(tokenize(requestPrompt));
  const focalItem = editingWidgetId
    ? items.find((item) => item.id === editingWidgetId) ?? null
    : null;

  const prioritizedItems = [...items]
    .map((item, index) => {
      let score = 0;
      const haystack = `${item.title} ${item.description} ${item.textContent || ""}`.toLowerCase();

      if (item.id === editingWidgetId) score += 1000;
      if (item.kind === "text_annotation") score += 80;
      if (item.textRole === "instruction") score += 30;
      if (item.textRole === "heading") score += 20;

      for (const token of promptTokens) {
        if (haystack.includes(token)) score += 25;
      }

      if (focalItem && item.id !== focalItem.id) {
        const distance = distanceBetween(item.layout, focalItem.layout);
        score += Math.max(0, 220 - Math.min(distance, 220)) / 4;
        if (item.region === focalItem.region) score += 18;
      }

      if (!focalItem && item.kind === "widget") {
        score += 10;
      }

      return { item, index, score };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.index - b.index;
    });

  const selectedItems = prioritizedItems
    .slice(0, MAX_PRIORITY_ITEMS)
    .map((entry) => entry.item);

  const visibleRegions = Array.from(new Set(selectedItems.map((item) => item.region)));
  const objectiveHints = prioritizedItems
    .map((entry) => entry.item)
    .filter((item) => item.kind === "text_annotation" && item.textContent)
    .map((item) => item.textContent!)
    .slice(0, MAX_OBJECTIVE_HINTS);

  return {
    version: 1,
    requestPrompt,
    editingWidgetId,
    totals: {
      elements: items.length,
      widgets: items.filter((item) => item.kind === "widget").length,
      textAnnotations: items.filter((item) => item.kind === "text_annotation").length,
    },
    visibleRegions,
    objectiveHints,
    omittedItemCount: Math.max(0, items.length - selectedItems.length),
    focalRegion: focalItem?.region ?? null,
    items: selectedItems,
  };
}

export function formatDashboardContextForPrompt(input: unknown): string {
  if (!input || typeof input !== "object") {
    return typeof input === "string" && input.trim() ? input : "Empty dashboard - no widgets yet.";
  }

  const context = input as Partial<DashboardContextPayload>;
  if (!Array.isArray(context.items) || !context.totals) {
    return "Empty dashboard - no widgets yet.";
  }

  if (context.items.length === 0) {
    return "Empty dashboard - no widgets yet.";
  }

  const lines: string[] = [];
  lines.push("Dashboard overview:");
  lines.push(
    `- ${context.totals.widgets} widgets, ${context.totals.textAnnotations} text annotations, ${context.totals.elements} total elements.`,
  );
  lines.push(
    `- Occupied regions: ${(context.visibleRegions && context.visibleRegions.length > 0) ? context.visibleRegions.join(", ") : "unknown"}.`,
  );
  if (typeof context.omittedItemCount === "number" && context.omittedItemCount > 0) {
    lines.push(`- ${context.omittedItemCount} lower-priority dashboard elements were omitted from this summary to keep focus on the most relevant context.`);
  }
  if (context.focalRegion) {
    lines.push(`- Current focal region: ${context.focalRegion}.`);
  }

  if (context.editingWidgetId) {
    lines.push(`- The user is editing widget ${context.editingWidgetId}. Prefer modifying that element instead of adding a duplicate.`);
  } else {
    lines.push("- The user is adding a new element unless their request explicitly refers to an existing widget.");
  }

  if (context.objectiveHints && context.objectiveHints.length > 0) {
    lines.push("Objective hints from canvas text:");
    for (const hint of context.objectiveHints) {
      lines.push(`- ${hint}`);
    }
  }

  const textItems = context.items.filter((item) => item.kind === "text_annotation");
  if (textItems.length > 0) {
    lines.push("Text annotations on canvas:");
    for (const item of textItems) {
      lines.push(
        `- [${item.id}] ${item.textRole || "note"} at ${item.region}, ${item.layout.w}x${item.layout.h}: ${item.textContent || item.description}`,
      );
    }
  }

  const widgetItems = context.items.filter((item) => item.kind === "widget");
  if (widgetItems.length > 0) {
    lines.push("Existing widgets:");
    for (const item of widgetItems) {
      lines.push(
        `- [${item.id}] ${item.widgetType || "unknown"} widget "${item.title}" at ${item.region}, ${item.layout.w}x${item.layout.h}. Purpose: ${item.description || "No description provided."}`,
      );
    }
  }

  lines.push("Use this context to avoid duplicates, follow nearby text guidance, and fit the new widget into the current dashboard structure.");
  return lines.join("\n");
}
