import "dotenv/config";
import express from "express";
import cors from "cors";
import Anthropic from "@anthropic-ai/sdk";
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import yahooFinance from "yahoo-finance2";

// ── Firebase ────────────────────────────────────────────────────────────────

const serviceAccountPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
if (serviceAccountPath) {
  const { readFileSync } = await import("fs");
  const sa = JSON.parse(readFileSync(serviceAccountPath, "utf-8"));
  initializeApp({ credential: cert(sa), projectId: sa.project_id });
} else {
  initializeApp({ projectId: process.env.FIREBASE_PROJECT_ID || "financeresearcher" });
}
const db = getFirestore();

// ── Express ─────────────────────────────────────────────────────────────────

const app = express();
app.use(cors({ origin: process.env.CORS_ORIGINS?.split(",") || "http://localhost:3000" }));
app.use(express.json());

// ── Helpers ─────────────────────────────────────────────────────────────────

function pick(obj, keys) {
  const result = {};
  for (const k of keys) result[k] = obj?.[k] ?? null;
  return result;
}

function truncate(text, max = 500) {
  if (!text) return text;
  return text.length <= max ? text : text.slice(0, max) + "...";
}

function cleanValue(v) {
  if (v === undefined) return null;
  if (typeof v === "number" && !isFinite(v)) return null;
  if (v instanceof Date) return v.toISOString();
  return v;
}

function cleanRecord(record) {
  const clean = {};
  for (const [k, v] of Object.entries(record)) clean[k] = cleanValue(v);
  return clean;
}

// ── Finance Tools ───────────────────────────────────────────────────────────

async function getStockPrice(ticker) {
  try {
    const quote = await yahooFinance.quote(ticker);
    if (!quote || !quote.regularMarketPrice) {
      return { error: `Could not find data for ticker '${ticker}'. Check the symbol.` };
    }
    return {
      shortName: quote.shortName,
      symbol: quote.symbol,
      currency: quote.currency,
      currentPrice: quote.regularMarketPrice,
      previousClose: quote.regularMarketPreviousClose,
      open: quote.regularMarketOpen,
      dayHigh: quote.regularMarketDayHigh,
      dayLow: quote.regularMarketDayLow,
      volume: quote.regularMarketVolume,
      marketCap: quote.marketCap,
      fiftyTwoWeekHigh: quote.fiftyTwoWeekHigh,
      fiftyTwoWeekLow: quote.fiftyTwoWeekLow,
      fiftyDayAverage: quote.fiftyDayAverage,
      twoHundredDayAverage: quote.twoHundredDayAverage,
    };
  } catch (e) {
    return { error: `Error fetching price for '${ticker}': ${e.message}` };
  }
}

async function getCompanyInfo(ticker) {
  try {
    const result = await yahooFinance.quoteSummary(ticker, {
      modules: ["assetProfile", "defaultKeyStatistics", "financialData", "summaryDetail", "price"],
    });
    const profile = result.assetProfile || {};
    const stats = result.defaultKeyStatistics || {};
    const fin = result.financialData || {};
    const summary = result.summaryDetail || {};
    const price = result.price || {};

    const info = {
      longName: price.longName,
      shortName: price.shortName,
      symbol: price.symbol,
      sector: profile.sector,
      industry: profile.industry,
      country: profile.country,
      city: profile.city,
      state: profile.state,
      website: profile.website,
      fullTimeEmployees: profile.fullTimeEmployees,
      longBusinessSummary: truncate(profile.longBusinessSummary, 1000),
      marketCap: price.marketCap,
      enterpriseValue: stats.enterpriseValue,
      trailingPE: summary.trailingPE,
      forwardPE: stats.forwardPE,
      pegRatio: stats.pegRatio,
      priceToBook: stats.priceToBook,
      priceToSalesTrailing12Months: summary.priceToSalesTrailing12Months,
      dividendYield: summary.dividendYield,
      dividendRate: summary.dividendRate,
      beta: summary.beta,
      trailingEps: fin.trailingEps ?? stats.trailingEps,
      forwardEps: fin.forwardEps ?? stats.forwardEps,
      returnOnEquity: fin.returnOnEquity,
      returnOnAssets: fin.returnOnAssets,
      revenueGrowth: fin.revenueGrowth,
      earningsGrowth: fin.earningsGrowth,
      profitMargins: fin.profitMargins,
      operatingMargins: fin.operatingMargins,
      grossMargins: fin.grossMargins,
    };

    if (!info.longName && !info.shortName) {
      return { error: `Could not find company info for ticker '${ticker}'.` };
    }
    return info;
  } catch (e) {
    return { error: `Error fetching info for '${ticker}': ${e.message}` };
  }
}

