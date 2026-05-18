"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { sendEmailVerification } from "firebase/auth";
import { trackEvent } from "@/lib/analytics/client";
import { getClientAuth } from "@/lib/firebase";
import { useAuthStore } from "@/store/auth-store";

function getEmailVerificationSettings() {
  if (typeof window === "undefined") return undefined;

  return {
    url: `${window.location.origin}/verify-email?fromEmail=1`,
    handleCodeInApp: false,
  };
}

export default function VerifyEmailPage() {
  const router = useRouter();
  const { user, loading: authLoading, logout, _setUser: setUser } = useAuthStore();
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const checkingRef = useRef(false);

  useEffect(() => {
    trackEvent("email_verification_view", { source_surface: "verify_email_page" });
  }, []);

  const checkVerification = useCallback(async (options: { silent?: boolean } = {}) => {
    if (checkingRef.current) return;

    const currentUser = getClientAuth().currentUser;
    if (!currentUser) {
      if (!options.silent) setError("Sign in again to continue.");
      return;
    }

    checkingRef.current = true;
    if (!options.silent) {
      setChecking(true);
      setError(null);
    }

    try {
      await currentUser.reload();
      const refreshedUser = getClientAuth().currentUser ?? currentUser;

      if (refreshedUser.emailVerified) {
        await refreshedUser.getIdToken(true);
        setUser(refreshedUser);
        trackEvent("email_verification_success");
        router.replace("/dashboards");
        return;
      }

      if (!options.silent) {
        trackEvent("email_verification_blocked");
        setError("Email not verified yet. Please check your inbox.");
      }
    } catch (e) {
      if (!options.silent) {
        setError(e instanceof Error ? e.message : "Failed to check verification status.");
      }
    } finally {
      checkingRef.current = false;
      if (!options.silent) setChecking(false);
    }
  }, [router, setUser]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (authLoading) return;
      if (document.visibilityState === "visible") {
        void checkVerification({ silent: true });
      }
    };

    if (!authLoading && new URLSearchParams(window.location.search).has("fromEmail")) {
      void checkVerification();
    }

    window.addEventListener("focus", handleVisibilityChange);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("focus", handleVisibilityChange);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [authLoading, checkVerification]);

  async function handleResend() {
    setSending(true);
    setError(null);
    try {
      const currentUser = getClientAuth().currentUser;
      if (currentUser) {
        await sendEmailVerification(currentUser, getEmailVerificationSettings());
        setSent(true);
        trackEvent("email_verification_resend");
      }
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Failed to send verification email",
      );
    } finally {
      setSending(false);
    }
  }

  async function handleContinue() {
    await checkVerification();
  }

  return (
    <div className="auth-page">
      <div className="auth-card" style={{ textAlign: "center" }}>
        <h1 className="auth-title">Verify your email</h1>
        <p className="auth-subtitle">
          We sent a verification link to{" "}
          <strong>{user?.email ?? "your email"}</strong>.
          <br />
          Check your inbox and click the link to continue.
        </p>

        {error && <div className="auth-error">{error}</div>}

        {sent && (
          <p
            style={{
              color: "#22c55e",
              fontSize: "0.875rem",
              margin: "0.75rem 0",
            }}
          >
            Verification email sent! Check your inbox.
          </p>
        )}

        <button
          onClick={handleContinue}
          className="auth-btn"
          disabled={checking || authLoading}
          style={{ marginTop: "1rem" }}
        >
          {checking || authLoading ? "Checking..." : "I've verified my email"}
        </button>

        <button
          onClick={handleResend}
          className="auth-btn"
          disabled={sending || checking || authLoading}
          style={{
            marginTop: "0.75rem",
            background: "transparent",
            border: "1px solid rgba(225, 202, 150, .3)",
            color: "var(--white)",
          }}
        >
          {sending ? "Sending..." : "Resend verification email"}
        </button>

        <p className="auth-link" style={{ marginTop: "1.5rem" }}>
          Wrong email?{" "}
          <a
            href="#"
            onClick={(e) => {
              e.preventDefault();
              trackEvent("logout", { source_surface: "verify_email_page" });
              logout();
            }}
          >
            Sign out and try again
          </a>
        </p>
      </div>
    </div>
  );
}
