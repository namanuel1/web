import Anthropic from "@anthropic-ai/sdk";
import { withRetry } from "./retry";

type SendEvent = (event: Record<string, unknown>) => void;

export interface WidgetDraft {
  jsx: string;
  title: string;
  description: string;
  width: number;
  height: number;
}

interface ToolExecutionContext {
  signal: AbortSignal;
  send: SendEvent;
}

type ToolValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

interface AgentToolDefinition<TInput extends object> {
  name: string;
  description: string;
  inputSchema: Anthropic.Messages.Tool["input_schema"];
  readonly: boolean;
  maxResultChars: number;
  validate(input: Record<string, unknown>): ToolValidationResult<TInput>;
  execute(input: TInput, context: ToolExecutionContext): Promise<string>;
}

type SearchInput = {
  query: string;
  count?: number;
  allowed_domains?: string[];
  blocked_domains?: string[];
};
type FetchInput = { url: string; prompt?: string };
type AskUserInput = { question: string; context?: string };
type CreateWidgetInput = WidgetDraft;
type SearchResultItem = {
  title: string;
  url: string;
  domain: string | null;
  snippet: string;
  age: string | null;
};

const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const FETCH_CACHE_TTL_MS = 15 * 60 * 1000;

type CacheEntry = {
  value: string;
  expiresAt: number;
};

const searchCache = new Map<string, CacheEntry>();
const fetchCache = new Map<string, CacheEntry>();

function ok<T>(value: T) {
  return { ok: true as const, value };
}

function fail(error: string) {
  return { ok: false as const, error };
}

function clampCount(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(1, Math.min(10, Math.floor(value)))
    : fallback;
}

function normalizeDomains(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const normalized = value
    .filter((domain): domain is string => typeof domain === "string")
    .map((domain) => domain.trim().toLowerCase())
    .filter(Boolean);
  return normalized.length > 0 ? Array.from(new Set(normalized)) : undefined;
}

function truncate(text: string, maxChars: number): string {
  return text.length > maxChars ? `${text.slice(0, maxChars)}\n...[truncated]` : text;
}

function readCache(cache: Map<string, CacheEntry>, key: string): string | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function writeCache(
  cache: Map<string, CacheEntry>,
  key: string,
  value: string,
  ttlMs: number,
): string {
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
  return value;
}

function buildSearchCacheKey(input: SearchInput): string {
  return JSON.stringify({
    query: input.query,
    count: clampCount(input.count, 5),
    allowed_domains: input.allowed_domains ?? [],
    blocked_domains: input.blocked_domains ?? [],
  });
}

function buildFetchCacheKey(input: FetchInput, normalizedUrl: string): string {
  return JSON.stringify({
    url: normalizedUrl,
    prompt: input.prompt ?? "",
  });
}

function scoreSearchResult(
  result: SearchResultItem,
  input: SearchInput,
): number {
  let score = 0;
  const haystack = `${result.title} ${result.snippet}`.toLowerCase();
  const domain = (result.domain ?? "").toLowerCase();
  const queryTokens = input.query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 3);

  for (const token of queryTokens) {
    if (haystack.includes(token)) score += 5;
    if (domain.includes(token)) score += 3;
  }

  if (input.allowed_domains?.includes(domain)) score += 30;
  if (input.blocked_domains?.includes(domain)) score -= 50;

  if (/\.(gov|edu)$/.test(domain)) score += 16;
  if (/(docs|developer|api|help|support)\./.test(domain)) score += 12;
  if (/(github\.com|npmjs\.com|pypi\.org|mozilla\.org|w3\.org)/.test(domain)) score += 10;
  if (/(medium\.com|substack\.com|blogspot\.com|wordpress\.com)/.test(domain)) score -= 6;
  if (/\/docs\/|\/documentation\/|\/api\/|\/reference\//.test(result.url.toLowerCase())) score += 10;
  if (/press release|sponsored|advertisement/i.test(haystack)) score -= 8;

  if (result.age) {
    const age = result.age.toLowerCase();
    if (/hour|minute|just now|today/.test(age)) score += 6;
    else if (/day|yesterday/.test(age)) score += 4;
    else if (/week/.test(age)) score += 2;
    else if (/month|year/.test(age)) score -= 1;
  }

  return score;
}

