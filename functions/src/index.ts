import { initializeApp } from "firebase-admin/app";
import { onRequest } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { app } from "./app.js";

// Initialize Firebase Admin (uses Application Default Credentials in Cloud Functions)
initializeApp();

// Define secrets — set with: firebase functions:secrets:set <SECRET_NAME>
const anthropicKey = defineSecret("ANTHROPIC_API_KEY");
const openaiKey = defineSecret("OPENAI_API_KEY");
const tavilyApiKey = defineSecret("TAVILY_API_KEY");
const stripeSecretKey = defineSecret("STRIPE_SECRET_KEY");
const stripeWebhookSecret = defineSecret("STRIPE_WEBHOOK_SECRET");

export const api = onRequest(
  {
    timeoutSeconds: 300,
    memory: "512MiB",
    region: "us-central1",
    secrets: [anthropicKey, openaiKey, tavilyApiKey, stripeSecretKey, stripeWebhookSecret],
  },
  app,
);
