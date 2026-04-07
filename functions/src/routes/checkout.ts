import { Router } from "express";
import Stripe from "stripe";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const router = Router();

function getStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("STRIPE_SECRET_KEY not configured");
  return new Stripe(key);
}

async function verifyBearerToken(authorizationHeader?: string) {
  if (!authorizationHeader?.startsWith("Bearer ")) {
    throw new Error("unauthorized");
  }
  const idToken = authorizationHeader.slice(7).trim();
  const decoded = await getAuth().verifyIdToken(idToken);
  if (!decoded.email_verified) {
    throw new Error("email_unverified");
  }
  return decoded;
}

router.post("/create-checkout-session", async (req, res) => {
  try {
    let decoded: Awaited<ReturnType<typeof verifyBearerToken>>;
    try {
      decoded = await verifyBearerToken(req.headers.authorization);
    } catch (error) {
      if (error instanceof Error && error.message === "email_unverified") {
        return res.status(403).json({ success: false, error: "Email not verified" });
      }
      return res.status(401).json({ success: false, error: "Unauthorized. Please log in." });
    }

    const { lookup_key, success_url, cancel_url } = req.body;

    if (!lookup_key) {
      return res.status(400).json({ success: false, error: "lookup_key is required" });
    }

    const stripe = getStripe();

    const prices = await stripe.prices.list({
      lookup_keys: [lookup_key],
      expand: ["data.product"],
    });

    if (prices.data.length === 0) {
      return res.status(404).json({
        success: false,
        error: `Price with lookup_key "${lookup_key}" not found`,
      });
    }

    // Check if user already used their free trial
    const db = getFirestore();
    const userDoc = await db.collection("users").doc(decoded.uid).get();
    const hasUsedTrial = userDoc.exists && userDoc.data()?.hasUsedTrial === true;

    const origin = req.headers.origin || "http://localhost:3000";
    const sessionConfig: Stripe.Checkout.SessionCreateParams = {
      billing_address_collection: "auto",
      line_items: [{ price: prices.data[0].id, quantity: 1 }],
      mode: "subscription",
      ...(!hasUsedTrial && {
        subscription_data: {
          trial_period_days: 30,
        },
      }),
      success_url: success_url || `${origin}/dashboards?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: cancel_url || `${origin}/?checkout=cancelled#pricing`,
    };

    if (decoded?.email) {
      sessionConfig.customer_email = decoded.email;
    }

    const session = await stripe.checkout.sessions.create(sessionConfig);
    return res.status(200).json({ success: true, url: session.url });
  } catch (error) {
    console.error("Checkout session creation error:", error);
    return res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Failed to create checkout session",
    });
  }
});

router.post("/create-portal-session", async (req, res) => {
  try {
    let decoded: Awaited<ReturnType<typeof verifyBearerToken>>;
    try {
      decoded = await verifyBearerToken(req.headers.authorization);
    } catch (error) {
      if (error instanceof Error && error.message === "email_unverified") {
        return res.status(403).json({ success: false, error: "Email not verified" });
      }
      return res.status(401).json({ success: false, error: "Unauthorized. Please log in." });
    }

    const db = getFirestore();
    const userDoc = await db.collection("users").doc(decoded.uid).get();

    if (!userDoc.exists) {
      return res.status(404).json({ success: false, error: "User not found" });
    }

    const customerId = userDoc.data()?.stripeCustomerId;
    if (!customerId) {
      return res.status(400).json({
        success: false,
        error: "No Stripe customer ID found. Please subscribe first.",
      });
    }

    const stripe = getStripe();
    const origin = req.headers.origin || "http://localhost:3000";

    const portalSession = await stripe.billingPortal.sessions.create({
      customer: customerId,
      return_url: `${origin}/dashboards`,
    });

    return res.status(200).json({ success: true, url: portalSession.url });
  } catch (error) {
    console.error("Billing portal session creation error:", error);
    return res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Failed to create billing portal session",
    });
  }
});

export default router;
