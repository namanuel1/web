"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuthStore } from "@/store/auth-store";
import { getClientAuth } from "@/lib/firebase";
import { clearCheckoutOrigin, rememberCheckoutOrigin, trackEvent } from "@/lib/analytics/client";
import { categorizeAuthError, inferPlanTier } from "@/lib/analytics/events";
import { redirectToCheckout } from "@/lib/checkout";
import {
  logSignupQueryError,
  logSignupQueryStep,
  startSignupQueryFlow,
} from "@/lib/signup-query-logger";

export default function RegisterPage() {
  return (
    <Suspense>
      <RegisterForm />
    </Suspense>
  );
}

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const plan = searchParams.get("plan");
  const planTier = inferPlanTier(plan);
  const { register, loginWithGoogle, error, clearError } = useAuthStore();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [redirecting, setRedirecting] = useState(false);

  async function handlePostAuth() {
    if (plan) {
      setRedirecting(true);
      logSignupQueryStep("post_auth_checkout_start", {
        plan_key: plan,
        plan_tier: planTier,
      });
      const auth = getClientAuth();
      const idToken = await auth.currentUser?.getIdToken();
      if (idToken) {
        try {
          rememberCheckoutOrigin("post_auth");
          trackEvent("checkout_start", {
            checkout_origin: "post_auth",
            plan_key: plan,
            plan_tier: planTier,
          });
          const url = await redirectToCheckout(idToken, plan);
          logSignupQueryStep("post_auth_checkout_redirect", {
            plan_key: plan,
            plan_tier: planTier,
          });
          window.location.href = url;
          return;
        } catch (error) {
          logSignupQueryError("post_auth_checkout_failed", error, {
            plan_key: plan,
            plan_tier: planTier,
          });
          clearCheckoutOrigin();
          setRedirecting(false);
          alert(error instanceof Error ? error.message : "Failed to start checkout.");
          throw error;
        }
      }
    }
    logSignupQueryStep("post_auth_dashboards_redirect", {
      has_plan: Boolean(plan),
      plan_tier: planTier,
    });
    router.push("/dashboards");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      startSignupQueryFlow({
        auth_method: "password",
        has_plan: Boolean(plan),
        plan_tier: planTier,
      });
      trackEvent("sign_up_start", {
        auth_method: "password",
        plan_key: plan,
        source_surface: "register_form",
      });
      await register(email, password, "");
      logSignupQueryStep("signup_completed", {
        auth_method: "password",
        next_route: "verify_email",
      });
      trackEvent("sign_up_complete", {
        auth_method: "password",
        plan_key: plan,
      });
      // Email/password users must verify before accessing the app
      logSignupQueryStep("email_verification_redirect", {
        auth_method: "password",
      });
      router.replace("/verify-email");
    } catch (error) {
      logSignupQueryError("signup_failed", error, {
        auth_method: "password",
      });
      trackEvent("auth_failure", {
        auth_flow: "register",
        auth_method: "password",
        error_type: categorizeAuthError(error),
      });
      setSubmitting(false);
    }
  }

  async function handleGoogle() {
    setSubmitting(true);
    try {
      startSignupQueryFlow({
        auth_method: "google",
        has_plan: Boolean(plan),
        plan_tier: planTier,
      });
      trackEvent("sign_up_start", {
        auth_method: "google",
        plan_key: plan,
        source_surface: "register_google_button",
      });
      await loginWithGoogle();
      logSignupQueryStep("signup_completed", {
        auth_method: "google",
      });
      trackEvent("sign_up_complete", {
        auth_method: "google",
        plan_key: plan,
      });
    } catch (error) {
      logSignupQueryError("signup_failed", error, {
        auth_method: "google",
      });
      trackEvent("auth_failure", {
        auth_flow: "register",
        auth_method: "google",
        error_type: categorizeAuthError(error),
      });
      setSubmitting(false);
      return;
    }

    try {
      await handlePostAuth();
    } catch {
      setSubmitting(false);
    }
  }

  if (redirecting) {
    return (
      <div className="auth-page">
        <div className="auth-card" style={{ textAlign: "center" }}>
          <p className="auth-subtitle">Setting up your free trial...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <h1 className="auth-title">Create account</h1>
        <p className="auth-subtitle">
          {plan ? "Create an account to start your free trial" : "Start building your dashboards"}
        </p>

        {error && (
          <div className="auth-error" onClick={clearError}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="auth-form">
          <input
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="auth-input"
            required
          />
          <input
            type="password"
            placeholder="Password (min 8 characters)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="auth-input"
            required
            minLength={8}
          />
          <button type="submit" className="auth-btn" disabled={submitting}>
            {submitting ? "Creating account..." : "Create account"}
          </button>
        </form>

        <div className="auth-divider">
          <span>or</span>
        </div>

        <button
          onClick={handleGoogle}
          className="auth-google-btn"
          disabled={submitting}
        >
          <svg width="18" height="18" viewBox="0 0 48 48">
            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
            <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
          </svg>
          Continue with Google
        </button>

        <p className="auth-link">
          Already have an account?{" "}
          <a href={plan ? `/login?plan=${plan}` : "/login"}>Sign in</a>
        </p>
      </div>
    </div>
  );
}
