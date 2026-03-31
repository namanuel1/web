import { initializeApp, getApps, cert, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";

let _auth: Auth | null = null;

function getAdminApp(): App {
  if (getApps().length > 0) return getApps()[0];

  if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
    const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
    return initializeApp({
      credential: cert(serviceAccount),
      projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    });
  }

  return initializeApp({
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  });
}

/**
 * Lazily initialize Firebase Admin auth.
 * Returns null if initialization fails (e.g. no credentials configured).
 */
export function getAdminAuth(): Auth | null {
  if (_auth) return _auth;
  try {
    const app = getAdminApp();
    _auth = getAuth(app);
    return _auth;
  } catch (err) {
    console.warn("Firebase Admin init failed:", err);
    return null;
  }
}
