"use client";

import { useEffect } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { getClientAuth } from "@/lib/firebase";
import { identifyUser, clearUser } from "@/lib/analytics/client";
import { getAuthProviderLabel } from "@/lib/analytics/events";
import { useSubscription } from "@/lib/subscription";
import { useAuthStore } from "@/store/auth-store";

export default function AuthProvider({ children }: { children: React.ReactNode }) {
  const setUser = useAuthStore((s) => s._setUser);
  const user = useAuthStore((s) => s.user);
  const { subscription } = useSubscription(user?.uid || null);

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

  useEffect(() => {
    if (!user) {
      clearUser();
      return;
    }

    identifyUser(user.uid, {
      auth_provider: getAuthProviderLabel(
        user.providerData.map((provider) => provider.providerId),
      ),
      email_verified: user.emailVerified,
      subscription_status: subscription?.subscriptionStatus ?? "none",
      has_used_trial: subscription?.hasUsedTrial ?? false,
    });
  }, [subscription?.hasUsedTrial, subscription?.subscriptionStatus, user]);

  return <>{children}</>;
}
