"use client";

import { useEffect, useState } from "react";
import { useAuthStore } from "@/store/auth-store";
import { apiGet } from "./api-client";
import { shouldRequireEmailVerification } from "./email-verification";

export type SubscriptionStatus =
  | "active"
  | "trialing"
  | "past_due"
  | "unpaid"
  | "canceled"
  | "paused"
  | "incomplete"
  | "incomplete_expired"
  | null;

export interface UserSubscription {
  subscriptionStatus: SubscriptionStatus;
  accessRevoked: boolean;
  stripeSubscriptionId: string | null;
  stripeCustomerId: string | null;
  subscriptionCancelAtPeriodEnd: boolean;
  subscriptionCurrentPeriodEnd: Date | null;
  subscriptionCurrentPeriodStart: Date | null;
  subscriptionCanceledAt: Date | null;
  accessRevokedAt: Date | null;
  accessRevokedReason: string | null;
  trialStart: Date | null;
  trialEnd: Date | null;
  hasUsedTrial: boolean;
  introSearchUsed: boolean;
}

export function checkPlanAccess(subscription: UserSubscription | null): boolean {
  if (!subscription) return false;
  if (subscription.accessRevoked) return false;
  const status = subscription.subscriptionStatus;
  if (status === "active" || status === "trialing" || status === "past_due") {
    return true;
  }

  return !!subscription.trialEnd && subscription.trialEnd.getTime() > Date.now();
}

export function hasIntroSearchCredit(subscription: UserSubscription | null): boolean {
  if (!subscription) return false;
  if (subscription.introSearchUsed === true) return false;
  if (subscription.accessRevoked) return false;
  if (subscription.hasUsedTrial) return false;
  if (subscription.stripeCustomerId || subscription.stripeSubscriptionId) return false;

  return true;
}

export function checkAccess(subscription: UserSubscription | null): boolean {
  return checkPlanAccess(subscription) || hasIntroSearchCredit(subscription);
}

export function getAccessMessage(subscription: UserSubscription | null): string {
  if (checkAccess(subscription)) {
    return "";
  }

  if (subscription?.introSearchUsed) {
    return "Your included first AI search has been used. Start a free trial to keep building.";
  }

  return subscription?.hasUsedTrial
    ? "AI features require an active subscription."
    : "Start your free trial to use AI features.";
}

export function getAccessCtaLabel(subscription: UserSubscription | null): string {
  return subscription?.hasUsedTrial ? "View plans" : "Start free trial";
}

interface SubscriptionResponse {
  subscription: {
    subscriptionStatus: SubscriptionStatus;
    accessRevoked: boolean;
    stripeSubscriptionId: string | null;
    stripeCustomerId: string | null;
    subscriptionCancelAtPeriodEnd: boolean;
    subscriptionCurrentPeriodEnd: string | null;
    subscriptionCurrentPeriodStart: string | null;
    subscriptionCanceledAt: string | null;
    accessRevokedAt: string | null;
    accessRevokedReason: string | null;
    trialStart: string | null;
    trialEnd: string | null;
    hasUsedTrial: boolean;
    introSearchUsed: boolean;
  } | null;
}

function parseDate(iso: string | null): Date | null {
  return iso ? new Date(iso) : null;
}

export function useSubscription(userId: string | null) {
  const [subscription, setSubscription] = useState<UserSubscription | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      if (!userId) {
        if (!cancelled) {
          setSubscription(null);
          setError(null);
          setLoading(false);
        }
        return;
      }

      setLoading(true);

      try {
        const res = await apiGet<SubscriptionResponse>("/subscription");
        if (cancelled) return;

        if (!res.subscription) {
          setSubscription(null);
        } else {
          const s = res.subscription;
          setSubscription({
            subscriptionStatus: s.subscriptionStatus,
            accessRevoked: s.accessRevoked,
            stripeSubscriptionId: s.stripeSubscriptionId,
            stripeCustomerId: s.stripeCustomerId,
            subscriptionCancelAtPeriodEnd: s.subscriptionCancelAtPeriodEnd,
            subscriptionCurrentPeriodEnd: parseDate(s.subscriptionCurrentPeriodEnd),
            subscriptionCurrentPeriodStart: parseDate(s.subscriptionCurrentPeriodStart),
            subscriptionCanceledAt: parseDate(s.subscriptionCanceledAt),
            accessRevokedAt: parseDate(s.accessRevokedAt),
            accessRevokedReason: s.accessRevokedReason,
            trialStart: parseDate(s.trialStart),
            trialEnd: parseDate(s.trialEnd),
            hasUsedTrial: s.hasUsedTrial,
            introSearchUsed: s.introSearchUsed,
          });
        }
        setError(null);
      } catch (err) {
        if (cancelled) return;
        console.error("Error fetching subscription:", err);
        setError(err instanceof Error ? err : new Error("Unknown error"));
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [userId]);

  return { subscription, loading, error };
}

export function useHasAccess(): boolean {
  const user = useAuthStore((s) => s.user);
  const { subscription } = useSubscription(
    user && !shouldRequireEmailVerification(user) ? user.uid : null,
  );
  return checkAccess(subscription);
}
