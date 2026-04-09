"use client";

import { useEffect } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { getClientAuth } from "@/lib/firebase";
import { identifyUser, clearUser } from "@/lib/analytics/client";
import { getAuthProviderLabel } from "@/lib/analytics/events";
import { shouldRequireEmailVerification } from "@/lib/email-verification";
import { useSubscription } from "@/lib/subscription";
import { useAuthStore } from "@/store/auth-store";

export default function AuthProvider({ children }: { children: React.ReactNode }) {
  const setUser = useAuthStore((s) => s._setUser);
  const user = useAuthStore((s) => s.user);
  const { subscription } = useSubscription(user?.uid || null);

  useEffect(() => {
    const auth = getClientAuth();
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      let user = nextUser;
      let checkedVerificationState = false;

      if (user) {
        document.cookie = `fb-auth=1; path=/; max-age=${60 * 60 * 24 * 7}; SameSite=Lax`;

        if (shouldRequireEmailVerification(user)) {
          checkedVerificationState = true;
          await user.reload();
          user = auth.currentUser;
        }

        if (shouldRequireEmailVerification(user)) {
          setUser(user);
          if (window.location.pathname !== "/verify-email") {
            window.location.href = "/verify-email";
          }
          return;
        }

        if (user && checkedVerificationState) {
          await user.getIdToken(true);
          user = auth.currentUser;
        }
      } else {
        document.cookie = "fb-auth=; path=/; max-age=0";
      }

      setUser(user);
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
