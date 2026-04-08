"use client";

import { useEffect, useState } from "react";
import { sendEmailVerification } from "firebase/auth";
import { trackEvent } from "@/lib/analytics/client";
import { getClientAuth } from "@/lib/firebase";
import { useAuthStore } from "@/store/auth-store";

export default function VerifyEmailPage() {
  const { user, logout } = useAuthStore();
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    trackEvent("email_verification_view", { source_surface: "verify_email_page" });
  }, []);

  async function handleResend() {
    setSending(true);
    setError(null);
    try {
      const currentUser = getClientAuth().currentUser;
      if (currentUser) {
        await sendEmailVerification(currentUser);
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
    const currentUser = getClientAuth().currentUser;
    if (currentUser) {
      await currentUser.reload();
      if (currentUser.emailVerified) {
        // Force-refresh the ID token so the backend sees emailVerified: true
        await currentUser.getIdToken(true);
        trackEvent("email_verification_success");
        window.location.href = "/dashboards";
      } else {
        trackEvent("email_verification_blocked");
        setError("Email not verified yet. Please check your inbox.");
      }
    }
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
          style={{ marginTop: "1rem" }}
        >
          I&apos;ve verified my email
        </button>

        <button
          onClick={handleResend}
          className="auth-btn"
          disabled={sending}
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
