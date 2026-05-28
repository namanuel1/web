import { Router } from "express";
import { getFirestore } from "firebase-admin/firestore";
import "../middleware/auth.js";
import { logRequestStep } from "../lib/requestLog.js";

const router = Router();
const db = () => getFirestore();

router.get("/", async (req, res) => {
  const { uid } = req.user!;
  const doc = await db().collection("users").doc(uid).get();

  if (!doc.exists) {
    logRequestStep(req, "api_subscription_loaded", {
      exists: false,
    });
    res.json({ subscription: null });
    return;
  }

  const data = doc.data()!;
  logRequestStep(req, "api_subscription_loaded", {
    exists: true,
    subscription_status: data.subscriptionStatus || "none",
    has_used_trial: data.hasUsedTrial === true,
    intro_search_used: data.introSearchUsed === true,
  });
  res.json({
    subscription: {
      subscriptionStatus: data.subscriptionStatus || null,
      accessRevoked: data.accessRevoked === true,
      stripeSubscriptionId: data.stripeSubscriptionId || null,
      stripeCustomerId: data.stripeCustomerId || null,
      subscriptionCancelAtPeriodEnd: data.subscriptionCancelAtPeriodEnd === true,
      subscriptionCurrentPeriodEnd: data.subscriptionCurrentPeriodEnd?.toDate()?.toISOString() || null,
      subscriptionCurrentPeriodStart: data.subscriptionCurrentPeriodStart?.toDate()?.toISOString() || null,
      subscriptionCanceledAt: data.subscriptionCanceledAt?.toDate()?.toISOString() || null,
      accessRevokedAt: data.accessRevokedAt?.toDate()?.toISOString() || null,
      accessRevokedReason: data.accessRevokedReason || null,
      trialStart: data.trialStart?.toDate()?.toISOString() || null,
      trialEnd: data.trialEnd?.toDate()?.toISOString() || null,
      hasUsedTrial: data.hasUsedTrial === true,
      introSearchUsed: data.introSearchUsed === true,
    },
  });
});

export default router;
