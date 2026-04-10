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

export function getAiFeatureAccessError(
  userData: Record<string, unknown> | null | undefined,
): string {
  if (hasAiFeatureAccess(userData)) {
    return "";
  }

  return userData?.hasUsedTrial === true
    ? "AI features require an active subscription."
    : "AI features require an active subscription or free trial.";
}
