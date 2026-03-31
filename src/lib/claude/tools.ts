import Anthropic from "@anthropic-ai/sdk";

/**
 * Tool registry — define research tools here.
 * Each tool has a schema (for Claude) and a handler (runs server-side).
 * Add new tools by adding entries to TOOL_HANDLERS and TOOL_SCHEMAS.
 */

// ── Tool handler type ──────────────────────────────────────────────

type ToolHandler = (input: Record<string, unknown>) => Promise<string>;

// ── Tool handlers (server-side execution) ──────────────────────────

const TOOL_HANDLERS: Record<string, ToolHandler> = {
  web_search: async (input) => {
    const query = input.query as string;
    const count = (input.count as number) || 5;

    const apiKey = process.env.BRAVE_SEARCH_API_KEY;
    if (!apiKey) {
      return JSON.stringify({ error: "BRAVE_SEARCH_API_KEY not configured. Set it in your environment variables." });
    }

    const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${count}`;
    const res = await fetch(url, {
      headers: { "Accept": "application/json", "Accept-Encoding": "gzip", "X-Subscription-Token": apiKey },
    });

    if (!res.ok) {
      return JSON.stringify({ error: `Search failed: ${res.status} ${res.statusText}` });
    }

    const data = await res.json();
    const results = (data.web?.results || []).map((r: Record<string, unknown>) => ({
      title: r.title,
      url: r.url,
      description: r.description,
    }));

    return JSON.stringify(results);
  },

  fetch_url: async (input) => {
    const url = input.url as string;

    // Block internal URLs
    if (/localhost|127\.0\.0\.1|192\.168\.|10\.|\.local/i.test(url)) {
      return JSON.stringify({ error: "Cannot fetch internal URLs" });
    }

    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "WidgetAgent/1.0", "Accept": "application/json, text/html, text/plain, */*" },
        signal: AbortSignal.timeout(10000),
      });

      if (!res.ok) {
        return JSON.stringify({ error: `Fetch failed: ${res.status} ${res.statusText}` });
      }

      const contentType = res.headers.get("content-type") || "";
      let text: string;

      if (contentType.includes("application/json")) {
        const json = await res.json();
        text = JSON.stringify(json, null, 2);
      } else {
        text = await res.text();
        // Strip HTML tags for readability, keep text content
        text = text.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
                   .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
                   .replace(/<[^>]+>/g, " ")
                   .replace(/\s+/g, " ")
                   .trim();
      }

      // Truncate to avoid blowing up context
      if (text.length > 8000) {
        text = text.slice(0, 8000) + "\n...[truncated]";
      }

      return text;
    } catch (err) {
      return JSON.stringify({ error: `Fetch error: ${err instanceof Error ? err.message : String(err)}` });
    }
  },
};

// ── Tool schemas (sent to Claude) ──────────────────────────────────

const TOOL_SCHEMAS: Anthropic.Messages.Tool[] = [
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

// ── Public API ─────────────────────────────────────────────────────

export function getToolSchemas(): Anthropic.Messages.Tool[] {
  return TOOL_SCHEMAS;
}

export async function executeTool(name: string, input: Record<string, unknown>): Promise<string> {
  const handler = TOOL_HANDLERS[name];
  if (!handler) {
    return JSON.stringify({ error: `Unknown tool: ${name}` });
  }
  try {
    return await handler(input);
  } catch (err) {
    return JSON.stringify({ error: `Tool ${name} failed: ${err instanceof Error ? err.message : String(err)}` });
  }
}
