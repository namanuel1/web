"use client";

import { useState } from "react";
import { clearCheckoutOrigin, rememberCheckoutOrigin, trackEvent } from "@/lib/analytics/client";
import { inferPlanTier } from "@/lib/analytics/events";
import { getClientAuth } from "@/lib/firebase";
import { redirectToCheckout } from "@/lib/checkout";

interface PlanPickerProps {
  hasUsedTrial: boolean;
  checkoutOrigin: string;
  sourceSurface: string;
  ctaName: string;
}

export default function PlanPicker({
  hasUsedTrial,
  checkoutOrigin,
  sourceSurface,
  ctaName,
}: PlanPickerProps) {
  const [loading, setLoading] = useState<string | null>(null);

  async function handleSubscribe(lookupKey: string) {
    setLoading(lookupKey);
    try {
      const planTier = inferPlanTier(lookupKey);
      trackEvent("cta_click", {
        cta_name: ctaName,
        source_surface: sourceSurface,
        destination: "stripe_checkout",
        logged_in: true,
        plan_key: lookupKey,
        plan_tier: planTier,
      });
      const auth = getClientAuth();
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error("Please log in again.");
      rememberCheckoutOrigin(checkoutOrigin);
      trackEvent("checkout_start", {
        checkout_origin: checkoutOrigin,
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
        <span className="mt-3 text-[12px] leading-[1.3] text-white/30">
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
        <span className="mt-3 text-[12px] leading-[1.3] text-white/30">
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
