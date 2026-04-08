"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useAuthStore } from "@/store/auth-store";
import {
  buildPageLocation,
  buildPagePath,
  clearCheckoutOrigin,
  getCheckoutCancelDedupeKey,
  getCheckoutSuccessDedupeKey,
  peekCheckoutOrigin,
  trackEvent,
  trackOnce,
  trackPageView,
} from "@/lib/analytics/client";
import { mapRouteToPageType } from "@/lib/analytics/events";

export default function AnalyticsProvider() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user, loading } = useAuthStore();

  useEffect(() => {
    if (loading) return;

    const pageType = mapRouteToPageType(pathname);
    if (!pageType) return;

    const nextSearchParams = new URLSearchParams(searchParams.toString());
    const pageLocation = buildPageLocation(pathname, nextSearchParams);
    if (!pageLocation) return;

    trackPageView({
      page_type: pageType,
      page_path: buildPagePath(pathname, nextSearchParams),
      page_location: pageLocation,
      page_title: typeof document !== "undefined" ? document.title : undefined,
      logged_in: Boolean(user),
    });

    const checkoutState = searchParams.get("checkout");
    const checkoutOrigin = peekCheckoutOrigin();

    if (pathname === "/dashboards" && checkoutState === "success") {
      const sessionId = searchParams.get("session_id");
      trackOnce(getCheckoutSuccessDedupeKey(sessionId), () => {
        trackEvent("checkout_success", { checkout_origin: checkoutOrigin });
        clearCheckoutOrigin();
      });
    }

    if (pathname === "/" && checkoutState === "cancelled") {
      trackOnce(getCheckoutCancelDedupeKey(), () => {
        trackEvent("checkout_cancel", { checkout_origin: checkoutOrigin });
        clearCheckoutOrigin();
      });
    }
  }, [loading, pathname, searchParams, user]);

  return null;
}
