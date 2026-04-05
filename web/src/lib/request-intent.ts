import type { WidgetData } from "@/app/components/Widget";
import { extractTextAnnotationPlainText } from "@/lib/text-annotation";

type ElementKind = "widget" | "text_annotation";

export type ResolvedTarget = {
  id: string;
  kind: ElementKind;
  confidence: number;
};

export type ResolutionResult =
  | { action: "create_new" }
  | { action: "edit_widget"; target: ResolvedTarget }
  | { action: "edit_text"; target: ResolvedTarget }
  | { action: "edit_text_layout"; target: ResolvedTarget }
  | { action: "ask_click"; reason: string };

const CREATE_PATTERNS = [
  /\b(add|create|build|introduce|generate)\b/i,
  /\bnew\s+(widget|chart|table|panel|note|annotation)\b/i,
];

const EDIT_PATTERNS = [
  /\b(edit|update|change|modify|rewrite|shorten|expand|improve|fix|resize|move|restyle|turn)\b/i,
  /\bmake\s+(this|that|the)\b/i,
];

const TEXT_LAYOUT_PATTERNS = [
  /\bmove\b/i,
  /\breposition\b/i,
  /\bshift\b/i,
  /\bresize\b/i,
  /\bwider\b/i,
  /\bnarrower\b/i,
  /\btaller\b/i,
  /\bwidth\b/i,
  /\bheight\b/i,
  /\btop\b/i,
  /\bbottom\b/i,
  /\bleft\b/i,
  /\bright\b/i,
  /\bmiddle\b/i,
  /\bcenter\b/i,
];

const TEXT_CONTENT_PATTERNS = [
  /\brewrite\b/i,
  /\bshorten\b/i,
  /\bexpand\b/i,
  /\bimprove\b/i,
  /\bclearer\b/i,
  /\bclear up\b/i,
  /\bmore concise\b/i,
  /\bmore direct\b/i,
  /\bstronger\b/i,
  /\bsofter\b/i,
  /\bsharper\b/i,
  /\brephrase\b/i,
];

const TEXT_LAYOUT_OBJECT_PATTERNS = [
  /\bbox\b/i,
  /\btext box\b/i,
  /\bcontainer\b/i,
  /\bframe\b/i,
  /\bannotation\b/i,
  /\bnote\b/i,
];

const TEXT_AMBIGUOUS_SIZE_PATTERNS = [
  /\bbigger\b/i,
  /\blarger\b/i,
  /\bsmaller\b/i,
];

const EXPLICIT_REFERENCE_PATTERNS = [
  /\bthis\s+(widget|note|text|annotation|chart|table)\b/i,
  /\bthat\s+(widget|note|text|annotation|chart|table)\b/i,
];

function compact(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function tokenize(text: string): string[] {
  return compact(text)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3);
}

function inferKind(widget: WidgetData): ElementKind {
  return widget.type === "text" ? "text_annotation" : "widget";
}

