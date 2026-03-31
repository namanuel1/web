import { Router } from "express";
import Anthropic from "@anthropic-ai/sdk";
import { transform } from "sucrase";
import "../middleware/auth.js";

const router = Router();

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY || "" });

const MAX_TURNS = 10;

// ── Tool schemas ───────────────────────────────────────────────────

const TOOLS: Anthropic.Messages.Tool[] = [
  {
    name: "web_search",
    description: "Search the web for current information. Use this to research stocks, companies, news, or any topic before building a widget.",
    input_schema: {
      type: "object" as const,
      properties: {
        query: { type: "string", description: "Search query" },
        count: { type: "number", description: "Number of results (1-10, default 5)" },
      },
      required: ["query"],
    },
  },
  {
    name: "fetch_url",
    description: "Fetch content from a URL. Use this to get data from APIs or web pages found via search. Returns JSON or extracted text.",
    input_schema: {
      type: "object" as const,
      properties: {
        url: { type: "string", description: "The URL to fetch" },
      },
      required: ["url"],
    },
  },
  {
    name: "create_widget",
    description: "Create or update a dashboard widget. Call this tool LAST, after completing any research. Provide the JSX code and metadata.",
    input_schema: {
      type: "object" as const,
      properties: {
        jsx: {
          type: "string",
          description: "Complete JSX component code. Must define a function called Widget and export it as the default.",
        },
        title: { type: "string", description: "Short widget title, 2-4 words" },
        description: { type: "string", description: "One-line description of what the widget does" },
        width: { type: "number", description: "Suggested grid width 1-12, default 4" },
        height: { type: "number", description: "Suggested grid height 1-8, default 4" },
      },
      required: ["jsx", "title", "description"],
    },
  },
];

// ── Tool handlers ──────────────────────────────────────────────────