function buildSearchQuery(input: SearchInput): string {
  const allowed = input.allowed_domains?.map((domain) => `site:${domain}`) ?? [];
  const blocked = input.blocked_domains?.map((domain) => `-site:${domain}`) ?? [];

  const filters: string[] = [];
  if (allowed.length === 1) {
    filters.push(allowed[0]);
  } else if (allowed.length > 1) {
    filters.push(`(${allowed.join(" OR ")})`);
  }
  filters.push(...blocked);

  return filters.length > 0
    ? `${input.query} ${filters.join(" ")}`
    : input.query;
}

function isBlockedUrl(url: string): boolean {
  return /localhost|127\.0\.0\.1|192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.|\.local/i.test(url);
}

function normalizeUrl(url: string): string {
  const parsed = new URL(url);
  if (parsed.protocol === "http:") {
    parsed.protocol = "https:";
  }
  parsed.username = "";
  parsed.password = "";
  return parsed.toString();
}

function isPermittedRedirect(originalUrl: string, redirectUrl: string): boolean {
  try {
    const original = new URL(originalUrl);
    const redirect = new URL(redirectUrl);
    if (original.protocol !== redirect.protocol) return false;
    if (original.port !== redirect.port) return false;
    if (redirect.username || redirect.password) return false;
    const stripWww = (hostname: string) => hostname.replace(/^www\./, "");
    return stripWww(original.hostname) === stripWww(redirect.hostname);
  } catch {
    return false;
  }
}

function cleanFetchedText(html: string): string {
  return html
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<noscript[^>]*>[\s\S]*?<\/noscript>/gi, "")
    .replace(/<\/(p|div|section|article|h1|h2|h3|h4|h5|h6|li|tr)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function applyExtractionPrompt(content: string, prompt?: string): string {
  if (!prompt) return content;
  const tokens = prompt
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 3);
  if (tokens.length === 0) return content;

  const lines = content
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const matches = lines.filter((line) => {
    const haystack = line.toLowerCase();
    return tokens.some((token) => haystack.includes(token));
  });

  if (matches.length === 0) {
    return content;
  }

  return matches.slice(0, 40).join("\n");
}

function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<Response> {
  return fetch(input, { ...init, signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) });
}

async function fetchWithRedirects(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  signal: AbortSignal,
  redirectsLeft = 5,
): Promise<Response> {
  const response = await fetchWithTimeout(url, { ...init, redirect: "manual" }, timeoutMs, signal);
  if (response.status < 300 || response.status >= 400) {
    return response;
  }

  const redirectUrl = response.headers.get("location");
  if (!redirectUrl || redirectsLeft <= 0) {
    return response;
  }

  const nextUrl = new URL(redirectUrl, url).toString();
  if (!isPermittedRedirect(url, nextUrl)) {
    return response;
  }

  return fetchWithRedirects(nextUrl, init, timeoutMs, signal, redirectsLeft - 1);
}

async function executeSearch(
  input: SearchInput,
  context: ToolExecutionContext,
  maxResultChars: number,
): Promise<string> {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) {
    return JSON.stringify({ error: "TAVILY_API_KEY not configured." });
  }

  const cacheKey = buildSearchCacheKey(input);
  const cached = readCache(searchCache, cacheKey);
  if (cached) {
    context.send({ type: "tool_cache_hit", tool: "web_search" });
    return cached;
  }

  const executedQuery = buildSearchQuery(input);
  const res = await withRetry(
    () =>
      fetchWithTimeout(
        "https://api.tavily.com/search",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            query: executedQuery,
            topic: "general",
            search_depth: "basic",
            max_results: clampCount(input.count, 5),
            include_answer: false,
            include_raw_content: false,
            include_domains: input.allowed_domains,
            exclude_domains: input.blocked_domains,
          }),
        },
        12_000,
        context.signal,
      ),
    {
      label: "web_search",
      signal: context.signal,
      onRetry: (attempt, error, delayMs) => {
        context.send({
          type: "retrying",
          scope: "tool",
          tool: "web_search",
          attempt,
          delayMs,
          error: error instanceof Error ? error.message : String(error),
        });
      },
    },
  );

  if (!res.ok) {
    return JSON.stringify({ error: `Search failed: ${res.status} ${res.statusText}` });
  }

  const data = await res.json();
  const seen = new Set<string>();
  const results = ((data.results || []) as Record<string, unknown>[])
    .map((r: Record<string, unknown>) => {
      const url = typeof r.url === "string" ? r.url : "";
      if (!url || seen.has(url)) return null;
      seen.add(url);
      let hostname: string | null = null;
      try {
        hostname = new URL(url).hostname.replace(/^www\./, "");
      } catch {
        hostname = null;
      }
      return {
        title: typeof r.title === "string" ? r.title : "",
        url,
        domain: hostname,
        snippet: typeof r.content === "string" ? r.content : "",
        age: null as string | null,
      } satisfies SearchResultItem;
    })
    .filter((result): result is SearchResultItem => Boolean(result))
    .sort((a: SearchResultItem, b: SearchResultItem) => scoreSearchResult(b, input) - scoreSearchResult(a, input))
    .map((result: SearchResultItem) => ({
      ...result,
      score: scoreSearchResult(result, input),
    }));

  const output = truncate(
    JSON.stringify({
      tool: "WebSearch",
      query: input.query,
      executed_query: executedQuery,
      allowed_domains: input.allowed_domains ?? [],
      blocked_domains: input.blocked_domains ?? [],
      result_count: results.length,
      results,
    }),
    maxResultChars,
  );
  return writeCache(searchCache, cacheKey, output, SEARCH_CACHE_TTL_MS);
}

