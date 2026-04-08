"use client";

import type {
  AnalyticsEventName,
  AnalyticsEventParams,
  AnalyticsParamName,
  AnalyticsPrimitive,
  AnalyticsUserProperties,
  AnalyticsUserPropertyName,
  PageType,
} from "./types";

type SearchParamsLike = {
  forEach: (callback: (value: string, key: string) => void) => void;
};

const SAFE_QUERY_PARAM_KEYS = new Set(["checkout", "plan"]);

const MAX_EVENT_VALUE_LENGTH: Partial<Record<AnalyticsParamName, number>> = {
  app_env: 24,
  attachment_count: 12,
  auth_flow: 24,
  auth_method: 24,
  checkout_origin: 24,
  cta_name: 64,
  dashboard_count_bucket: 16,
  delete_surface: 24,
  destination: 128,
  editing_mode: 24,
  engagement_type: 32,
  error_type: 32,
  layout_action: 24,
  page_location: 256,
  page_path: 160,
  page_title: 120,
  page_type: 32,
  plan_key: 32,
  plan_tier: 24,
  previous_tool_name: 24,
  result_status: 24,
  source_surface: 48,
  subscription_status: 24,
  tool_name: 24,
  widget_count_bucket: 16,
  widget_type: 16,
};

const MAX_USER_PROPERTY_VALUE_LENGTH: Record<AnalyticsUserPropertyName, number> = {
  auth_provider: 24,
  email_verified: 8,
  subscription_status: 24,
  has_used_trial: 8,
};

const BANNED_PARAM_KEYS = new Set([
  "prompt",
  "dashboard_id",
  "widget_id",
  "dashboard_name",
  "user_email",
  "session_id",
  "token",
  "secret",
  "code",
  "html",
  "content",
]);

const EVENT_PARAM_ALLOWLIST: Record<AnalyticsEventName, readonly AnalyticsParamName[]> = {
  cta_click: ["app_env", "cta_name", "destination", "logged_in", "plan_key", "plan_tier", "source_surface"],
  sign_up_start: ["app_env", "auth_method", "plan_key", "source_surface"],
  sign_up_complete: ["app_env", "auth_method", "plan_key"],
  login_start: ["app_env", "auth_method", "plan_key", "source_surface"],
  login_complete: ["app_env", "auth_method", "plan_key"],
  auth_failure: ["app_env", "auth_flow", "auth_method", "error_type"],
  email_verification_view: ["app_env", "source_surface"],
  email_verification_resend: ["app_env"],
  email_verification_success: ["app_env"],
  email_verification_blocked: ["app_env"],
  checkout_start: ["app_env", "checkout_origin", "plan_key", "plan_tier"],
  checkout_success: ["app_env", "checkout_origin"],
  checkout_cancel: ["app_env", "checkout_origin"],
  billing_portal_open: ["app_env", "subscription_status"],
  dashboard_list_view: ["app_env", "dashboard_count", "dashboard_count_bucket"],
  dashboard_create: ["app_env", "source_surface"],
  dashboard_open: ["app_env", "source_surface", "widget_count_bucket"],
  dashboard_rename: ["app_env"],
  dashboard_delete: ["app_env", "widget_count_bucket"],
  settings_open: ["app_env", "source_surface"],
  prompt_bar_open: ["app_env", "selected_context", "source_surface"],
  prompt_submit: ["app_env", "attachment_count", "editing_mode", "has_attachments", "selected_context"],
  prompt_clarification_requested: ["app_env", "editing_mode", "selected_context"],
  prompt_clarification_submit: ["app_env", "attachment_count", "has_attachments"],
  widget_create: ["app_env", "has_attachments", "widget_type"],
  widget_edit: ["app_env", "widget_type"],
  widget_delete: ["app_env", "delete_surface", "widget_type"],
  widget_template_save: ["app_env", "was_already_saved", "widget_type"],
  widget_template_insert: ["app_env", "widget_type"],
  widget_autofix: ["app_env", "result_status", "widget_type"],
  text_annotation_create: ["app_env"],
  text_annotation_edit: ["app_env"],
  text_annotation_layout_change: ["app_env", "layout_action"],
  canvas_tool_change: ["app_env", "previous_tool_name", "tool_name"],
  canvas_drawing_clear: ["app_env", "stroke_count"],
  saved_widgets_open: ["app_env", "saved_widget_count"],
  workspace_engaged: ["app_env", "engagement_type"],
  logout: ["app_env", "source_surface"],
};

