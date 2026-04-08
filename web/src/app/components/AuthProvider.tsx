"use client";

import { useEffect } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { getClientAuth } from "@/lib/firebase";
import { useAuthStore } from "@/store/auth-store";

export default function AuthProvider({ children }: { children: React.ReactNode }) {
  const setUser = useAuthStore((s) => s._setUser);

  useEffect(() => {
    const auth = getClientAuth();
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setUser(user);
      if (user) {
        document.cookie = `fb-auth=1; path=/; max-age=${60 * 60 * 24 * 7}; SameSite=Lax`;

        // UX redirect for unverified email/password users (backend enforces this too)
        const isEmailProvider = user.providerData.some(
          (p) => p.providerId === "password",
        );
        if (isEmailProvider && !user.emailVerified && window.location.pathname !== "/verify-email") {
          // Reload from server — cached state may be stale after verification
          await user.reload();
          if (!user.emailVerified) {
            window.location.href = "/verify-email";
          } else {
            // User actually verified — refresh token so backend accepts it
            await user.getIdToken(true);
            setUser(auth.currentUser);
          }
        }
      } else {
        document.cookie = "fb-auth=; path=/; max-age=0";
      }
    });
    return unsubscribe;
  }, [setUser]);

  return <>{children}</>;
}
