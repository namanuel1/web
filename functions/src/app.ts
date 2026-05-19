import express from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { requireAuth } from "./middleware/auth.js";
import { requireAiAccess, requireConsumableAiAccess } from "./middleware/aiAccess.js";
import dashboardRoutes from "./routes/dashboards.js";
import generateRoutes from "./routes/generate.js";
import resolveRequestRoutes from "./routes/resolveRequest.js";
import textEditRoutes from "./routes/textEdit.js";
import checkoutRoutes from "./routes/checkout.js";
import webhookRoutes from "./routes/webhooks.js";
import subscriptionRoutes from "./routes/subscription.js";
import preferenceRoutes from "./routes/preferences.js";
import savedWidgetRoutes from "./routes/savedWidgets.js";
import publicShareRoutes from "./routes/publicShares.js";

const app = express();

// Firebase Functions v2 runs on Cloud Run behind Google's proxy/load balancer.
// Trust the first proxy hop so req.ip and rate limiting work correctly.
app.set("trust proxy", 1);

// CORS — explicit origin whitelist
app.use(
  cors({
    origin: process.env.CORS_ORIGINS?.split(",") || [
      "http://localhost:3000",
      "http://localhost:3001",
    ],
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  }),
);

// Webhook route — must be mounted BEFORE the json body parser.
// Firebase Cloud Functions automatically provides req.rawBody as a Buffer,
// so no express.raw() wrapper is needed.
app.use("/webhooks", webhookRoutes);

// Body parsing with size limit (for all other routes)
app.use(express.json({ limit: "5mb" }));

// Rate limiters
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests, please try again later" },
});

const writeLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many write requests, please slow down" },
});

// Health check — no auth required
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

// Checkout routes require their own auth (Bearer token verified in handler)
app.use("/checkout", checkoutRoutes);
app.use("/public/shares", publicShareRoutes);

// All other routes require authentication
app.use(requireAuth);
app.use(generalLimiter);

// Subscription status
app.use("/subscription", subscriptionRoutes);
app.use("/preferences", preferenceRoutes);

// Dashboard CRUD
app.use("/dashboards", dashboardRoutes);
app.use("/saved-widgets", savedWidgetRoutes);

// Widget generation (SSE streaming)
app.use("/generate", writeLimiter, requireConsumableAiAccess, generateRoutes);
app.use("/resolve-request", writeLimiter, requireAiAccess, resolveRequestRoutes);
app.use("/text-edit", writeLimiter, requireConsumableAiAccess, textEditRoutes);

export { app };
