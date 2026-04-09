import type { UserInfo, UserRecord } from "firebase-admin/auth";

// Commit 035d1db introduced mandatory email verification on April 7, 2026 at 10:43:15 PM PDT.
const EMAIL_VERIFICATION_ROLLOUT_AT_MS = Date.parse("2026-04-08T05:43:15.000Z");

function hasPasswordProvider(providerData: UserInfo[]): boolean {
  return providerData.some((provider) => provider.providerId === "password");
}

function parseTimestamp(value: string | null | undefined): number | null {
  const timestamp = Date.parse(value ?? "");
  return Number.isFinite(timestamp) ? timestamp : null;
}

export function shouldRequireEmailVerification(
  user: Pick<UserRecord, "emailVerified" | "providerData" | "metadata">,
): boolean {
  if (user.emailVerified || !hasPasswordProvider(user.providerData)) {
    return false;
  }

  const createdAtMs = parseTimestamp(user.metadata.creationTime);
  if (createdAtMs === null) {
    return false;
  }

  return createdAtMs >= EMAIL_VERIFICATION_ROLLOUT_AT_MS;
}