async function executeFetch(
  input: FetchInput,
  context: ToolExecutionContext,
  maxResultChars: number,
): Promise<string> {
  const normalizedUrl = normalizeUrl(input.url);
  if (isBlockedUrl(normalizedUrl)) {
    return JSON.stringify({ error: "Cannot fetch internal URLs" });
  }

  const cacheKey = buildFetchCacheKey(input, normalizedUrl);
  const cached = readCache(fetchCache, cacheKey);
  if (cached) {
    context.send({ type: "tool_cache_hit", tool: "fetch_url" });
    return cached;
  }

  const res = await withRetry(
    () =>
      fetchWithRedirects(
        normalizedUrl,
        {
          headers: {
            "User-Agent": "WidgetAgent/1.0",
            Accept: "application/json, text/html, text/plain, */*",
          },
        },
        10_000,
        context.signal,
      ),
    {
      label: "fetch_url",
      signal: context.signal,
      onRetry: (attempt, error, delayMs) => {
        context.send({
          type: "retrying",
          scope: "tool",
          tool: "fetch_url",
          attempt,
          delayMs,
          error: error instanceof Error ? error.message : String(error),
        });
      },
    },
  );

  if (!res.ok) {
    if (res.status >= 300 && res.status < 400) {
      const redirectUrl = res.headers.get("location");
      if (redirectUrl) {
        const nextUrl = new URL(redirectUrl, normalizedUrl).toString();
        if (!isPermittedRedirect(normalizedUrl, nextUrl)) {
          return JSON.stringify({
            error: "Redirected to a different host. Re-fetch the redirected URL explicitly.",
            original_url: normalizedUrl,
            redirect_url: nextUrl,
            status: res.status,
          });
        }
      }
    }
    return JSON.stringify({ error: `Fetch failed: ${res.status} ${res.statusText}` });
  }

  const contentType = res.headers.get("content-type") || "";
  const finalUrl = res.url || normalizedUrl;
  let rawText: string;
  if (contentType.includes("application/json")) {
    rawText = JSON.stringify(await res.json(), null, 2);
  } else {
    rawText = cleanFetchedText(await res.text());
  }

  const extractedText = applyExtractionPrompt(rawText, input.prompt);
  const output = truncate(
    JSON.stringify({
      tool: "WebFetch",
      url: normalizedUrl,
      final_url: finalUrl,
      content_type: contentType || "unknown",
      extraction_prompt: input.prompt ?? null,
      content: extractedText,
    }),
    maxResultChars,
  );
  return writeCache(fetchCache, cacheKey, output, FETCH_CACHE_TTL_MS);
}

const TOOL_DEFINITIONS: Array<
  AgentToolDefinition<SearchInput | FetchInput | AskUserInput | CreateWidgetInput>
