import type { NextFunction, Request, Response } from "express";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import {
  getAiFeatureAccessError,
  hasAiFeatureAccess,
  hasAiFeatureAccessOrIntroSearch,
  hasIntroSearchCredit,
} from "../lib/subscriptionAccess.js";

async function consumeIntroSearchCredit(
  uid: string,
  email: string | null | undefined,
  path: string,
): Promise<boolean> {
  const userRef = getFirestore().collection("users").doc(uid);

  return getFirestore().runTransaction(async (transaction) => {
    const userDoc = await transaction.get(userRef);
    const userData = userDoc.exists ? (userDoc.data() ?? null) : null;

    if (hasAiFeatureAccess(userData)) {
      return true;
    }

    if (!hasIntroSearchCredit(userData)) {
      return false;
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

    return true;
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
    res.status(401).json({ error: "Invalid or expired token" });
    return;
  }

  try {
    if (options.consumeIntroSearch) {
      const allowed = await consumeIntroSearchCredit(uid, req.user?.email, req.originalUrl || req.path);

      if (!allowed) {
        const userDoc = await getFirestore().collection("users").doc(uid).get();
        const userData = userDoc.exists ? (userDoc.data() ?? null) : null;
        res.status(403).json({ error: getAiFeatureAccessError(userData) });
        return;
      }

      next();
      return;
    }

    const userDoc = await getFirestore().collection("users").doc(uid).get();
    const userData = userDoc.exists ? (userDoc.data() ?? null) : null;

    if (!hasAiFeatureAccessOrIntroSearch(userData)) {
      res.status(403).json({ error: getAiFeatureAccessError(userData) });
      return;
    }

    next();
  } catch (error) {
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
