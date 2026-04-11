/**
 * General-purpose server-side proxy for widget data fetching.
 * Widgets call /api/proxy?url=<encoded_url> to avoid CORS restrictions.
 * Requires authentication. Rate-limited per user.
 */
import { verifyAuth } from "@/lib/api-auth";
import { isRateLimited } from "@/lib/rate-limit";
import { cookies } from "next/headers";

const BLOCKED_UPSTREAM_HEADERS = new Set([
  "connection",
  "content-length",
  "cookie",
  "host",
  "origin",
  "referer",
  "sec-fetch-dest",
  "sec-fetch-mode",
  "sec-fetch-site",
  "sec-fetch-user",
  "x-firebase-auth",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-port",
  "x-forwarded-proto",
]);

function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase();

  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host === "[::1]" ||
    host === "::1"
  ) {
    return true;
  }

  if (
    host === "169.254.169.254" ||
    host === "metadata.google.internal" ||
    host === "metadata.internal"
  ) {
    return true;
  }

  if (
    host.startsWith("192.168.") ||
    host.startsWith("10.") ||
    host.startsWith("172.16.") ||
    host.startsWith("172.17.") ||
    host.startsWith("172.18.") ||
    host.startsWith("172.19.") ||
    host.startsWith("172.20.") ||
    host.startsWith("172.21.") ||
    host.startsWith("172.22.") ||
    host.startsWith("172.23.") ||
    host.startsWith("172.24.") ||
    host.startsWith("172.25.") ||
    host.startsWith("172.26.") ||
    host.startsWith("172.27.") ||
    host.startsWith("172.28.") ||
    host.startsWith("172.29.") ||
    host.startsWith("172.30.") ||
    host.startsWith("172.31.")
  ) {
    return true;
  }

  if (host.startsWith("169.254.")) return true;
  if (host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80")) return true;
  if (/^0[xo0-7]/.test(host)) return true;
  if (/^\d{8,}$/.test(host)) return true;

  return false;
}

function buildUpstreamHeaders(request: Request, allowAuthorization: boolean): Headers {
  const headers = new Headers();

  for (const [key, value] of request.headers.entries()) {
    const normalizedKey = key.toLowerCase();
    if (BLOCKED_UPSTREAM_HEADERS.has(normalizedKey)) {
      continue;
    }
    if (normalizedKey === "authorization" && !allowAuthorization) {
      continue;
    }
    headers.set(key, value);
  }

  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json, text/plain, */*");
  }
  if (!headers.has("User-Agent")) {
    headers.set("User-Agent", "WidgetProxy/1.0");
  }

  return headers;
}

function buildProxyResponseHeaders(upstream: Response): Headers {
  const headers = new Headers();
  const passthroughHeaders = [
    "cache-control",
    "content-type",
    "etag",
    "expires",
    "last-modified",
  ];

  for (const name of passthroughHeaders) {
    const value = upstream.headers.get(name);
    if (value) {
      headers.set(name, value);
    }
  }

  return headers;
}

async function handleProxy(request: Request) {
  const cookieStore = await cookies();
  const hasAuthCookie = cookieStore.has("fb-auth");

  const firebaseAuthHeader = request.headers.get("x-firebase-auth");
  const authorizationHeader = request.headers.get("authorization");
  const hasBearerHeader =
    Boolean(firebaseAuthHeader?.startsWith("Bearer ")) ||
    Boolean(authorizationHeader?.startsWith("Bearer "));

  let user: { uid: string; email: string | null } | null = null;
  if (hasBearerHeader) {
    user = await verifyAuth(request);
  }

  if (!hasAuthCookie && !user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const authSource = user && firebaseAuthHeader?.startsWith("Bearer ")
    ? "x-firebase-auth"
    : user && authorizationHeader?.startsWith("Bearer ")
    ? "authorization"
    : hasAuthCookie
    ? "cookie"
    : null;

  const rateLimitKey = user?.uid ?? request.headers.get("x-forwarded-for") ?? "anon";
  if (isRateLimited(`proxy:${rateLimitKey}`, 60, 60_000)) {
    return Response.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const { searchParams } = new URL(request.url);
  const targetUrl = searchParams.get("url");

  if (!targetUrl) {
    return Response.json({ error: "Missing 'url' query parameter" }, { status: 400 });
  }

  try {
    const parsed = new URL(targetUrl);
    if (isBlockedHost(parsed.hostname)) {
      return Response.json({ error: "Cannot proxy to internal addresses" }, { status: 403 });
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return Response.json({ error: "Only HTTP(S) URLs are allowed" }, { status: 400 });
    }
  } catch {
    return Response.json({ error: "Invalid URL" }, { status: 400 });
  }

  try {
    const upstreamHeaders = buildUpstreamHeaders(request, authSource !== "authorization");
    const upstreamInit: RequestInit = {
      method: request.method,
      headers: upstreamHeaders,
      redirect: "follow",
      signal: AbortSignal.timeout(10_000),
    };

    if (request.method !== "GET" && request.method !== "HEAD") {
      const body = await request.arrayBuffer();
      if (body.byteLength > 0) {
        upstreamInit.body = body;
      }
    }

    const upstream = await fetch(targetUrl, upstreamInit);

    if (upstream.url !== targetUrl) {
      try {
        const finalHost = new URL(upstream.url).hostname;
        if (isBlockedHost(finalHost)) {
          return Response.json({ error: "Redirect to internal address blocked" }, { status: 403 });
        }
      } catch {
        return Response.json({ error: "Invalid redirect URL" }, { status: 502 });
      }
    }

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: buildProxyResponseHeaders(upstream),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Proxy fetch failed";
    return Response.json({ error: msg }, { status: 502 });
  }
}

export async function GET(request: Request) {
  return handleProxy(request);
}

export async function POST(request: Request) {
  return handleProxy(request);
}

export async function PUT(request: Request) {
  return handleProxy(request);
}

export async function PATCH(request: Request) {
  return handleProxy(request);
}

export async function DELETE(request: Request) {
  return handleProxy(request);
}

export async function HEAD(request: Request) {
  return handleProxy(request);
}
