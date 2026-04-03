import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
};

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

function assertFirebaseClientConfig(): void {
  if (!firebaseConfig.apiKey || !firebaseConfig.authDomain || !firebaseConfig.projectId) {
    throw new Error(
      "Firebase client config is missing. Set NEXT_PUBLIC_FIREBASE_API_KEY, NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN, and NEXT_PUBLIC_FIREBASE_PROJECT_ID.",
    );
  }
}

function getClientApp(): FirebaseApp {
  if (typeof window === "undefined") {
    throw new Error("Firebase client auth is only available in the browser.");
  }

  assertFirebaseClientConfig();

  if (appInstance) {
    return appInstance;
  }

  appInstance = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0]!;
  return appInstance;
}

export function getClientAuth(): Auth {
  if (authInstance) {
    return authInstance;
  }

  authInstance = getAuth(getClientApp());
  return authInstance;
}

export function getClientFirestore(): Firestore {
  if (dbInstance) {
    return dbInstance;
  }

  dbInstance = getFirestore(getClientApp());
  return dbInstance;
}
