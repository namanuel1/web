"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { clearCheckoutOrigin, rememberCheckoutOrigin, trackEvent } from "@/lib/analytics/client";
import { inferPlanTier } from "@/lib/analytics/events";
import { useAuthStore } from "@/store/auth-store";
import { useSubscription, type UserSubscription } from "@/lib/subscription";
import { getClientAuth } from "@/lib/firebase";
import { redirectToCheckout } from "@/lib/checkout";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL ||
  "http://localhost:5001/financeresearcher/us-central1/api";

function formatDate(date: Date | null): string {
  if (!date) return "—";
  return date.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function StatusBadge({ status }: { status: string | null }) {
  const label = status || "No plan";
  const isGood = status === "active" || status === "trialing";
  const isWarning = status === "past_due";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium tracking-wide uppercase ${
        isGood
          ? "bg-emerald-500/[0.08] text-emerald-400 ring-1 ring-emerald-500/[0.12]"
          : isWarning
            ? "bg-amber-400/[0.08] text-amber-400 ring-1 ring-amber-400/[0.12]"
            : "bg-white/[0.04] text-white/30 ring-1 ring-white/[0.06]"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          isGood ? "bg-emerald-400" : isWarning ? "bg-amber-400" : "bg-white/20"
        }`}
      />
      {label}
    </span>
  );
}

function PlanPicker({ hasUsedTrial }: { hasUsedTrial: boolean }) {
  const [loading, setLoading] = useState<string | null>(null);

  async function handleSubscribe(lookupKey: string) {
    setLoading(lookupKey);
    try {
      const planTier = inferPlanTier(lookupKey);
      trackEvent("cta_click", {
        cta_name: "settings_subscribe",
        source_surface: "settings_plan_picker",
        destination: "stripe_checkout",
        logged_in: true,
        plan_key: lookupKey,
        plan_tier: planTier,
      });
      const auth = getClientAuth();
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error("Please log in again.");
      rememberCheckoutOrigin("settings");
      trackEvent("checkout_start", {
        checkout_origin: "settings",
        plan_key: lookupKey,
        plan_tier: planTier,
      });
      const url = await redirectToCheckout(idToken, lookupKey);
      window.location.href = url;
    } catch (error) {
      clearCheckoutOrigin();
      alert(error instanceof Error ? error.message : "Something went wrong");
      setLoading(null);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {/* Monthly */}
      <button
        onClick={() => handleSubscribe("standard_monthly")}
        disabled={loading !== null}
        className="group relative flex flex-col rounded-2xl border border-white/[0.06] bg-white/[0.02] p-5 text-left transition-all duration-300 hover:border-white/[0.12] hover:bg-white/[0.04] hover:shadow-[0_8px_32px_rgba(0,0,0,0.2)] disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span className="text-[10px] font-semibold uppercase tracking-[0.25em] text-white/20">Monthly</span>
        <div className="mt-3 flex items-baseline gap-1">
          <span className="text-[28px] font-semibold tracking-tight text-white">$9.99</span>
          <span className="text-[13px] text-white/20">/month</span>
        </div>
        <div className="mt-3 h-px w-full bg-linear-to-r from-white/[0.06] to-transparent" />
        <span className="mt-3 text-[12px] leading-relaxed text-white/30">
          {hasUsedTrial ? "Cancel anytime." : "1-month free trial. Cancel anytime."}
        </span>
        <div className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-white/[0.06] py-2.5 text-[13px] font-medium text-white/60 ring-1 ring-white/[0.06] transition-all duration-300 group-hover:bg-white/[0.1] group-hover:text-white/80 group-hover:ring-white/[0.1]">
          {loading === "standard_monthly" ? (
            <span className="text-[#E1CA96]">Redirecting...</span>
          ) : (
            hasUsedTrial ? "Subscribe" : "Start free trial"
          )}
        </div>
      </button>

      {/* Yearly */}
      <button
        onClick={() => handleSubscribe("standard_yearly")}
        disabled={loading !== null}
        className="group relative flex flex-col rounded-2xl border border-[#E1CA96]/[0.12] bg-[#E1CA96]/[0.03] p-5 text-left transition-all duration-300 hover:border-[#E1CA96]/[0.2] hover:bg-[#E1CA96]/[0.05] hover:shadow-[0_8px_32px_rgba(225,202,150,0.06)] disabled:cursor-not-allowed disabled:opacity-40"
      >
        <div className="absolute -top-2.5 right-4 rounded-full bg-[#E1CA96] px-3 py-[3px] text-[10px] font-bold tracking-wide text-[#111] shadow-[0_2px_8px_rgba(225,202,150,0.2)]">
          BEST VALUE
        </div>
        <span className="text-[10px] font-semibold uppercase tracking-[0.25em] text-white/20">Yearly</span>
        <div className="mt-3 flex items-baseline gap-1">
          <span className="text-[28px] font-semibold tracking-tight text-white">$89.99</span>
          <span className="text-[13px] text-white/20">/year</span>
        </div>
        <div className="mt-3 h-px w-full bg-linear-to-r from-[#E1CA96]/[0.1] to-transparent" />
        <span className="mt-3 text-[12px] leading-relaxed text-white/30">
          {hasUsedTrial ? "Save 3 months." : "1-month free trial. Save 3 months."}
        </span>
        <div className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#E1CA96] py-2.5 text-[13px] font-semibold text-[#111] shadow-[0_0_24px_rgba(225,202,150,0.1)] transition-all duration-300 group-hover:shadow-[0_0_32px_rgba(225,202,150,0.15)]">
          {loading === "standard_yearly" ? (
            "Redirecting..."
          ) : (
            hasUsedTrial ? "Subscribe" : "Start free trial"
          )}
        </div>
      </button>
    </div>
  );
}

function BillingSection({ subscription }: { subscription: UserSubscription | null }) {
  const [loading, setLoading] = useState(false);

  async function openBillingPortal() {
    setLoading(true);
    try {
      trackEvent("cta_click", {
        cta_name: "settings_manage_billing",
        source_surface: "settings_billing",
        destination: "billing_portal",
        logged_in: true,
      });
      const auth = getClientAuth();
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error("Please log in again.");

      const res = await fetch(`${API_BASE}/checkout/create-portal-session`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({}),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to open billing portal");
      }

      const data = await res.json();
      if (data.success && data.url) {
        trackEvent("billing_portal_open", {
          subscription_status: subscription?.subscriptionStatus || "none",
        });
        window.location.href = data.url;
      }
    } catch (error) {
      alert(error instanceof Error ? error.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  const status = subscription?.subscriptionStatus;
  const isActive = status === "active" || status === "trialing" || status === "past_due";
  const isTrial = status === "trialing";

  return (
    <div className="overflow-hidden rounded-2xl border border-white/[0.06] bg-[#1e261e]">
      {/* Section header */}
      <div className="flex items-center gap-3 border-b border-white/[0.04] px-6 py-4">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#E1CA96]/[0.08] ring-1 ring-[#E1CA96]/[0.1]">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#E1CA96" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <rect x="1" y="4" width="22" height="16" rx="2" ry="2" />
            <line x1="1" y1="10" x2="23" y2="10" />
          </svg>
        </div>
        <div>
          <h2 className="text-[14px] font-semibold text-white">Billing & Subscription</h2>
          <p className="text-[11px] text-white/25">Manage your plan and payment details</p>
        </div>
      </div>

      {/* Body */}
      <div className="px-6 py-5">
        {/* Info rows */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-white/35">Status</span>
            <StatusBadge status={subscription?.subscriptionStatus || null} />
          </div>

          {isTrial && subscription?.trialEnd && (
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-white/35">Trial ends</span>
              <span className="text-[13px] font-medium text-white/80">{formatDate(subscription.trialEnd)}</span>
            </div>
          )}

          {subscription?.subscriptionCurrentPeriodEnd && !isTrial && (
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-white/35">
                {subscription.subscriptionCancelAtPeriodEnd ? "Access until" : "Next billing date"}
              </span>
              <span className="text-[13px] font-medium text-white/80">
                {formatDate(subscription.subscriptionCurrentPeriodEnd)}
              </span>
            </div>
          )}
        </div>

        {subscription?.subscriptionCancelAtPeriodEnd && (
          <div className="mt-4 flex items-center gap-2 rounded-xl bg-amber-400/[0.06] px-4 py-3 ring-1 ring-amber-400/[0.08]">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#facc15" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            <p className="text-[12px] text-amber-400/80">
              Your subscription will cancel at the end of the current period.
            </p>
          </div>
        )}

        {/* Actions */}
        <div className="mt-6">
          {isActive ? (
            <button
              className="group inline-flex items-center gap-2.5 rounded-xl bg-[#E1CA96] px-6 py-3 text-[13px] font-semibold text-[#111] shadow-[0_0_0_1px_rgba(225,202,150,0.3),0_2px_8px_rgba(0,0,0,0.2)] transition-all duration-200 hover:shadow-[0_0_0_1px_rgba(225,202,150,0.4),0_4px_16px_rgba(0,0,0,0.3)] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40"
              onClick={openBillingPortal}
              disabled={loading}
            >
              {loading ? "Opening..." : "Manage billing"}
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="transition-transform duration-200 group-hover:translate-x-0.5">
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                <polyline points="15 3 21 3 21 9" />
                <line x1="10" y1="14" x2="21" y2="3" />
              </svg>
            </button>
          ) : (
            <div>
              <p className="mb-5 text-[13px] text-white/30">
                {status === "canceled"
                  ? "Your subscription has ended. Choose a plan to resubscribe."
                  : "Get started with a plan to unlock all features."}
              </p>
              <PlanPicker hasUsedTrial={subscription?.hasUsedTrial ?? false} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function AccountSection({ user, onLogout }: { user: { email: string | null; displayName: string | null }; onLogout: () => void }) {
  const initial = (user.displayName?.[0] || user.email?.[0] || "?").toUpperCase();

  return (
    <div className="overflow-hidden rounded-2xl border border-white/[0.06] bg-[#1e261e]">
      {/* Section header */}
      <div className="flex items-center gap-3 border-b border-white/[0.04] px-6 py-4">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#E1CA96]/[0.08] ring-1 ring-[#E1CA96]/[0.1]">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#E1CA96" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
            <circle cx="12" cy="7" r="4" />
          </svg>
        </div>
        <div>
          <h2 className="text-[14px] font-semibold text-white">Account</h2>
          <p className="text-[11px] text-white/25">Your profile and authentication</p>
        </div>
      </div>

      {/* Body */}
      <div className="px-6 py-5">
        {/* User identity */}
        <div className="mb-6 flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#E1CA96]/[0.08] text-[18px] font-semibold text-[#E1CA96]/60 ring-1 ring-[#E1CA96]/[0.1]">
            {initial}
          </div>
          <div className="min-w-0">
            {user.displayName && (
              <p className="truncate text-[14px] font-medium text-white/90">{user.displayName}</p>
            )}
            <p className="truncate text-[13px] text-white/35">{user.email}</p>
          </div>
        </div>

        {/* Divider */}
        <div className="h-px w-full bg-white/[0.04]" />

        {/* Sign out */}
        <div className="mt-5">
          <button
            className="group inline-flex items-center gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-5 py-2.5 text-[13px] font-medium text-white/40 transition-all duration-200 hover:border-red-500/20 hover:bg-red-500/[0.06] hover:text-red-400"
            onClick={onLogout}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="transition-transform duration-200 group-hover:-translate-x-0.5">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const router = useRouter();
  const { user, loading: authLoading, logout } = useAuthStore();
  const { subscription, loading: subLoading } = useSubscription(user?.uid || null);

  if (authLoading || subLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#161C16]">
        <div className="flex items-center gap-3 text-[13px] text-white/30">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-white/10 border-t-[#E1CA96]/50" />
          Loading...
        </div>
      </div>
    );
  }

  return (
    <>
      <header className="app-header">
        <span className="app-header-logo">Modelitt</span>
        <div className="app-header-user">
          <span className="app-header-email">
            {user?.displayName || user?.email}
          </span>
        </div>
      </header>

      <div className="min-h-screen bg-[#161C16] px-6 pt-24 pb-16">
        <div className="mx-auto max-w-[600px]">
          {/* Back link */}
          <button
            className="group mb-8 flex items-center gap-2 border-none bg-transparent text-[13px] text-white/30 transition-colors duration-200 hover:text-white/60 cursor-pointer"
            onClick={() => router.push("/dashboards")}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="transition-transform duration-200 group-hover:-translate-x-0.5">
              <line x1="19" y1="12" x2="5" y2="12" />
              <polyline points="12 19 5 12 12 5" />
            </svg>
            Dashboards
          </button>

          {/* Page title */}
          <div className="mb-10">
            <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-white">Settings</h1>
            <p className="mt-1 text-[14px] text-white/25">Manage your account and subscription</p>
          </div>

          {/* Sections */}
          <div className="space-y-5">
            <BillingSection subscription={subscription} />
            <AccountSection
              user={{ email: user?.email || null, displayName: user?.displayName || null }}
              onLogout={async () => {
                trackEvent("logout", { source_surface: "settings_page" });
                await logout();
                router.push("/");
              }}
            />
          </div>
        </div>
      </div>
    </>
  );
}