async function executeTool(name: string, input: Record<string, unknown>): Promise<string> {
  try {
    if (name === "web_search") {
      const query = input.query as string;
      const count = (input.count as number) || 5;
      const apiKey = process.env.BRAVE_SEARCH_API_KEY;
      if (!apiKey) {
        return JSON.stringify({ error: "BRAVE_SEARCH_API_KEY not configured." });
      }
      const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${count}`;
      const res = await fetch(url, {
        headers: { "Accept": "application/json", "Accept-Encoding": "gzip", "X-Subscription-Token": apiKey },
      });
      if (!res.ok) return JSON.stringify({ error: `Search failed: ${res.status}` });
      const data = await res.json();
      const results = (data.web?.results || []).map((r: Record<string, unknown>) => ({
        title: r.title, url: r.url, description: r.description,
      }));
      return JSON.stringify(results);
    }

    if (name === "fetch_url") {
      const url = input.url as string;
      if (/localhost|127\.0\.0\.1|192\.168\.|10\.|\.local/i.test(url)) {
        return JSON.stringify({ error: "Cannot fetch internal URLs" });
      }
      const res = await fetch(url, {
        headers: { "User-Agent": "WidgetAgent/1.0", "Accept": "application/json, text/html, */*" },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) return JSON.stringify({ error: `Fetch failed: ${res.status}` });
      const contentType = res.headers.get("content-type") || "";
      let text: string;
      if (contentType.includes("application/json")) {
        text = JSON.stringify(await res.json(), null, 2);
      } else {
        text = await res.text();
        text = text.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
                   .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
                   .replace(/<[^>]+>/g, " ")
                   .replace(/\s+/g, " ")
                   .trim();
      }
      if (text.length > 8000) text = text.slice(0, 8000) + "\n...[truncated]";
      return text;
    }

    return JSON.stringify({ error: `Unknown tool: ${name}` });
  } catch (err) {
    return JSON.stringify({ error: `Tool ${name} failed: ${err instanceof Error ? err.message : String(err)}` });
  }
}

// ── System prompt ──────────────────────────────────────────────────

function buildSystemPrompt(dashboardContext: string, widgetId: string | null): string {
  return `You are a widget generator for a SaaS dashboard builder with access to research tools.

WORKFLOW:
1. If the user's request needs real-world data (stocks, weather, news, sports, etc.), use web_search and fetch_url FIRST to get current information.
2. Use the researched data to build an accurate, data-driven widget.
3. For simple UI widgets (clock, calculator, notes), skip research and go straight to building.
4. Call create_widget LAST with your JSX code.

CRITICAL — REAL DATA ONLY:
- NEVER use sample, placeholder, or hardcoded fake data. Every data point in the widget must come from a real API.
- If the user asks for stock data, weather, news, scores, etc. — you MUST find a real, working API endpoint for it.
- Use web_search to find free/public APIs for the data the user wants.
- Use fetch_url to verify the API actually works and returns the expected data before building the widget.
- If after multiple search attempts you truly cannot find a working API, respond with a text message asking the user to provide an API or data source. Do NOT build a widget with fake data.
- When you find a working API, embed the real fetched data as initial state AND set up live refresh in the widget.

RESEARCH TIPS:
- web_search to discover APIs and current information
- fetch_url to test API endpoints and get real data
- Try multiple search queries if the first doesn't find a good API
- Check that API responses actually contain the fields you need before building
- You can make multiple research calls before building

CURRENT DASHBOARD STATE:
${dashboardContext || "Empty dashboard - no widgets yet."}

RULES FOR THE JSX CODE:

1. Write a standard React function component called Widget using JSX syntax.
2. Available in scope (do NOT import these):
   - React, useState, useEffect, useMemo, useCallback, useRef, useReducer
   - Fragment (React.Fragment)
   - useWidgetState(key, defaultValue) — like useState but persists across reloads.
     Returns [value, setValue]. Use for user-editable data (notes, settings, pins).
     Example: var _p = useWidgetState('notes', ''); var notes = _p[0], setNotes = _p[1];
     Keep useState for ephemeral UI state (loading, hover, modals).
3. The code must end with: export default Widget;

4. STYLING:
   - Use inline styles (JS objects)
   - Dark green/gold theme: backgrounds #161C16 / #2B362B / #1c261b
   - Text: #ffffff / #ACA885 / #918B76, muted: #626C66
   - Accent: #E1CA96 (gold), secondary: #c9b482
   - Green for positive: #4ade80, red for negative: #f87171
   - borderRadius, subtle boxShadow, gradients for polish
   - Root div: width:'100%', height:'100%', overflow:'hidden', boxSizing:'border-box'
   - fontFamily: 'system-ui, -apple-system, sans-serif'

5. DATA FETCHING:
   - For CORS-safe APIs (CoinGecko, wttr.in, jsonplaceholder, open APIs): fetch directly
   - For APIs that BLOCK browser requests (Yahoo Finance, financial APIs, APIs without CORS): use the proxy:
     fetch('/api/proxy?url=' + encodeURIComponent('https://the-actual-api-url.com/endpoint'))
   - ALWAYS proxy: Yahoo Finance, Google Finance, any API you're unsure about
   - Fetch in useEffect, store in useState, include loading + error states
   - Add auto-refresh with setInterval where appropriate (cleanup in return)
   - IMPORTANT: Use the real data you researched as initial/fallback values so the widget renders immediately

6. PREVENTING UNNECESSARY RE-RENDERS — THIS IS CRITICAL:
   - Define ALL style objects and static data OUTSIDE the Widget function or with useMemo.
   - For data that refreshes (setInterval), use useRef to store the data and only call setState when the value actually changes.
   - Use useCallback for all event handlers and functions passed as props.
   - For lists/arrays, use stable keys. Never use array index as key if items can reorder.

7. VISUALIZATIONS:
   - SVG for charts, graphs, gauges
   - CSS for bar charts, progress bars, sparklines
   - Canvas via useRef + useEffect for complex renders

${widgetId ? `The user wants to MODIFY widget ${widgetId}. Update based on their request while preserving core functionality.` : "The user wants to ADD a new widget."}

After researching (if needed), call the create_widget tool with your JSX code.`;
}

// ── Transpile ──────────────────────────────────────────────────────

function transpileAndValidate(
  jsx: string,
): { code: string; error?: undefined } | { code?: undefined; error: string } {
  let source = jsx.trim();
  if (!source.includes("export default")) {
    source += "\nexport default Widget;";
  }
  source = source.replace(/export\s+default\s+Widget\s*;?/g, "");

  try {
    const { code: transpiled } = transform(source, {
      transforms: ["jsx", "typescript"],
      jsxRuntime: "classic",
      jsxPragma: "createElement",
      jsxFragmentPragma: "Fragment",
      production: true,
    });

    const finalCode = transpiled + "\nreturn Widget;";

    try {
      new Function(
        "React", "createElement", "Fragment",
        "useState", "useEffect", "useMemo", "useCallback", "useRef", "useReducer",
        "useWidgetState",
        finalCode,
      );
    } catch (err) {
      return { error: `Compilation failed: ${err instanceof Error ? err.message : String(err)}` };
    }

    return { code: finalCode };
  } catch (err) {
    return { error: `JSX transpile failed: ${err instanceof Error ? err.message : String(err)}` };
  }
}

// ── Route ──────────────────────────────────────────────────────────

router.post("/", async (req, res) => {
  const { prompt, dashboardContext, widgetId } = req.body;

  if (!prompt || typeof prompt !== "string") {
    res.status(400).json({ error: "prompt is required" });
    return;
  }

  const systemPrompt = buildSystemPrompt(dashboardContext || "", widgetId || null);

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");

  function send(data: Record<string, unknown>) {
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  }

  try {
    // ── Agentic tool loop ──────────────────────────────────────────
    const messages: Anthropic.Messages.MessageParam[] = [
      { role: "user", content: prompt },
    ];

    type WidgetInput = {
      jsx: string;
      title: string;
      description: string;
      width: number;
      height: number;
    };

    let widgetResult: WidgetInput | null = null as WidgetInput | null;

    for (let turn = 0; turn < MAX_TURNS; turn++) {
      const stream = client.messages.stream({
        model: "claude-sonnet-4-20250514",
        max_tokens: 8192,
        system: systemPrompt,
        tools: TOOLS,
        messages,
      });

      stream.on("text", (text) => {
        send({ type: "chunk", text });
      });

      const response = await stream.finalMessage();
      messages.push({ role: "assistant", content: response.content });

      const toolBlocks = response.content.filter(
        (b): b is Anthropic.Messages.ToolUseBlock => b.type === "tool_use",
      );

      if (toolBlocks.length === 0) break;

      const toolResults: Anthropic.Messages.ToolResultBlockParam[] = [];

      for (const toolBlock of toolBlocks) {
        const input = toolBlock.input as Record<string, unknown>;

        if (toolBlock.name === "create_widget") {
          widgetResult = {
            jsx: (input.jsx as string) || "",
            title: (input.title as string) || "Widget",
            description: (input.description as string) || prompt,
            width: (input.width as number) || 4,
            height: (input.height as number) || 4,
          };
          send({ type: "chunk", text: "\n\nBuilding widget..." });
          toolResults.push({
            type: "tool_result",
            tool_use_id: toolBlock.id,
            content: "Widget received. You can stop now.",
          });
        } else {
          send({ type: "chunk", text: `\nSearching: ${toolBlock.name}...` });
          const result = await executeTool(toolBlock.name, input);
          toolResults.push({
            type: "tool_result",
            tool_use_id: toolBlock.id,
            content: result,
          });
        }
      }

      if (widgetResult) break;

      messages.push({ role: "user", content: toolResults });
    }

    // ── Process result ─────────────────────────────────────────────
    if (!widgetResult) {
      send({ type: "error", error: "Widget generation failed — no widget produced. Try rephrasing your request." });
      res.end();
      return;
    }

    if (!widgetResult.jsx) {
      send({ type: "error", error: "Widget code was empty" });
      res.end();
      return;
    }

    const result = transpileAndValidate(widgetResult.jsx);

    if (result.error) {
      send({ type: "error", error: result.error });
      res.end();
      return;
    }

    send({
      type: "result",
      code: result.code,
      title: widgetResult.title,
      description: widgetResult.description,
      width: widgetResult.width,
      height: widgetResult.height,
      widgetType: "react",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    send({ type: "error", error: msg });
  }

  res.end();
});

export default router;