function containsRegionReference(prompt: string, layout: WidgetData["layout"], widgets: WidgetData[]) {
  const lower = prompt.toLowerCase();
  const xs = widgets.map((widget) => widget.layout.x);
  const ys = widgets.map((widget) => widget.layout.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const cx = layout.x + layout.w / 2;
  const cy = layout.y + layout.h / 2;
  const horizontal = cx <= minX + (maxX - minX) * 0.33 ? "left" : cx >= minX + (maxX - minX) * 0.66 ? "right" : "center";
  const vertical = cy <= minY + (maxY - minY) * 0.33 ? "top" : cy >= minY + (maxY - minY) * 0.66 ? "bottom" : "middle";

  let score = 0;
  if (lower.includes(horizontal)) score += 15;
  if (lower.includes(vertical)) score += 15;
  if (horizontal === "center" && /\bmiddle|center\b/i.test(lower)) score += 10;
  return score;
}

function scoreWidgetMatch(
  widget: WidgetData,
  prompt: string,
  tokens: Set<string>,
  selectedId: string | null,
  widgets: WidgetData[],
): number {
  const body = widget.type === "text" ? extractTextAnnotationPlainText(widget.code) : widget.code;
  const haystack = `${widget.title} ${widget.description} ${body}`.toLowerCase();
  const kind = inferKind(widget);
  let score = 0;

  for (const token of tokens) {
    if (haystack.includes(token)) score += 20;
  }

  if (selectedId && widget.id === selectedId) score += 45;
  score += containsRegionReference(prompt, widget.layout, widgets);

  if (kind === "text_annotation") {
    if (/\b(note|text|annotation|heading|title)\b/i.test(prompt)) score += 18;
    if (/\bwidget|chart|table|panel\b/i.test(prompt)) score -= 8;
  } else {
    if (/\bwidget|chart|table|panel|graph|card\b/i.test(prompt)) score += 18;
    if (/\bnote|text|annotation|heading|title\b/i.test(prompt)) score -= 8;
  }

  if (widget.title && prompt.toLowerCase().includes(widget.title.toLowerCase())) score += 40;
  return score;
}

export function resolveDashboardRequest(
  widgets: WidgetData[],
  prompt: string,
  selectedId: string | null,
): ResolutionResult {
  const normalized = compact(prompt);
  const hasCreateIntent = CREATE_PATTERNS.some((pattern) => pattern.test(normalized));
  const hasEditIntent = EDIT_PATTERNS.some((pattern) => pattern.test(normalized));
  const hasExplicitReference = EXPLICIT_REFERENCE_PATTERNS.some((pattern) => pattern.test(normalized));

  const tokens = new Set(tokenize(normalized));
  const matches = widgets
    .map((widget) => ({
      widget,
      kind: inferKind(widget),
      score: scoreWidgetMatch(widget, normalized, tokens, selectedId, widgets),
    }))
    .sort((a, b) => b.score - a.score);

  const best = matches[0];
  const second = matches[1];
  const strongMatch = best && best.score >= 45;
  const ambiguousMatch = strongMatch && second && second.score >= best.score - 10;

  if (hasCreateIntent && !hasEditIntent && !hasExplicitReference) {
    return { action: "create_new" };
  }

  if ((hasEditIntent || hasExplicitReference) && !strongMatch) {
    return {
      action: "ask_click",
      reason: "I couldn't tell which existing canvas element you meant. Click it and try again, or say 'create a new one' if you want a new widget.",
    };
  }

  if ((hasEditIntent || hasExplicitReference) && ambiguousMatch) {
    return {
      action: "ask_click",
      reason: "I found more than one possible match for that request. Click the one you want to edit, or name it more specifically.",
    };
  }

  if (strongMatch && best) {
    if (best.kind === "text_annotation") {
      const hasStrongLayoutIntent = TEXT_LAYOUT_PATTERNS.some((pattern) => pattern.test(normalized));
      const hasStrongContentIntent = TEXT_CONTENT_PATTERNS.some((pattern) => pattern.test(normalized));
      const hasAmbiguousSizeIntent = TEXT_AMBIGUOUS_SIZE_PATTERNS.some((pattern) => pattern.test(normalized));
      const referencesLayoutObject = TEXT_LAYOUT_OBJECT_PATTERNS.some((pattern) => pattern.test(normalized));

      if (hasStrongLayoutIntent || (hasAmbiguousSizeIntent && referencesLayoutObject)) {
        return { action: "edit_text_layout", target: { id: best.widget.id, kind: best.kind, confidence: best.score } };
      }

      if (hasAmbiguousSizeIntent && !hasStrongContentIntent) {
        return {
          action: "ask_click",
          reason: "That could mean changing the annotation box or rewriting the text. Say something like 'make the box smaller' or 'make the note shorter' so I can do the right thing.",
        };
      }

      return { action: "edit_text", target: { id: best.widget.id, kind: best.kind, confidence: best.score } };
    }
    return { action: "edit_widget", target: { id: best.widget.id, kind: best.kind, confidence: best.score } };
  }

  return { action: "create_new" };
}
