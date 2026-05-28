"use client";

import { useEffect } from "react";
import { identifyUser, clearUser } from "@/lib/analytics/client";
import { getAuthProviderLabel } from "@/lib/analytics/events";
import { shouldRequireEmailVerification } from "@/lib/email-verification";
import { logSignupQueryStep } from "@/lib/signup-query-logger";
import { useSubscription } from "@/lib/subscription";
import { useAuthStore } from "@/store/auth-store";

export default function AuthProvider({ children }: { children: React.ReactNode }) {
  const setUser = useAuthStore((s) => s._setUser);
  const user = useAuthStore((s) => s.user);
  const shouldFetchSubscription = user && !shouldRequireEmailVerification(user);
  const { subscription } = useSubscription(shouldFetchSubscription ? user.uid : null);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    void (async () => {
      const [{ getClientAuth }, { onAuthStateChanged }] = await Promise.all([
        import("@/lib/firebase"),
        import("firebase/auth"),
      ]);

      if (cancelled) return;

      const auth = getClientAuth();
      unsubscribe = onAuthStateChanged(auth, (nextUser) => {
        if (nextUser) {
          document.cookie = `fb-auth=1; path=/; max-age=${60 * 60 * 24 * 7}; SameSite=Lax`;
          logSignupQueryStep("auth_state_signed_in", {
            auth_provider: getAuthProviderLabel(
              nextUser.providerData.map((provider) => provider.providerId),
            ),
            email_verified: nextUser.emailVerified,
          });
        } else {
          document.cookie = "fb-auth=; path=/; max-age=0";
          logSignupQueryStep("auth_state_signed_out");
        }

        setUser(nextUser);
      });
    })();

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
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
    logSignupQueryStep("auth_identity_updated", {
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
