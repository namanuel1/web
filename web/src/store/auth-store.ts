"use client";

import { create } from "zustand";
import type { User } from "firebase/auth";
import { logSignupQueryError, logSignupQueryStep } from "@/lib/signup-query-logger";

interface AuthState {
  user: User | null;
  loading: boolean;
  error: string | null;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  clearError: () => void;
  _setUser: (user: User | null) => void;
}

function getEmailVerificationSettings() {
  if (typeof window === "undefined") return undefined;

  return {
    url: `${window.location.origin}/verify-email?fromEmail=1`,
    handleCodeInApp: false,
  };
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  loading: true,
  error: null,

  login: async (email, password) => {
    set({ error: null });
    try {
      const [{ getClientAuth }, { signInWithEmailAndPassword }] = await Promise.all([
        import("@/lib/firebase"),
        import("firebase/auth"),
      ]);
      const auth = getClientAuth();
      await signInWithEmailAndPassword(auth, email, password);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Login failed";
      set({ error: msg });
      throw e;
    }
  },

  register: async (email, password, name) => {
    set({ error: null });
    try {
      logSignupQueryStep("firebase_password_signup_started");
      const [
        { getClientAuth },
        { createUserWithEmailAndPassword, sendEmailVerification, updateProfile },
      ] = await Promise.all([
        import("@/lib/firebase"),
        import("firebase/auth"),
      ]);
      const auth = getClientAuth();
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      logSignupQueryStep("firebase_password_signup_created", {
        email_verified: cred.user.emailVerified,
      });
      await updateProfile(cred.user, { displayName: name });
      logSignupQueryStep("firebase_profile_updated");
      await sendEmailVerification(cred.user, getEmailVerificationSettings());
      logSignupQueryStep("firebase_verification_email_sent");
    } catch (e) {
      logSignupQueryError("firebase_password_signup_failed", e);
      const msg = e instanceof Error ? e.message : "Registration failed";
      set({ error: msg });
      throw e;
    }
  },

  loginWithGoogle: async () => {
    set({ error: null });
    try {
      logSignupQueryStep("firebase_google_auth_started");
      const [{ getClientAuth }, { GoogleAuthProvider, signInWithPopup }] = await Promise.all([
        import("@/lib/firebase"),
        import("firebase/auth"),
      ]);
      const auth = getClientAuth();
      await signInWithPopup(auth, new GoogleAuthProvider());
      logSignupQueryStep("firebase_google_auth_completed");
    } catch (e) {
      logSignupQueryError("firebase_google_auth_failed", e);
      const msg = e instanceof Error ? e.message : "Google sign-in failed";
      set({ error: msg });
      throw e;
    }
  },

  logout: async () => {
    const [{ getClientAuth }, { signOut }] = await Promise.all([
      import("@/lib/firebase"),
      import("firebase/auth"),
    ]);
    const auth = getClientAuth();
    await signOut(auth);
    document.cookie = "fb-auth=; path=/; max-age=0";
  },

  clearError: () => set({ error: null }),

  _setUser: (user) => set({ user, loading: false }),
}));