> = [
  {
    name: "web_search",
    description: "WebSearch: search the public web for current information before building a widget.",
    readonly: true,
    maxResultChars: 16_000,
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search query" },
        count: { type: "number", description: "Number of results (1-10, default 5)" },
        allowed_domains: {
          type: "array",
          items: { type: "string" },
          description: "Restrict results to these domains only",
        },
        blocked_domains: {
          type: "array",
          items: { type: "string" },
          description: "Exclude these domains from results",
        },
      },
      required: ["query"],
    },
    validate(input) {
      if (typeof input.query !== "string" || !input.query.trim()) {
        return fail("query must be a non-empty string");
      }
      const allowed_domains = normalizeDomains(input.allowed_domains);
      const blocked_domains = normalizeDomains(input.blocked_domains);
      if (allowed_domains && blocked_domains) {
        return fail("allowed_domains and blocked_domains cannot both be set");
      }
      return ok({
        query: input.query.trim(),
        count: clampCount(input.count, 5),
        allowed_domains,
        blocked_domains,
      });
    },
    execute(input, context) {
      return executeSearch(input as SearchInput, context, 16_000);
    },
  },
  {
    name: "fetch_url",
    description: "WebFetch: fetch and extract content from a public URL.",
    readonly: true,
    maxResultChars: 20_000,
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "The URL to fetch" },
        prompt: {
          type: "string",
          description: "Optional extraction prompt describing what to pull from the page",
        },
      },
      required: ["url"],
    },
    validate(input) {
      if (typeof input.url !== "string" || !input.url.trim()) {
        return fail("url must be a non-empty string");
      }
      try {
        const parsed = new URL(input.url);
        if (!["http:", "https:"].includes(parsed.protocol)) {
          return fail("url must use http or https");
        }
      } catch {
        return fail("url must be a valid URL");
      }
      if (input.prompt !== undefined && typeof input.prompt !== "string") {
        return fail("prompt must be a string when provided");
      }
      return ok({
        url: input.url.trim(),
        prompt: typeof input.prompt === "string" && input.prompt.trim()
          ? input.prompt.trim()
          : undefined,
      });
    },
    execute(input, context) {
      return executeFetch(input as FetchInput, context, 20_000);
    },
  },
  {
    name: "ask_user",
    description: "Ask the user a single clarification question when the request is ambiguous or missing critical information.",
    readonly: false,
    maxResultChars: 0,
    inputSchema: {
      type: "object",
      properties: {
        question: { type: "string", description: "The clarification question to ask the user" },
        context: { type: "string", description: "Optional short explanation of what decision depends on the answer" },
      },
      required: ["question"],
    },
    validate(input) {
      if (typeof input.question !== "string" || !input.question.trim()) {
        return fail("question must be a non-empty string");
      }
      if (input.context !== undefined && typeof input.context !== "string") {
        return fail("context must be a string when provided");
      }
      return ok({
        question: input.question.trim(),
        context: typeof input.context === "string" && input.context.trim()
          ? input.context.trim()
          : undefined,
      });
    },
    async execute() {
      return "User clarification requested.";
    },
  },
  {
    name: "create_widget",
    description: "Emit the final widget. Call this only after research is complete.",
    readonly: false,
    maxResultChars: 0,
    inputSchema: {
      type: "object",
      properties: {
        jsx: { type: "string", description: "Complete JSX component code." },
        title: { type: "string", description: "Short widget title" },
        description: { type: "string", description: "One-line widget description" },
        width: { type: "number", description: "Suggested grid width" },
        height: { type: "number", description: "Suggested grid height" },
      },
      required: ["jsx", "title", "description"],
    },
    validate(input) {
      if (typeof input.jsx !== "string" || !input.jsx.trim()) {
        return fail("jsx must be a non-empty string");
      }
      if (typeof input.title !== "string" || !input.title.trim()) {
        return fail("title must be a non-empty string");
      }
      if (typeof input.description !== "string" || !input.description.trim()) {
        return fail("description must be a non-empty string");
      }
      return ok({
        jsx: input.jsx,
        title: input.title.trim(),
        description: input.description.trim(),
        width: typeof input.width === "number" && Number.isFinite(input.width) ? input.width : 4,
        height: typeof input.height === "number" && Number.isFinite(input.height) ? input.height : 4,
      });
    },
    async execute() {
      return "Widget received.";
    },
  },
];

export function getToolSchemas(): Anthropic.Messages.Tool[] {
  return TOOL_DEFINITIONS.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema,
  }));
}

export function getToolByName(name: string) {
  return TOOL_DEFINITIONS.find((tool) => tool.name === name);
}