async function getFinancials(ticker, statement = "all") {
  try {
    const modules = [];
    if (statement === "all" || statement === "income") modules.push("incomeStatementHistory");
    if (statement === "all" || statement === "balance") modules.push("balanceSheetHistory");
    if (statement === "all" || statement === "cashflow") modules.push("cashflowStatementHistory");

    const data = await yahooFinance.quoteSummary(ticker, { modules });
    const result = {};

    if (data.incomeStatementHistory?.incomeStatementHistory?.length) {
      result.income_statement = data.incomeStatementHistory.incomeStatementHistory.map(cleanRecord);
    }
    if (data.balanceSheetHistory?.balanceSheetStatements?.length) {
      result.balance_sheet = data.balanceSheetHistory.balanceSheetStatements.map(cleanRecord);
    }
    if (data.cashflowStatementHistory?.cashflowStatements?.length) {
      result.cash_flow = data.cashflowStatementHistory.cashflowStatements.map(cleanRecord);
    }

    if (!Object.keys(result).length) {
      return { error: `No financial data found for '${ticker}'.` };
    }
    return result;
  } catch (e) {
    return { error: `Error fetching financials for '${ticker}': ${e.message}` };
  }
}

async function getHistoricalPrices(ticker, period = "1mo", interval = "1d") {
  const validPeriods = ["1d", "5d", "1mo", "3mo", "6mo", "1y", "2y", "5y", "10y", "ytd", "max"];
  const validIntervals = ["1m", "2m", "5m", "15m", "30m", "60m", "90m", "1h", "1d", "5d", "1wk", "1mo", "3mo"];

  if (!validPeriods.includes(period)) return { error: `Invalid period '${period}'. Valid: ${validPeriods}` };
  if (!validIntervals.includes(interval)) return { error: `Invalid interval '${interval}'. Valid: ${validIntervals}` };

  try {
    const result = await yahooFinance.chart(ticker, { period1: periodToDate(period), interval });
    if (!result?.quotes?.length) {
      return { error: `No historical data for '${ticker}'.` };
    }
    return result.quotes.map((q) => ({
      Date: q.date?.toISOString() ?? null,
      Open: cleanValue(q.open),
      High: cleanValue(q.high),
      Low: cleanValue(q.low),
      Close: cleanValue(q.close),
      Volume: cleanValue(q.volume),
    }));
  } catch (e) {
    return { error: `Error fetching history for '${ticker}': ${e.message}` };
  }
}

function periodToDate(period) {
  const now = new Date();
  const map = {
    "1d": 1, "5d": 5, "1mo": 30, "3mo": 90, "6mo": 180,
    "1y": 365, "2y": 730, "5y": 1825, "10y": 3650,
  };
  if (period === "ytd") return new Date(now.getFullYear(), 0, 1);
  if (period === "max") return new Date("1970-01-01");
  const days = map[period] || 30;
  return new Date(now.getTime() - days * 86400000);
}

async function getAnalystRecommendations(ticker) {
  try {
    const data = await yahooFinance.quoteSummary(ticker, { modules: ["recommendationTrend", "upgradeDowngradeHistory"] });
    const history = data.upgradeDowngradeHistory?.history;
    if (!history?.length) {
      return { error: `No analyst recommendations found for '${ticker}'.` };
    }
    return history.slice(0, 20).map((r) => ({
      date: r.epochGradeDate ? new Date(r.epochGradeDate * 1000).toISOString() : null,
      firm: r.firm,
      toGrade: r.toGrade,
      fromGrade: r.fromGrade,
      action: r.action,
    }));
  } catch (e) {
    return { error: `Error fetching recommendations for '${ticker}': ${e.message}` };
  }
}

async function compareStocks(tickers) {
  if (tickers.length > 10) return { error: "Maximum 10 tickers for comparison." };
  const results = [];
  for (const ticker of tickers) {
    const data = await getStockPrice(ticker);
    if (!data.error) {
      try {
        const quote = await yahooFinance.quote(ticker);
        data.trailingPE = quote.trailingPE ?? null;
        data.forwardPE = quote.forwardPE ?? null;
        data.dividendYield = quote.dividendYield ?? null;
        data.beta = quote.beta ?? null;
      } catch { /* ignore */ }
    }
    results.push(data);
  }
  return results;
}

async function getNews(ticker) {
  try {
    const result = await yahooFinance.search(ticker, { newsCount: 10 });
    const news = result.news;
    if (!news?.length) return { error: `No news found for '${ticker}'.` };
    return news.slice(0, 10).map((a) => ({
      title: a.title,
      publisher: a.publisher,
      link: a.link,
      publishDate: a.providerPublishTime ? new Date(a.providerPublishTime * 1000).toISOString() : null,
      summary: truncate(a.title, 300),
    }));
  } catch (e) {
    return { error: `Error fetching news for '${ticker}': ${e.message}` };
  }
}

const TOOLS = {
  get_stock_price: (p) => getStockPrice(p.ticker),
  get_company_info: (p) => getCompanyInfo(p.ticker),
  get_financials: (p) => getFinancials(p.ticker, p.statement || "all"),
  get_historical_prices: (p) => getHistoricalPrices(p.ticker, p.period || "1mo", p.interval || "1d"),
  get_analyst_recommendations: (p) => getAnalystRecommendations(p.ticker),
  compare_stocks: (p) => compareStocks(Array.isArray(p.tickers) ? p.tickers : [p.tickers]),
  get_news: (p) => getNews(p.ticker),
};

// ── Routes: Finance Tools ───────────────────────────────────────────────────

