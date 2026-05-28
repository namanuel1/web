import {
  getSignupQueryTraceHeaders,
  logSignupQueryError,
  logSignupQueryStep,
} from "./signup-query-logger";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5001/financeresearcher/us-central1/api";
type ApiMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
type RequestError = Error & { status?: number };

function getEndpointLabel(path: string): string | null {
  if (path === "/dashboards") return "dashboards";
  if (/^\/dashboards\/[^/]+$/.test(path)) return "dashboard_detail";
  if (/^\/dashboards\/[^/]+\/share/.test(path)) return "dashboard_share";
  if (path === "/generate") return "generate";
  if (path === "/resolve-request") return "resolve_request";
  if (path === "/subscription") return "subscription";
  if (path === "/text-edit") return "text_edit";
  return null;
}

function requestError(message: string, status: number): RequestError {
  const error = new Error(message) as RequestError;
  error.status = status;
  return error;
}

function logApiStart(method: ApiMethod, path: string) {
  const endpoint = getEndpointLabel(path);
  if (!endpoint) return;
  logSignupQueryStep("api_request_started", { method, endpoint });
}

function logApiComplete(method: ApiMethod, path: string, status: number) {
  const endpoint = getEndpointLabel(path);
  if (!endpoint) return;
  logSignupQueryStep("api_request_completed", { method, endpoint, status });
}

function logApiFailure(method: ApiMethod, path: string, error: unknown) {
  const endpoint = getEndpointLabel(path);
  if (!endpoint) return;
  const status = error instanceof Error ? (error as RequestError).status : undefined;
  logSignupQueryError("api_request_failed", error, { method, endpoint, status });
}

async function getAuth() {
  const { getClientAuth } = await import("./firebase");
  return getClientAuth();
}

async function getAuthHeaders(forceRefresh = false): Promise<Record<string, string>> {
  const auth = await getAuth();
  const user = auth.currentUser;
  if (!user) throw new Error("Not authenticated");
  const token = await user.getIdToken(forceRefresh);
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
    ...getSignupQueryTraceHeaders(),
  };
}

/**
 * If a response is 403 "Email not verified", force-refresh the token
 * (in case the user just verified) and retry once. If still 403, redirect.
 */
async function handleEmailNotVerified(
  res: Response,
  retryFn: () => Promise<Response>,
): Promise<Response> {
  if (res.status !== 403) return res;
  const body = await res.clone().json().catch(() => ({}));
  if (body.error !== "Email not verified") return res;

  // Force-refresh token and retry once
  const auth = await getAuth();
  const user = auth.currentUser;
  if (user) {
    await user.reload();
    if (user.emailVerified) {
      await user.getIdToken(true);
      return retryFn();
    }
  }

  // Still unverified. Avoid reloading the verification page into a loop.
  if (window.location.pathname !== "/verify-email") {
    window.location.replace("/verify-email");
  }
  return res;
}

export async function apiGet<T = unknown>(path: string): Promise<T> {
  const method = "GET";
  logApiStart(method, path);
  try {
    const headers = await getAuthHeaders();
    let res = await fetch(`${API_BASE}${path}`, { headers });
    res = await handleEmailNotVerified(res, async () => {
      const h = await getAuthHeaders(true);
      return fetch(`${API_BASE}${path}`, { headers: h });
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw requestError(body.error || `Request failed: ${res.status}`, res.status);
    }
    logApiComplete(method, path, res.status);
    return res.json();
  } catch (error) {
    logApiFailure(method, path, error);
    throw error;
  }
}

export async function apiPost<T = unknown>(path: string, body?: unknown): Promise<T> {
  const method = "POST";
  logApiStart(method, path);
  try {
    const headers = await getAuthHeaders();
    const reqBody = body !== undefined ? JSON.stringify(body) : undefined;
    let res = await fetch(`${API_BASE}${path}`, { method, headers, body: reqBody });
    res = await handleEmailNotVerified(res, async () => {
      const h = await getAuthHeaders(true);
      return fetch(`${API_BASE}${path}`, { method, headers: h, body: reqBody });
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw requestError(data.error || `Request failed: ${res.status}`, res.status);
    }
    logApiComplete(method, path, res.status);
    return res.json();
  } catch (error) {
    logApiFailure(method, path, error);
    throw error;
  }
}

export async function apiPut<T = unknown>(path: string, body?: unknown): Promise<T> {
  const method = "PUT";
  logApiStart(method, path);
  try {
    const headers = await getAuthHeaders();
    const reqBody = body !== undefined ? JSON.stringify(body) : undefined;
    let res = await fetch(`${API_BASE}${path}`, { method, headers, body: reqBody });
    res = await handleEmailNotVerified(res, async () => {
      const h = await getAuthHeaders(true);
      return fetch(`${API_BASE}${path}`, { method, headers: h, body: reqBody });
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw requestError(data.error || `Request failed: ${res.status}`, res.status);
    }
    logApiComplete(method, path, res.status);
    return res.json();
  } catch (error) {
    logApiFailure(method, path, error);
    throw error;
  }
}

export async function apiPatch<T = unknown>(path: string, body?: unknown): Promise<T> {
  const method = "PATCH";
  logApiStart(method, path);
  try {
    const headers = await getAuthHeaders();
    const reqBody = body !== undefined ? JSON.stringify(body) : undefined;
    let res = await fetch(`${API_BASE}${path}`, { method, headers, body: reqBody });
    res = await handleEmailNotVerified(res, async () => {
      const h = await getAuthHeaders(true);
      return fetch(`${API_BASE}${path}`, { method, headers: h, body: reqBody });
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw requestError(data.error || `Request failed: ${res.status}`, res.status);
    }
    logApiComplete(method, path, res.status);
    return res.json();
  } catch (error) {
    logApiFailure(method, path, error);
    throw error;
  }
}

export async function apiDelete<T = unknown>(path: string): Promise<T> {
  const method = "DELETE";
  logApiStart(method, path);
  try {
    const headers = await getAuthHeaders();
    let res = await fetch(`${API_BASE}${path}`, { method, headers });
    res = await handleEmailNotVerified(res, async () => {
      const h = await getAuthHeaders(true);
      return fetch(`${API_BASE}${path}`, { method, headers: h });
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw requestError(data.error || `Request failed: ${res.status}`, res.status);
    }
    logApiComplete(method, path, res.status);
    return res.json();
  } catch (error) {
    logApiFailure(method, path, error);
    throw error;
  }
}

/** SSE streaming fetch with auth. Returns the raw Response for manual reading. */
export async function apiStream(path: string, body: unknown): Promise<Response> {
  const method = "POST";
  logApiStart(method, path);
  try {
    const headers = await getAuthHeaders();
    const reqBody = JSON.stringify(body);
    let res = await fetch(`${API_BASE}${path}`, { method, headers, body: reqBody });
    res = await handleEmailNotVerified(res, async () => {
      const h = await getAuthHeaders(true);
      return fetch(`${API_BASE}${path}`, { method, headers: h, body: reqBody });
    });
    if (!res.ok || !res.body) {
      const data = await res.json().catch(() => ({}));
      throw requestError(data.error || `Stream request failed: ${res.status}`, res.status);
    }
    logApiComplete(method, path, res.status);
    return res;
  } catch (error) {
    logApiFailure(method, path, error);
    throw error;
  }
}
