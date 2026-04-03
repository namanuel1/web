import { Router, type Request, type Response } from "express";
import Stripe from "stripe";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

const router = Router();

function getStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("STRIPE_SECRET_KEY not configured");
  return new Stripe(key);
}

router.post("/stripe", async (req: Request, res: Response) => {
  const sig = req.headers["stripe-signature"] as string;
  if (!sig) {
    return res.status(400).json({ error: "Missing stripe-signature header" });
  }

  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    return res.status(500).json({ error: "Stripe webhook secret not configured" });
  }

  const stripe = getStripe();
  let event: Stripe.Event;

  try {
    const rawBody = (req as any).rawBody;
    if (!rawBody) {
      throw new Error("Raw request body is not available — ensure this runs in Firebase Cloud Functions");
    }
    event = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret);
  } catch (err) {
    console.error("Webhook signature verification failed:", err);
    return res.status(400).json({
      error: `Webhook Error: ${err instanceof Error ? err.message : "Unknown error"}`,
    });
  }

  const db = getFirestore();

  async function findUserByEmail(email: string) {
    const snapshot = await db.collection("users").where("email", "==", email).limit(1).get();
    return snapshot.empty ? null : snapshot.docs[0];
  }

  async function updateSubscription(
    userDoc: FirebaseFirestore.QueryDocumentSnapshot,
    subscription: Stripe.Subscription,
    customerId: string,
  ) {
    const status = subscription.status;
    const update: Record<string, any> = {
      stripeCustomerId: customerId,
      stripeSubscriptionId: subscription.id,
      subscriptionStatus: status,
      subscriptionCancelAtPeriodEnd: subscription.cancel_at_period_end,
      subscriptionUpdatedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    const periodEnd = (subscription as any).current_period_end;
    const periodStart = (subscription as any).current_period_start;
    if (periodEnd) update.subscriptionCurrentPeriodEnd = new Date(periodEnd * 1000);
    if (periodStart) update.subscriptionCurrentPeriodStart = new Date(periodStart * 1000);

    const trialStart = (subscription as any).trial_start;
    const trialEnd = (subscription as any).trial_end;
    if (trialStart) update.trialStart = new Date(trialStart * 1000);
    if (trialEnd) update.trialEnd = new Date(trialEnd * 1000);

    await userDoc.ref.update(update);
    return status;
  }

  try {
    switch (event.type) {
      case "customer.created": {
        const customer = event.data.object as Stripe.Customer;
        if (customer.email) {
          const userDoc = await findUserByEmail(customer.email);
          if (userDoc) {
            await userDoc.ref.update({
              stripeCustomerId: customer.id,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        }
        await db.collection("StripeUsers").add({
          customerId: customer.id,
          customerEmail: customer.email || null,
          createdAt: FieldValue.serverTimestamp(),
        });
        break;
      }

      case "customer.subscription.created": {
        const subscription = event.data.object as Stripe.Subscription;
        const customer = await stripe.customers.retrieve(subscription.customer as string);
        if (customer.deleted || !("email" in customer) || !customer.email) break;

        const userDoc = await findUserByEmail(customer.email);
        if (!userDoc) break;

        const status = await updateSubscription(userDoc, subscription, customer.id);
        if (status === "active" || status === "trialing") {
          const grantUpdate: Record<string, any> = {
            accessRevoked: false,
            accessGrantedAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          };
          if (status === "trialing") {
            grantUpdate.hasUsedTrial = true;
          }
          await userDoc.ref.update(grantUpdate);
        }
        break;
      }

      case "customer.subscription.updated": {
        const subscription = event.data.object as Stripe.Subscription;
        const customer = await stripe.customers.retrieve(subscription.customer as string);
        if (customer.deleted || !("email" in customer) || !customer.email) break;

        const userDoc = await findUserByEmail(customer.email);
        if (!userDoc) break;

        const status = await updateSubscription(userDoc, subscription, customer.id);

        if (status === "active" || status === "trialing") {
          await userDoc.ref.update({
            accessRevoked: false,
            accessRestoredAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else if (status === "unpaid" || status === "paused") {
          await userDoc.ref.update({
            accessRevoked: true,
            accessRevokedAt: FieldValue.serverTimestamp(),
            accessRevokedReason: status,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        break;
      }

      case "customer.subscription.deleted": {
        const subscription = event.data.object as Stripe.Subscription;
        const customer = await stripe.customers.retrieve(subscription.customer as string);
        if (customer.deleted || !("email" in customer) || !customer.email) break;

        const userDoc = await findUserByEmail(customer.email);
        if (!userDoc) break;

        await userDoc.ref.update({
          subscriptionStatus: "canceled",
          stripeSubscriptionId: null,
          subscriptionCanceledAt: FieldValue.serverTimestamp(),
          subscriptionUpdatedAt: FieldValue.serverTimestamp(),
          accessRevoked: true,
          accessRevokedAt: FieldValue.serverTimestamp(),
          accessRevokedReason: "canceled",
          updatedAt: FieldValue.serverTimestamp(),
        });
        break;
      }

      case "invoice.paid": {
        const invoice = event.data.object as Stripe.Invoice;
        const subscriptionId = (invoice as any).subscription as string | null;
        if (!subscriptionId) break;

        const customer = await stripe.customers.retrieve(invoice.customer as string);
        if (customer.deleted || !("email" in customer) || !customer.email) break;

        const userDoc = await findUserByEmail(customer.email);
        if (!userDoc) break;

        const subscription = await stripe.subscriptions.retrieve(subscriptionId);
        const status = await updateSubscription(userDoc, subscription, customer.id);

        if (status === "active") {
          await userDoc.ref.update({
            accessRevoked: false,
            accessRestoredAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        break;
      }

      case "invoice.payment_failed": {
        const invoice = event.data.object as Stripe.Invoice;
        const subscriptionId = (invoice as any).subscription as string | null;
        if (!subscriptionId) break;

        const customer = await stripe.customers.retrieve(invoice.customer as string);
        if (customer.deleted || !("email" in customer) || !customer.email) break;

        const userDoc = await findUserByEmail(customer.email);
        if (!userDoc) break;

        const subscription = await stripe.subscriptions.retrieve(subscriptionId);
        const status = await updateSubscription(userDoc, subscription, customer.id);

        if (status === "unpaid") {
          await userDoc.ref.update({
            accessRevoked: true,
            accessRevokedAt: FieldValue.serverTimestamp(),
            accessRevokedReason: "unpaid",
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        break;
      }

      default:
        console.log(`Unhandled event type: ${event.type}`);
    }

    return res.json({ received: true });
  } catch (error) {
    console.error("Error processing webhook:", error);
    return res.status(500).json({ error: "Webhook processing failed" });
  }
});

export default router;
