import { Router } from "express";
import { getFirestore } from "firebase-admin/firestore";
import "../middleware/auth.js";

const router = Router();
const db = () => getFirestore();

router.get("/", async (req, res) => {
  const { uid } = req.user!;
  const doc = await db().collection("users").doc(uid).get();

  if (!doc.exists) {
    res.json({ subscription: null });
    return;
  }

  const data = doc.data()!;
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
