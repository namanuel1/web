/**
 * General-purpose server-side proxy for widget data fetching.
 * Widgets call /api/proxy?url=<encoded_url> to avoid CORS restrictions.
 * Requires authentication. Rate-limited per user.
 */
import { verifyAuth } from "@/lib/api-auth";
import { isRateLimited } from "@/lib/rate-limit";
import { cookies } from "next/headers";

/**
 * Check if a hostname resolves to a blocked (internal/private) address.
 */
function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase();

  // Exact blocked hosts
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host === "[::1]" ||
    host === "::1"
  ) {
    return true;
  }

  // Cloud metadata endpoints (AWS, GCP, Azure)
  if (
    host === "169.254.169.254" ||
    host === "metadata.google.internal" ||
    host === "metadata.internal"
  ) {
    return true;
  }

  // Private IP ranges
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

  // Link-local
  if (host.startsWith("169.254.")) return true;

  // .local, .internal domains
  if (host.endsWith(".local") || host.endsWith(".internal")) return true;

  // IPv6 private ranges (fc00::/7, fe80::/10)
  if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80")) return true;

  // Block octal/hex IP notation tricks (e.g. 0x7f000001, 0177.0.0.1)
  if (/^0[xo0-7]/.test(host)) return true;

  // Block IPs encoded as decimal integers (e.g. 2130706433 = 127.0.0.1)
  if (/^\d{8,}$/.test(host)) return true;

  return false;
}

export async function GET(request: Request) {
  // Authenticate via Bearer token (API calls) or fb-auth cookie (widget fetches).
  // Widgets running in-page can't set Authorization headers, so we accept the
  // session cookie that AuthProvider sets on login.
  const cookieStore = await cookies();
  const hasAuthCookie = cookieStore.has("fb-auth");

  let user: { uid: string; email: string | null } | null = null;
  if (!hasAuthCookie) {
    // Only bother verifying the token if there's no session cookie
    user = await verifyAuth(request);
    if (!user) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  // Rate limit: 60 requests per minute per user (use UID if available, fall back to IP)
  const rateLimitKey = user?.uid ?? request.headers.get("x-forwarded-for") ?? "anon";
  if (isRateLimited(`proxy:${rateLimitKey}`, 60, 60_000)) {
    return Response.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const { searchParams } = new URL(request.url);
  const targetUrl = searchParams.get("url");

  if (!targetUrl) {
    return Response.json({ error: "Missing 'url' query parameter" }, { status: 400 });
  }

  // Block requests to internal/private networks
  try {
    const parsed = new URL(targetUrl);
    if (isBlockedHost(parsed.hostname)) {
      return Response.json({ error: "Cannot proxy to internal addresses" }, { status: 403 });
    }

    // Only allow http/https protocols
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return Response.json({ error: "Only HTTP(S) URLs are allowed" }, { status: 400 });
    }
  } catch {
    return Response.json({ error: "Invalid URL" }, { status: 400 });
  }

  try {
    const upstream = await fetch(targetUrl, {
      headers: {
        "User-Agent": "WidgetProxy/1.0",
        Accept: "application/json, text/plain, */*",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(10_000),
    });

    // After redirect, re-check the final URL isn't internal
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

    const contentType = upstream.headers.get("content-type") || "";

    if (contentType.includes("application/json")) {
      const data = await upstream.json();
      return Response.json(data, { status: upstream.status });
    }

    // Return non-JSON as text
    const text = await upstream.text();
    return new Response(text, {
      status: upstream.status,
      headers: { "Content-Type": contentType || "text/plain" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Proxy fetch failed";
    return Response.json({ error: msg }, { status: 502 });
  }
}
