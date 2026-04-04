export interface DashboardContextItem {
  id: string;
  kind: "widget" | "text_annotation";
  widgetType: string;
  title: string;
  description: string;
  layout: { x: number; y: number; w: number; h: number };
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
