import { getAdminAuth } from "./firebase-admin";

export interface AuthResult {
  uid: string;
  email: string | null;
}

/**
 * Verify the Firebase ID token from an incoming request.
 * Returns the decoded user or null if unauthorized or if admin SDK is unavailable.
 */
export async function verifyAuth(request: Request): Promise<AuthResult | null> {
  const header = request.headers.get("x-firebase-auth") || request.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) return null;

  const auth = getAdminAuth();
  if (!auth) return null;

  const token = header.slice(7);
  try {
    const decoded = await auth.verifyIdToken(token);
    return { uid: decoded.uid, email: decoded.email || null };
  } catch {
    return null;
  }
}

/**
 * Return a 401 JSON response.
 */
export function unauthorized() {
  return Response.json({ error: "Unauthorized" }, { status: 401 });
}
