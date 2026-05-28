import type { NextFunction, Request, Response } from "express";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import {
  getAiFeatureAccessError,
  hasAiFeatureAccess,
  hasAiFeatureAccessOrIntroSearch,
  hasIntroSearchCredit,
} from "../lib/subscriptionAccess.js";
import { logRequestError, logRequestStep, logRequestWarn } from "../lib/requestLog.js";

async function consumeIntroSearchCredit(
  uid: string,
  email: string | null | undefined,
  path: string,
): Promise<{ allowed: boolean; accessSource: "plan" | "intro_search" | "denied" }> {
  const userRef = getFirestore().collection("users").doc(uid);

  return getFirestore().runTransaction(async (transaction) => {
    const userDoc = await transaction.get(userRef);
    const userData = userDoc.exists ? (userDoc.data() ?? null) : null;

    if (hasAiFeatureAccess(userData)) {
      return { allowed: true, accessSource: "plan" };
    }

    if (!hasIntroSearchCredit(userData)) {
      return { allowed: false, accessSource: "denied" };
    }

    transaction.set(
      userRef,
      {
        email: email ?? null,
        introSearchUsed: true,
        introSearchUsedAt: FieldValue.serverTimestamp(),
        introSearchUsedPath: path,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

    return { allowed: true, accessSource: "intro_search" };
  });
}

async function verifyAiAccess(
  req: Request,
  res: Response,
  next: NextFunction,
  options: { consumeIntroSearch: boolean },
): Promise<void> {
  const uid = req.user?.uid;
  if (!uid) {
    logRequestWarn(req, "ai_access_missing_user");
    res.status(401).json({ error: "Invalid or expired token" });
    return;
  }

  try {
    logRequestStep(req, "ai_access_check_started", {
      consume_intro_search: options.consumeIntroSearch,
    });

    if (options.consumeIntroSearch) {
      const result = await consumeIntroSearchCredit(uid, req.user?.email, req.originalUrl || req.path);

      if (!result.allowed) {
        const userDoc = await getFirestore().collection("users").doc(uid).get();
        const userData = userDoc.exists ? (userDoc.data() ?? null) : null;
        logRequestWarn(req, "ai_access_denied", {
          consume_intro_search: true,
          access_source: result.accessSource,
        });
        res.status(403).json({ error: getAiFeatureAccessError(userData) });
        return;
      }

      logRequestStep(req, "ai_access_granted", {
        consume_intro_search: true,
        access_source: result.accessSource,
      });
      next();
      return;
    }

    const userDoc = await getFirestore().collection("users").doc(uid).get();
    const userData = userDoc.exists ? (userDoc.data() ?? null) : null;

    if (!hasAiFeatureAccessOrIntroSearch(userData)) {
      logRequestWarn(req, "ai_access_denied", {
        consume_intro_search: false,
      });
      res.status(403).json({ error: getAiFeatureAccessError(userData) });
      return;
    }

    logRequestStep(req, "ai_access_granted", {
      consume_intro_search: false,
      access_source: hasAiFeatureAccess(userData) ? "plan" : "intro_search",
    });
    next();
  } catch (error) {
    logRequestError(req, "ai_access_check_failed", error);
    console.error("AI access check failed:", error);
    res.status(500).json({ error: "Failed to verify AI access" });
  }
}

export async function requireAiAccess(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  await verifyAiAccess(req, res, next, { consumeIntroSearch: false });
}

export async function requireConsumableAiAccess(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  await verifyAiAccess(req, res, next, { consumeIntroSearch: true });
}
