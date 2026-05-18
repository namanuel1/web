"use client";

import { create } from "zustand";
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendEmailVerification,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  type User,
} from "firebase/auth";
import { getClientAuth } from "@/lib/firebase";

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
      const auth = getClientAuth();
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(cred.user, { displayName: name });
      await sendEmailVerification(cred.user, getEmailVerificationSettings());
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Registration failed";
      set({ error: msg });
      throw e;
    }
  },

  loginWithGoogle: async () => {
    set({ error: null });
    try {
      const auth = getClientAuth();
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Google sign-in failed";
      set({ error: msg });
      throw e;
    }
  },

  logout: async () => {
    const auth = getClientAuth();
    await signOut(auth);
    document.cookie = "fb-auth=; path=/; max-age=0";
  },

  clearError: () => set({ error: null }),

  _setUser: (user) => set({ user, loading: false }),
}));
