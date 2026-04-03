"use client";

import { useEffect, useState } from "react";
import { useAuthStore } from "@/store/auth-store";
import { apiGet } from "./api-client";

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
}

export function checkAccess(subscription: UserSubscription | null): boolean {
  if (!subscription) return false;
  if (subscription.accessRevoked) return false;
  const status = subscription.subscriptionStatus;
  return status === "active" || status === "trialing" || status === "past_due";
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
    if (!userId) {
      setSubscription(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    apiGet<SubscriptionResponse>("/subscription")
      .then((res) => {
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
          });
        }
        setError(null);
      })
      .catch((err) => {
        console.error("Error fetching subscription:", err);
        setError(err instanceof Error ? err : new Error("Unknown error"));
      })
      .finally(() => setLoading(false));
  }, [userId]);

  return { subscription, loading, error };
}

export function useHasAccess(): boolean {
  const user = useAuthStore((s) => s.user);
  const { subscription } = useSubscription(user?.uid || null);
  return checkAccess(subscription);
}
