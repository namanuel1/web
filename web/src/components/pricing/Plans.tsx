"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { shouldRequireEmailVerification } from "@/lib/email-verification";
import { getClientAuth } from "@/lib/firebase";
import { rememberCheckoutOrigin, trackEvent } from "@/lib/analytics/client";
import { inferPlanTier } from "@/lib/analytics/events";
import { useAuthStore } from "@/store/auth-store";
import { redirectToCheckout } from "@/lib/checkout";

export function Plans() {
  return (
    <div className="grid w-full grid-cols-1 gap-5 md:grid-cols-2">
      <PlanCard
        name="Monthly"
        price="$20"
        period="/month"
        lookupKey="standard_monthly"
        ctaLabel="Start 1-month free trial"
        features={[
          "1-month free trial",
          "Unlimited dashboards",
          "AI due diligence reports",
          "Real-time stock data",
        ]}
      />
      <PlanCard
        name="Yearly"
        price="$240"
        period="/year"
        badge="Annual billing"
        lookupKey="standard_yearly"
        ctaLabel="Start 1-month free trial"
        featured
        features={[
          "1-month free trial",
          "Everything in Monthly",
          "Simple annual renewal",
        ]}
      />
    </div>
  );
}

function PlanCard({
  name,
  price,
  period,
  features,
  lookupKey,
  ctaLabel,
  badge,
  featured,
}: {
  name: string;
  price: string;
  period: string;
  features: string[];
  lookupKey: string;
  ctaLabel: string;
  badge?: string;
  featured?: boolean;
}) {
  const [loading, setLoading] = useState(false);
  const user = useAuthStore((s) => s.user);
  const router = useRouter();
  const planTier = inferPlanTier(lookupKey);

  const handleCheckout = async () => {
    trackEvent("cta_click", {
      cta_name: "pricing_start_trial",
      source_surface: featured ? "pricing_card_featured" : "pricing_card",
      destination: user ? "stripe_checkout" : "/register",
      logged_in: Boolean(user),
      plan_key: lookupKey,
      plan_tier: planTier,
    });

    if (!user) {
      router.push(`/register?plan=${lookupKey}`);
      return;
    }

    if (shouldRequireEmailVerification(user)) {
      alert("Please verify your email address before subscribing.");
      return;
    }

    setLoading(true);
    try {
      const auth = getClientAuth();
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error("Unauthorized. Please log in.");

      rememberCheckoutOrigin("pricing_landing");
      trackEvent("checkout_start", {
        checkout_origin: "pricing_landing",
        plan_key: lookupKey,
        plan_tier: planTier,
      });
      const url = await redirectToCheckout(idToken, lookupKey);
      window.location.href = url;
    } catch (error) {
      console.error("Checkout error:", error);
      alert(error instanceof Error ? error.message : "Failed to start checkout. Please try again.");
      setLoading(false);
    }
  };

  return (
    <div
      className={`relative flex flex-col rounded-[20px] border p-7 md:p-8 transition-all duration-500 ${
        featured
          ? "border-[#E1CA96]/20 bg-[#1f281f] shadow-[0_0_40px_rgba(225,202,150,0.04)]"
          : "border-white/[0.06] bg-[#1c241c]"
      }`}
    >
      {badge && (
        <span className="absolute -top-3 right-6 inline-flex items-center rounded-full bg-[#E1CA96] px-3 py-1 text-[11px] font-semibold text-[#111] shadow-sm">
          {badge}
        </span>
      )}

      <div className="rel-stack-2x">
        {/* Plan name + price */}
        <div className="rel-stack-1x">
          <p className="text-[11px] font-semibold uppercase tracking-[0.25em] text-white/25">
            {name}
          </p>
          <div className="flex items-baseline gap-1.5">
            <span className="text-[2.5rem] font-semibold tracking-[-0.03em] text-white md:text-[3rem]">
              {price}
            </span>
            <span className="text-[15px] text-white/30">{period}</span>
          </div>
        </div>

        {/* Features */}
        <ul className="space-y-4">
          {features.map((feat) => (
            <li key={feat} className="flex items-start gap-3 text-[14px] text-white/45">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#E1CA96]/[0.08] ring-1 ring-[#E1CA96]/[0.1]">
                <Check className="h-3 w-3 text-[#E1CA96]/80" />
              </span>
              {feat}
            </li>
          ))}
        </ul>
      </div>

      {/* CTA */}
      <div className="mt-auto rel-stack-1x">
        <p className="text-[12px] text-white/20">
          {featured
            ? "Best value for teams shipping every week. 1-month free trial included."
            : "Flexible option when you need research on demand. Try free for 1 month."}
        </p>
        <button
          onClick={handleCheckout}
          disabled={loading}
          className={`w-full rounded-xl py-3.5 text-[15px] font-semibold transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed ${
            featured
              ? "bg-[#E1CA96] text-[#111] hover:bg-[#d6bf88]"
              : "bg-white/[0.06] text-white/70 ring-1 ring-white/[0.08] hover:bg-white/[0.1] hover:text-white/90"
          }`}
        >
          {loading ? "Loading..." : ctaLabel}
        </button>
      </div>
    </div>
  );
}
