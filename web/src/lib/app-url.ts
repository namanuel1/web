import { headers } from "next/headers";

function normalizeOrigin(value: string | null | undefined) {
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  return `https://${value}`;
}

export async function getAppOrigin() {
  const forwardedHost =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.VERCEL_PROJECT_PRODUCTION_URL ||
    process.env.VERCEL_URL;

  const envOrigin = normalizeOrigin(forwardedHost);
  if (envOrigin) {
    return envOrigin;
  }

  const headerStore = await headers();
  const host = headerStore.get("x-forwarded-host") || headerStore.get("host");
  const proto =
    headerStore.get("x-forwarded-proto") || (host?.includes("localhost") ? "http" : "https");

  if (host) {
    return `${proto}://${host}`;
  }

  return "http://localhost:3000";
}

export async function getAbsoluteUrl(path: string) {
  const origin = await getAppOrigin();
  return new URL(path, origin).toString();
}