app.post("/api/tools/call", async (req, res) => {
  const { tool, params = {} } = req.body;
  if (!tool || !TOOLS[tool]) {
    return res.status(400).json({ error: `Unknown tool: ${tool}. Available: ${Object.keys(TOOLS).join(", ")}` });
  }
  try {
    const result = await TOOLS[tool](params);
    res.json({ result });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Routes: Claude Chat (SSE) ───────────────────────────────────────────────

app.post("/api/chat", async (req, res) => {
  const { messages, systemPrompt = "", apiKey } = req.body;
  if (!apiKey) return res.status(400).json({ error: "API key required" });

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");

  const client = new Anthropic({ apiKey });
  const apiMessages = messages.map((m) => ({ role: m.role, content: m.content }));

  try {
    const stream = client.messages.stream({
      model: "claude-sonnet-4-20250514",
      max_tokens: 4096,
      system: systemPrompt,
      messages: apiMessages,
    });

    stream.on("text", (text) => {
      res.write(`data: ${JSON.stringify({ text })}\n\n`);
    });

    stream.on("end", () => {
      res.write("data: [DONE]\n\n");
      res.end();
    });

    stream.on("error", (err) => {
      res.write(`data: ${JSON.stringify({ error: String(err) })}\n\n`);
      res.end();
    });
  } catch (e) {
    res.write(`data: ${JSON.stringify({ error: String(e) })}\n\n`);
    res.end();
  }
});

// ── Routes: CLAUDE.md (Firestore) ───────────────────────────────────────────

const settingsDoc = () => db.collection("settings").doc("main");

app.get("/api/claude-md", async (_req, res) => {
  const doc = await settingsDoc().get();
  res.json({ content: doc.exists ? doc.data().claudeMd || "" : "" });
});

app.put("/api/claude-md", async (req, res) => {
  await settingsDoc().set({ claudeMd: req.body.content }, { merge: true });
  res.json({ ok: true });
});

// ── Routes: Profiles (Firestore) ────────────────────────────────────────────

const profilesCol = () => db.collection("profiles");

app.get("/api/profiles", async (_req, res) => {
  const snap = await profilesCol().orderBy("createdAt").get();
  const profiles = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  res.json({ profiles });
});

app.post("/api/profiles", async (req, res) => {
  const { name, description = "", layout } = req.body;
  const id = name.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
  const now = new Date().toISOString();

  const settingsSnap = await settingsDoc().get();
  const settings = settingsSnap.exists ? settingsSnap.data() : {};

  const profile = {
    name,
    description,
    claudeMd: settings.claudeMd || "",
    mcpServers: settings.mcpServers || {},
    layout: layout || { widgets: [] },
    createdAt: now,
    updatedAt: now,
  };

  await profilesCol().doc(id).set(profile);
  res.json({ ok: true, profile: { id, ...profile } });
});

app.put("/api/profiles", async (req, res) => {
  const id = req.query.id;
  const activate = req.query.activate === "true";
  if (!id) return res.status(400).json({ error: "Missing id" });

  const doc = await profilesCol().doc(id).get();
  if (!doc.exists) return res.status(404).json({ error: "Profile not found" });

  if (activate) {
    const profile = doc.data();
    await settingsDoc().set({
      claudeMd: profile.claudeMd || "",
      mcpServers: profile.mcpServers || {},
    }, { merge: true });
  }

  res.json({ ok: true });
});

app.delete("/api/profiles", async (req, res) => {
  const id = req.query.id;
  if (!id) return res.status(400).json({ error: "Missing id" });
  await profilesCol().doc(id).delete();
  res.json({ ok: true });
});

// ── Routes: MCP Servers (Firestore) ─────────────────────────────────────────

app.get("/api/mcp-servers", async (_req, res) => {
  const doc = await settingsDoc().get();
  res.json({ mcpServers: doc.exists ? doc.data().mcpServers || {} : {} });
});

app.put("/api/mcp-servers", async (req, res) => {
  await settingsDoc().set({ mcpServers: req.body.mcpServers }, { merge: true });
  res.json({ ok: true });
});

// ── Routes: Memory (Firestore) ──────────────────────────────────────────────

const memoryCol = () => db.collection("memory");

app.get("/api/memory", async (_req, res) => {
  const snap = await memoryCol().orderBy("filename").get();
  const files = snap.docs.map((d) => d.data());
  res.json({ files });
});

app.put("/api/memory", async (req, res) => {
  const { filename, content } = req.body;
  if (!filename || typeof content !== "string") {
    return res.status(400).json({ error: "Missing filename or content" });
  }
  await memoryCol().doc(filename).set({ filename, content });
  res.json({ ok: true });
});

app.delete("/api/memory", async (req, res) => {
  const { filename } = req.body;
  if (!filename) return res.status(400).json({ error: "Missing filename" });
  await memoryCol().doc(filename).delete();
  res.json({ ok: true });
});

// ── Routes: Health ──────────────────────────────────────────────────────────

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

// ── Start ───────────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 8000;
app.listen(PORT, () => {
  console.log(`Finance Researcher API running on port ${PORT}`);
});
