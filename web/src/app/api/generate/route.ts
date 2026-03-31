import { transform } from "sucrase";
import { runAgentLoop } from "@/lib/claude/agent-loop";
import { verifyAuth, unauthorized } from "@/lib/api-auth";
import { isRateLimited } from "@/lib/rate-limit";

function buildSystemPrompt(dashboardContext: string, widgetId: string | null) {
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
   - Define ALL style objects and static data OUTSIDE the Widget function or with useMemo. Never create new object literals inside the return statement.
   - For data that refreshes (setInterval), use useRef to store the data and only call setState when the value actually changes (compare old vs new).
   - Use useCallback for all event handlers and functions passed as props.
   - For lists/arrays, use stable keys. Never use array index as key if items can reorder.
   - Pattern for stable refresh:
     const dataRef = useRef(null);
     useEffect(() => {
       const fetchData = () => {
         fetch(url).then(r => r.json()).then(newData => {
           if (JSON.stringify(newData) !== JSON.stringify(dataRef.current)) {
             dataRef.current = newData;
             setData(newData);
           }
         });
       };
       fetchData();
       const timer = setInterval(fetchData, 30000);
       return () => clearInterval(timer);
     }, []);

7. VISUALIZATIONS:
   - SVG for charts, graphs, gauges
   - CSS for bar charts, progress bars, sparklines
   - Canvas via useRef + useEffect for complex renders

${widgetId ? `The user wants to MODIFY widget ${widgetId}. Update based on their request while preserving core functionality.` : "The user wants to ADD a new widget."}

After researching (if needed), call the create_widget tool with your JSX code.`;
}

function transpileAndValidate(jsx: string): { code: string; error?: undefined } | { code?: undefined; error: string } {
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
        finalCode
      );
    } catch (err) {
      return { error: `Compilation failed: ${err instanceof Error ? err.message : String(err)}` };
    }

    return { code: finalCode };
  } catch (err) {
    return { error: `JSX transpile failed: ${err instanceof Error ? err.message : String(err)}` };
  }
}

export async function POST(request: Request) {
  // Require authentication
  const user = await verifyAuth(request);
  if (!user) return unauthorized();

  // Rate limit: 20 generations per minute per user
  if (isRateLimited(`generate:${user.uid}`, 20, 60_000)) {
    return Response.json({ error: "Rate limit exceeded. Please wait before generating more widgets." }, { status: 429 });
  }

  const { prompt, dashboardContext, widgetId } = await request.json();

  const systemPrompt = buildSystemPrompt(dashboardContext, widgetId);
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      function send(data: Record<string, unknown>) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
      }

      try {
        const widgetResult = await runAgentLoop(systemPrompt, prompt, send);

        if (!widgetResult) {
          send({ type: "error", error: "Widget generation failed — no widget produced. Try rephrasing your request." });
          controller.close();
          return;
        }

        if (!widgetResult.jsx) {
          send({ type: "error", error: "Widget code was empty" });
          controller.close();
          return;
        }

        const result = transpileAndValidate(widgetResult.jsx);

        if (result.error) {
          send({ type: "error", error: result.error });
          controller.close();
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

      controller.close();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
