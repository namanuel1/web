import type { Request } from "express";

type LogValue = string | number | boolean | null | undefined;
type LogContext = Record<string, LogValue>;

const LOG_PREFIX = "[signup-query]";
const TRACE_HEADER = "x-signup-query-flow-id";
const BANNED_CONTEXT_KEYS = new Set([
  "authorization",
  "code",
  "content",
  "dashboard_id",
  "email",
  "html",
  "prompt",
  "secret",
  "session_id",
  "token",
  "user_email",
  "widget_id",
]);

function sanitizeTraceId(raw: string | string[] | undefined): string | undefined {
  const value = Array.isArray(raw) ? raw[0]?.trim() : raw?.trim();
  if (!value || value.length > 64) return undefined;
  if (!/^[a-zA-Z0-9_-]+$/.test(value)) return undefined;
  return value;
}

function sanitizeContext(context: LogContext = {}) {
  const sanitized: Record<string, string | number | boolean | null> = {};

  for (const [rawKey, rawValue] of Object.entries(context)) {
    const key = rawKey.trim();
    if (!key || BANNED_CONTEXT_KEYS.has(key.toLowerCase())) continue;
    if (rawValue === undefined) continue;

    if (typeof rawValue === "string") {
      const value = rawValue.trim();
      if (!value || value.length > 160 || /@/.test(value)) continue;
      sanitized[key] = value;
      continue;
    }

    if (typeof rawValue === "number") {
      if (Number.isFinite(rawValue)) sanitized[key] = rawValue;
      continue;
    }

    sanitized[key] = rawValue;
  }

  return sanitized;
}

function normalizeRoute(req: Request) {
  const path = (req.originalUrl || req.path || "").split("?")[0] || req.path;
  if (path === "/dashboards") return "dashboards";
  if (/^\/dashboards\/[^/]+$/.test(path)) return "dashboard_detail";
  if (/^\/dashboards\/[^/]+\/share/.test(path)) return "dashboard_share";
  if (path === "/generate") return "generate";
  if (path === "/resolve-request") return "resolve_request";
  if (path === "/subscription") return "subscription";
  if (path === "/text-edit") return "text_edit";
  return path.slice(0, 80);
}

function normalizeError(error: unknown) {
  if (!error || typeof error !== "object") {
    return { error_message: typeof error === "string" ? error.slice(0, 160) : "unknown" };
  }

  const candidate = error as { code?: unknown; name?: unknown; message?: unknown };
  return sanitizeContext({
    error_code: typeof candidate.code === "string" ? candidate.code : undefined,
    error_name: typeof candidate.name === "string" ? candidate.name : undefined,
    error_message: typeof candidate.message === "string" ? candidate.message : "unknown",
  });
}

function getUid(req: Request) {
  return (req as Request & { user?: { uid?: string } }).user?.uid;
}

export function getRequestTraceId(req: Request) {
  return sanitizeTraceId(req.headers[TRACE_HEADER]);
}

function emit(
  level: "info" | "warn" | "error",
  req: Request,
  step: string,
  context?: LogContext,
) {
  const flowId = getRequestTraceId(req);
  if (!flowId) return;

  const payload = {
    flowId,
    step,
    method: req.method,
    route: normalizeRoute(req),
    uid: getUid(req),
    timestamp: new Date().toISOString(),
    ...sanitizeContext(context),
  };

  console[level](LOG_PREFIX, payload);
}

export function logRequestStep(req: Request, step: string, context?: LogContext) {
  emit("info", req, step, context);
}

export function logRequestWarn(req: Request, step: string, context?: LogContext) {
  emit("warn", req, step, context);
}

export function logRequestError(req: Request, step: string, error: unknown, context?: LogContext) {
  emit("error", req, step, {
    ...context,
    ...normalizeError(error),
  });
}
