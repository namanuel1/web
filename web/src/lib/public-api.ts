const PUBLIC_API_BASE =
  process.env.NEXT_PUBLIC_API_URL ||
  "http://localhost:5001/financeresearcher/us-central1/api";

export function buildPublicApiUrl(path: string) {
  return `${PUBLIC_API_BASE}${path}`;
}

export async function publicApiGet<T = unknown>(path: string): Promise<T> {
  const res = await fetch(buildPublicApiUrl(path));
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Request failed: ${res.status}`);
  }
  return res.json();
}
