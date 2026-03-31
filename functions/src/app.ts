import express from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { requireAuth } from "./middleware/auth.js";
import dashboardRoutes from "./routes/dashboards.js";
import generateRoutes from "./routes/generate.js";

const app = express();

// CORS — explicit origin whitelist
app.use(
  cors({
    origin: process.env.CORS_ORIGINS?.split(",") || [
      "http://localhost:3000",
      "http://localhost:3001",
    ],
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  }),
);

// Body parsing with size limit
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

// All other routes require authentication
app.use(requireAuth);
app.use(generalLimiter);

// Dashboard CRUD
app.use("/dashboards", dashboardRoutes);

// Widget generation (SSE streaming)
app.use("/generate", writeLimiter, generateRoutes);

export { app };
