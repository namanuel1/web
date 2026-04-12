import { Router, type Request, type Response as ExpressResponse } from "express";
import rateLimit from "express-rate-limit";
import { getFirestore } from "firebase-admin/firestore";
import { validateId } from "../lib/validate.js";
import {
  normalizeCanvasInk,
  normalizeDashboardShare,
} from "../lib/dashboards.js";

const router = Router();

const shareReadLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many share requests, please try again later" },
});

const shareProxyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many shared widget requests, please slow down" },
});

const PASS_THROUGH_HEADERS = [
  "cache-control",
  "content-type",
  "etag",
  "expires",
  "last-modified",
];

const BLOCKED_UPSTREAM_HEADERS = new Set([
  "access-control-request-headers",
  "access-control-request-method",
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
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-port",
  "x-forwarded-proto",
]);

function dashboards() {
  return getFirestore().collection("dashboards");
}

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

function buildProxyResponseHeaders(upstream: globalThis.Response): Headers {
  const headers = new Headers();

  for (const headerName of PASS_THROUGH_HEADERS) {
    const value = upstream.headers.get(headerName);
    if (value) {
      headers.set(headerName, value);
    }
  }

  return headers;
}

async function getSharedDashboard(dashboardId: string, token: string) {
  const doc = await dashboards().doc(dashboardId).get();
  if (!doc.exists) return null;

  const data = doc.data()!;
  const share = normalizeDashboardShare(data.share);
  if (!share.enabled || share.token !== token) {
    return null;
  }

  return data;
}

function buildUpstreamHeaders(request: Request): Headers {
  const headers = new Headers();

  for (const [key, value] of Object.entries(request.headers)) {
    const normalizedKey = key.toLowerCase();
    if (BLOCKED_UPSTREAM_HEADERS.has(normalizedKey)) {
      continue;
    }

    if (Array.isArray(value)) {
      headers.set(key, value.join(", "));
      continue;
    }

    if (typeof value === "string") {
      headers.set(key, value);
    }
  }

  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json, text/plain, */*");
  }
  if (!headers.has("User-Agent")) {
    headers.set("User-Agent", "DashboardShareProxy/1.0");
  }

  return headers;
}

router.get("/:dashboardId/:token", shareReadLimiter, async (req, res) => {
  const dashboardId =
    typeof req.params.dashboardId === "string" ? req.params.dashboardId : "";
  const token = typeof req.params.token === "string" ? req.params.token : "";
  const idErr = validateId(dashboardId, "dashboardId");
  if (idErr) {
    res.status(400).json({ error: idErr });
    return;
  }

  const tokenErr = validateId(token, "shareToken");
  if (tokenErr) {
    res.status(400).json({ error: tokenErr });
    return;
  }

  const data = await getSharedDashboard(dashboardId, token);
  if (!data) {
    res.status(404).json({ error: "Share not found" });
    return;
  }

  res.json({
    id: dashboardId,
    name: data.name,
    widgets: data.widgets || [],
    widgetState: data.widgetState || {},
    canvasInk: normalizeCanvasInk(data.canvasInk),
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  });
});

async function proxySharedRequest(req: Request, res: ExpressResponse) {
  const dashboardId =
    typeof req.params.dashboardId === "string" ? req.params.dashboardId : "";
  const token = typeof req.params.token === "string" ? req.params.token : "";
  const idErr = validateId(dashboardId, "dashboardId");
  if (idErr) {
    res.status(400).json({ error: idErr });
    return;
  }

  const tokenErr = validateId(token, "shareToken");
  if (tokenErr) {
    res.status(400).json({ error: tokenErr });
    return;
  }

  const targetUrl = typeof req.query.url === "string" ? req.query.url : null;
  if (!targetUrl) {
    res.status(400).json({ error: "Missing 'url' query parameter" });
    return;
  }

  const sharedDashboard = await getSharedDashboard(dashboardId, token);
  if (!sharedDashboard) {
    res.status(404).json({ error: "Share not found" });
    return;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(targetUrl);
  } catch {
    res.status(400).json({ error: "Invalid URL" });
    return;
  }

  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    res.status(400).json({ error: "Only HTTP(S) URLs are allowed" });
    return;
  }

  if (isBlockedHost(parsedUrl.hostname)) {
    res.status(403).json({ error: "Cannot proxy to internal addresses" });
    return;
  }

  const headers = buildUpstreamHeaders(req);

  try {
    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(10_000),
    });

    if (upstream.url !== targetUrl) {
      try {
        const finalHost = new URL(upstream.url).hostname;
        if (isBlockedHost(finalHost)) {
          res.status(403).json({ error: "Redirect to internal address blocked" });
          return;
        }
      } catch {
        res.status(502).json({ error: "Invalid redirect URL" });
        return;
      }
    }

    res.status(upstream.status);
    const proxyHeaders = buildProxyResponseHeaders(upstream);
    proxyHeaders.forEach((value, key) => {
      res.setHeader(key, value);
    });

    if (req.method === "HEAD") {
      res.end();
      return;
    }

    const buffer = Buffer.from(await upstream.arrayBuffer());
    res.send(buffer);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Proxy request failed";
    res.status(502).json({ error: message });
  }
}

router.get("/:dashboardId/:token/proxy", shareProxyLimiter, proxySharedRequest);
router.head("/:dashboardId/:token/proxy", shareProxyLimiter, proxySharedRequest);

export default router;
