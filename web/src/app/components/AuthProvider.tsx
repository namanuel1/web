"use client";

import { useEffect } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { getClientAuth } from "@/lib/firebase";
import { useAuthStore } from "@/store/auth-store";

export default function AuthProvider({ children }: { children: React.ReactNode }) {
  const setUser = useAuthStore((s) => s._setUser);

  useEffect(() => {
    const auth = getClientAuth();
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setUser(user);
      // Optimistic cookie for proxy.ts route protection (NOT the token — just a flag)
      if (user) {
        document.cookie = `fb-auth=1; path=/; max-age=${60 * 60 * 24 * 7}; SameSite=Lax`;
      } else {
        document.cookie = "fb-auth=; path=/; max-age=0";
      }
    });
    return unsubscribe;
  }, [setUser]);

  return <>{children}</>;
}