const USER_PROPERTY_ALLOWLIST: readonly AnalyticsUserPropertyName[] = [
  "auth_provider",
  "email_verified",
  "subscription_status",
  "has_used_trial",
];

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function sanitizeString(
  value: string,
  maxLength: number,
  { allowUrl = false }: { allowUrl?: boolean } = {},
): string | undefined {
  const trimmed = normalizeWhitespace(value);
  if (!trimmed) return undefined;

  if (!allowUrl && /@/.test(trimmed)) {
    return undefined;
  }

  const sanitized = trimmed.slice(0, maxLength);
  return sanitized || undefined;
}

function sanitizePrimitive(
  key: AnalyticsParamName,
  value: AnalyticsPrimitive,
): AnalyticsPrimitive | undefined {
  if (typeof value === "boolean") return value;

  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }

  const maxLength = MAX_EVENT_VALUE_LENGTH[key] ?? 64;
  const allowUrl = key === "page_location" || key === "page_path" || key === "destination";
  return sanitizeString(value, maxLength, { allowUrl });
}

function sanitizeUserPropertyValue(
  key: AnalyticsUserPropertyName,
  value: AnalyticsPrimitive,
): AnalyticsPrimitive | undefined {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }

  return sanitizeString(value, MAX_USER_PROPERTY_VALUE_LENGTH[key]);
}

export function sanitizeEventParams(
  eventName: AnalyticsEventName,
  params: AnalyticsEventParams = {},
): Record<string, AnalyticsPrimitive> {
  const allowedKeys = new Set(EVENT_PARAM_ALLOWLIST[eventName]);
  const sanitized: Record<string, AnalyticsPrimitive> = {};

  for (const [rawKey, rawValue] of Object.entries(params)) {
    if (rawValue === null || rawValue === undefined) continue;
    if (BANNED_PARAM_KEYS.has(rawKey)) continue;
    if (!allowedKeys.has(rawKey as AnalyticsParamName)) continue;

    const value = sanitizePrimitive(rawKey as AnalyticsParamName, rawValue);
    if (value !== undefined) {
      sanitized[rawKey] = value;
    }
  }

  return sanitized;
}

export function sanitizeUserProperties(
  props: AnalyticsUserProperties = {},
): Record<string, AnalyticsPrimitive> {
  const sanitized: Record<string, AnalyticsPrimitive> = {};

  for (const key of USER_PROPERTY_ALLOWLIST) {
    const rawValue = props[key];
    if (rawValue === null || rawValue === undefined) continue;

    const value = sanitizeUserPropertyValue(key, rawValue);
    if (value !== undefined) {
      sanitized[key] = value;
    }
  }

  return sanitized;
}

export function getAppEnv(): string {
  return sanitizeString(process.env.NEXT_PUBLIC_APP_ENV || "development", 24) || "development";
}

export function inferPlanTier(lookupKey: string | null | undefined): "monthly" | "yearly" | undefined {
  if (!lookupKey) return undefined;
  if (lookupKey.includes("monthly")) return "monthly";
  if (lookupKey.includes("yearly")) return "yearly";
  return undefined;
}

export function bucketDashboardCount(count: number): "0" | "1" | "2_5" | "6_plus" {
  if (count <= 0) return "0";
  if (count === 1) return "1";
  if (count <= 5) return "2_5";
  return "6_plus";
}

