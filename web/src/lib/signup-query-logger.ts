type LogValue = string | number | boolean | null | undefined;
type LogContext = Record<string, LogValue>;

const FLOW_ID_KEY = "signup_query_flow_id";
const FLOW_STARTED_AT_KEY = "signup_query_flow_started_at";
const LOG_PREFIX = "[signup-query]";
const TRACE_HEADER = "X-Signup-Query-Flow-Id";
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

function isBrowser() {
  return typeof window !== "undefined";
}

function logsEnabled() {
  return (
    process.env.NEXT_PUBLIC_SIGNUP_QUERY_LOGS === "true" ||
    process.env.NODE_ENV !== "production"
  );
}

function sanitizeTraceId(raw: string | null | undefined): string | undefined {
  const value = raw?.trim();
  if (!value || value.length > 64) return undefined;
  if (!/^[a-zA-Z0-9_-]+$/.test(value)) return undefined;
  return value;
}

function createTraceId() {
  const randomId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return sanitizeTraceId(randomId.replace(/-/g, "").slice(0, 24)) || `${Date.now()}`;
}

function readFlowId() {
  if (!isBrowser()) return undefined;

  try {
    return sanitizeTraceId(window.sessionStorage.getItem(FLOW_ID_KEY));
  } catch {
    return undefined;
  }
}

function writeFlowId(flowId: string) {
  if (!isBrowser()) return;

  try {
    window.sessionStorage.setItem(FLOW_ID_KEY, flowId);
    window.sessionStorage.setItem(FLOW_STARTED_AT_KEY, new Date().toISOString());
  } catch {
    // Session storage can be unavailable in privacy-restricted contexts.
  }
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

function normalizeError(error: unknown) {
  if (!error || typeof error !== "object") {
    return { message: typeof error === "string" ? error.slice(0, 160) : "unknown" };
  }

  const candidate = error as { code?: unknown; name?: unknown; message?: unknown };
  return sanitizeContext({
    error_code: typeof candidate.code === "string" ? candidate.code : undefined,
    error_name: typeof candidate.name === "string" ? candidate.name : undefined,
    error_message: typeof candidate.message === "string" ? candidate.message : "unknown",
  });
}

function emit(level: "info" | "warn" | "error", step: string, flowId: string, context?: LogContext) {
  if (!logsEnabled()) return;

  const payload = {
    flowId,
    step,
    timestamp: new Date().toISOString(),
    ...sanitizeContext(context),
  };

  console[level](LOG_PREFIX, payload);
}

export function startSignupQueryFlow(context?: LogContext) {
  const flowId = createTraceId();
  writeFlowId(flowId);
  emit("info", "signup_flow_started", flowId, context);
  return flowId;
}

export function getSignupQueryFlowId() {
  return readFlowId();
}

export function getSignupQueryTraceHeaders(): Record<string, string> {
  const flowId = readFlowId();
  return flowId ? { [TRACE_HEADER]: flowId } : {};
}

export function logSignupQueryStep(step: string, context?: LogContext) {
  const flowId = readFlowId();
  if (!flowId) return;
  emit("info", step, flowId, context);
}

export function logSignupQueryWarn(step: string, context?: LogContext) {
  const flowId = readFlowId();
  if (!flowId) return;
  emit("warn", step, flowId, context);
}

export function logSignupQueryError(step: string, error: unknown, context?: LogContext) {
  const flowId = readFlowId();
  if (!flowId) return;
  emit("error", step, flowId, {
    ...context,
    ...normalizeError(error),
  });
}
