import type { NextFunction, Request, Response } from "express";
import { getFirestore } from "firebase-admin/firestore";
import { getAiFeatureAccessError, hasAiFeatureAccess } from "../lib/subscriptionAccess.js";

export async function requireAiAccess(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const uid = req.user?.uid;
  if (!uid) {
    res.status(401).json({ error: "Invalid or expired token" });
    return;
  }

  try {
    const userDoc = await getFirestore().collection("users").doc(uid).get();
    const userData = userDoc.exists ? (userDoc.data() ?? null) : null;

    if (!hasAiFeatureAccess(userData)) {
      res.status(403).json({ error: getAiFeatureAccessError(userData) });
      return;
    }

    next();
  } catch (error) {
    console.error("AI access check failed:", error);
    res.status(500).json({ error: "Failed to verify AI access" });
  }
}