export function bucketWidgetCount(count: number): "0" | "1" | "2_5" | "6_10" | "11_plus" {
  if (count <= 0) return "0";
  if (count === 1) return "1";
  if (count <= 5) return "2_5";
  if (count <= 10) return "6_10";
  return "11_plus";
}

export function mapRouteToPageType(pathname: string): PageType | null {
  if (pathname === "/") return "landing";
  if (pathname === "/login") return "login";
  if (pathname === "/register") return "register";
  if (pathname === "/verify-email") return "verify_email";
  if (pathname === "/dashboards") return "dashboards_index";
  if (pathname === "/dashboards/settings") return "dashboard_settings";
  if (/^\/dashboards\/[^/]+$/.test(pathname)) return "dashboard_workspace";
  return null;
}

export function sanitizePageLocation(input: string): string | undefined {
  try {
    const url = new URL(input, typeof window !== "undefined" ? window.location.origin : "http://localhost");
    const safeParams = new URLSearchParams();

    url.searchParams.forEach((value, key) => {
      if (!SAFE_QUERY_PARAM_KEYS.has(key)) return;
      const sanitizedValue = sanitizeString(value, 32);
      if (!sanitizedValue) return;
      safeParams.set(key, sanitizedValue);
    });

    const query = safeParams.toString();
    return `${url.origin}${url.pathname}${query ? `?${query}` : ""}`;
  } catch {
    return undefined;
  }
}

export function sanitizePagePath(pathname: string, searchParams?: SearchParamsLike): string {
  const safeParams = new URLSearchParams();

  if (searchParams) {
    searchParams.forEach((value, key) => {
      if (!SAFE_QUERY_PARAM_KEYS.has(key)) return;
      const sanitizedValue = sanitizeString(value, 32);
      if (!sanitizedValue) return;
      safeParams.set(key, sanitizedValue);
    });
  }

  const query = safeParams.toString();
  const path = `${pathname}${query ? `?${query}` : ""}`;
  return path.slice(0, MAX_EVENT_VALUE_LENGTH.page_path ?? 160);
}

export function categorizeAuthError(error: unknown): string {
  if (!error || typeof error !== "object") return "unknown";

  const candidate = error as { code?: string; message?: string };
  const raw = `${candidate.code || ""} ${candidate.message || ""}`.toLowerCase();

  if (raw.includes("email-already-in-use")) return "email_already_in_use";
  if (raw.includes("weak-password")) return "weak_password";
  if (raw.includes("invalid-credential") || raw.includes("wrong-password") || raw.includes("user-not-found")) {
    return "invalid_credentials";
  }
  if (raw.includes("too-many-requests")) return "too_many_requests";
  if (raw.includes("network")) return "network";
  if (raw.includes("popup-closed")) return "popup_closed";
  if (raw.includes("popup-blocked")) return "popup_blocked";
  return "unknown";
}

export function getAuthProviderLabel(providerIds: string[]): "password" | "google" | "unknown" {
  if (providerIds.includes("password")) return "password";
  if (providerIds.includes("google.com")) return "google";
  return "unknown";
}

export function getEditingMode({
  editingWidgetId,
  clarificationQuestion,
}: {
  editingWidgetId: string | null;
  clarificationQuestion: string | null;
}): "create" | "edit_widget" | "clarification" {
  if (clarificationQuestion) return "clarification";
  if (editingWidgetId) return "edit_widget";
  return "create";
}

export function inferLayoutAction(prompt: string): "move" | "resize" | "move_and_resize" | "other" {
  const lower = prompt.toLowerCase();
  const hasResize = /\b(bigger|larger|smaller|wider|narrower|taller|shorter)\b/.test(lower);
  const hasMove = /\b(move|reposition|shift|left|right|top|bottom|center|middle)\b/.test(lower);

  if (hasMove && hasResize) return "move_and_resize";
  if (hasMove) return "move";
  if (hasResize) return "resize";
  return "other";
}
