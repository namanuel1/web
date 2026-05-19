const ACCESS_STATUSES = new Set(["active", "trialing", "past_due"]);

function toDate(value: unknown): Date | null {
  if (!value) return null;

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value === "object" && value !== null && "toDate" in value) {
    const candidate = value as { toDate?: () => Date };
    if (typeof candidate.toDate === "function") {
      const date = candidate.toDate();
      return Number.isNaN(date.getTime()) ? null : date;
    }
  }

  return null;
}

export function hasAiFeatureAccess(userData: Record<string, unknown> | null | undefined): boolean {
  if (!userData) return false;
  if (userData.accessRevoked === true) return false;

  const status =
    typeof userData.subscriptionStatus === "string"
      ? userData.subscriptionStatus
      : null;

  if (status && ACCESS_STATUSES.has(status)) {
    return true;
  }

  const trialEnd = toDate(userData.trialEnd);
  return !!trialEnd && trialEnd.getTime() > Date.now();
}

export function hasIntroSearchCredit(userData: Record<string, unknown> | null | undefined): boolean {
  if (userData?.introSearchUsed === true) return false;
  if (userData?.accessRevoked === true) return false;
  if (userData?.hasUsedTrial === true) return false;
  if (typeof userData?.stripeCustomerId === "string" && userData.stripeCustomerId) return false;
  if (typeof userData?.stripeSubscriptionId === "string" && userData.stripeSubscriptionId) return false;

  return true;
}

export function hasAiFeatureAccessOrIntroSearch(
  userData: Record<string, unknown> | null | undefined,
): boolean {
  return hasAiFeatureAccess(userData) || hasIntroSearchCredit(userData);
}

export function getAiFeatureAccessError(
  userData: Record<string, unknown> | null | undefined,
): string {
  if (hasAiFeatureAccessOrIntroSearch(userData)) {
    return "";
  }

  return userData?.hasUsedTrial === true
    ? "AI features require an active subscription."
    : "Your included first AI search has been used. Start a free trial to keep building.";
}
