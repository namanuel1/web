import { getAuth } from "firebase-admin/auth";
import type { Request, Response, NextFunction } from "express";
import { shouldRequireEmailVerification } from "../lib/email-verification.js";
import { logRequestError, logRequestStep, logRequestWarn } from "../lib/requestLog.js";

export interface AuthUser {
  uid: string;
  email: string | null;
}

interface VerifiedAuthUser extends AuthUser {
  emailVerified: boolean;
  mustVerifyEmail: boolean;
}

type CachedTokenEntry = VerifiedAuthUser & {
  expiresAt: number;
};

const TOKEN_CACHE_TTL_MS = 60_000;
const TOKEN_CACHE_MAX_ENTRIES = 256;
const TOKEN_CACHE_EXPIRY_SKEW_MS = 5_000;
const tokenCache = new Map<string, CachedTokenEntry>();

// Extend Express Request via declaration merging
declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

function readCachedToken(token: string): VerifiedAuthUser | null {
  const cached = tokenCache.get(token);
  if (!cached) return null;
  if (Date.now() >= cached.expiresAt) {
    tokenCache.delete(token);
    return null;
  }

  return {
    uid: cached.uid,
    email: cached.email,
    emailVerified: cached.emailVerified,
    mustVerifyEmail: cached.mustVerifyEmail,
  };
}

function evictExpiredTokens(now = Date.now()) {
  for (const [token, entry] of tokenCache) {
    if (now >= entry.expiresAt) {
      tokenCache.delete(token);
    }
  }
}

function trimTokenCache() {
  if (tokenCache.size < TOKEN_CACHE_MAX_ENTRIES) {
    return;
  }

  evictExpiredTokens();
  if (tokenCache.size < TOKEN_CACHE_MAX_ENTRIES) {
    return;
  }

  const overflow = tokenCache.size - TOKEN_CACHE_MAX_ENTRIES + 1;
  let removed = 0;
  for (const token of tokenCache.keys()) {
    tokenCache.delete(token);
    removed += 1;
    if (removed >= overflow) {
      break;
    }
  }
}

function getCacheExpiry(expSeconds?: number): number {
  const ttlExpiry = Date.now() + TOKEN_CACHE_TTL_MS;
  if (typeof expSeconds !== "number" || !Number.isFinite(expSeconds)) {
    return ttlExpiry;
  }

  return Math.max(Date.now(), Math.min(ttlExpiry, (expSeconds * 1000) - TOKEN_CACHE_EXPIRY_SKEW_MS));
}

export async function verifyFirebaseBearerToken(
  authorizationHeader?: string,
): Promise<VerifiedAuthUser> {
  if (!authorizationHeader?.startsWith("Bearer ")) {
    throw new Error("unauthorized");
  }

  const token = authorizationHeader.slice(7).trim();
  if (!token) {
    throw new Error("unauthorized");
  }

  const cached = readCachedToken(token);
  if (cached) {
    return cached;
  }

  const decoded = await getAuth().verifyIdToken(token);
  let mustVerifyEmail = false;

  if (decoded.email_verified !== true && decoded.firebase.sign_in_provider === "password") {
    const userRecord = await getAuth().getUser(decoded.uid);
    mustVerifyEmail = shouldRequireEmailVerification(userRecord);
  }

  const verifiedUser: VerifiedAuthUser = {
    uid: decoded.uid,
    email: decoded.email || null,
    emailVerified: decoded.email_verified === true,
    mustVerifyEmail,
  };

  trimTokenCache();
  tokenCache.set(token, {
    ...verifiedUser,
    expiresAt: getCacheExpiry(decoded.exp),
  });

  return verifiedUser;
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    logRequestStep(req, "api_auth_check_started");
    const decoded = await verifyFirebaseBearerToken(req.headers.authorization);
    logRequestStep(req, "api_auth_verified", {
      uid: decoded.uid,
      email_verified: decoded.emailVerified,
      must_verify_email: decoded.mustVerifyEmail,
    });

    // Block post-rollout unverified email/password users from all protected routes.
    if (decoded.mustVerifyEmail) {
      logRequestWarn(req, "api_auth_email_verification_blocked", {
        uid: decoded.uid,
      });
      res.status(403).json({ error: "Email not verified" });
      return;
    }

    req.user = {
      uid: decoded.uid,
      email: decoded.email,
    };
    next();
  } catch (error) {
    logRequestError(req, "api_auth_failed", error);
    res.status(401).json({ error: "Invalid or expired token" });
  }
}
