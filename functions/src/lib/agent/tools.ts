import type Anthropic from "@anthropic-ai/sdk";
import type { AgentToolDefinition, ToolExecutionContext, WidgetDraft } from "./types.js";
import { withRetry } from "./retry.js";
import type { OpenAIChatTool } from "../openai.js";
import { formatPreferenceForDocsTool, getUserPreferenceById } from "../preferences.js";

type SearchInput = {
  query: string;
  count?: number;
  allowed_domains?: string[];
  blocked_domains?: string[];
};
type FetchInput = { url: string; prompt?: string };
type ConfiguredApiDocsInput = { preferenceId: string };
type ConfiguredApiFetchInput = {
  preferenceId: string;
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  prompt?: string;
};
type AskUserInput = { question: string; context?: string };
type CreateWidgetInput = WidgetDraft;
type SearchResultItem = {
  title: string;
  url: string;
  domain: string | null;
  snippet: string;
  age: string | null;
};

const RECENCY_HINT_PATTERNS = [
  /\b(latest|recent|new|today|current|now|202[0-9])\b/i,
  /\b(news|docs|documentation|api|pricing|release|version|score|weather|stock)\b/i,
];

const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const FETCH_CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_CACHE_ENTRIES = 256;
const SECRET_PLACEHOLDER_PATTERN = /{{\s*([a-zA-Z0-9_-]+)\s*}}/g;
const ALLOWED_HTTP_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

type CacheEntry = {
  value: string;
  expiresAt: number;
};

type SearchExecution = {
  executedQuery: string;
  results: SearchResultItem[];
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
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const now = Date.now();
    for (const [existingKey, entry] of cache) {
      if (now >= entry.expiresAt) {
        cache.delete(existingKey);
      }
    }

    const overflow = cache.size - MAX_CACHE_ENTRIES + 1;
    if (overflow > 0) {
      let evicted = 0;
      for (const existingKey of cache.keys()) {
        cache.delete(existingKey);
        evicted += 1;
        if (evicted >= overflow) {
          break;
        }
      }
    }
  }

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

function dedupeStrings(values: string[]): string[] {
  return Array.from(new Set(values.filter((value) => value.trim().length > 0)));
}

function looksLikeDocumentationQuery(query: string): boolean {
  return /\b(api|sdk|docs?|documentation|reference|guide)\b/i.test(query);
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

function buildFetchCacheKey(input: FetchInput, normalizedUrl: string): string {
  return JSON.stringify({
    url: normalizedUrl,
    prompt: input.prompt ?? "",
  });
}

function buildConfiguredApiFetchCacheKey(
  input: ConfiguredApiFetchInput,
  normalizedUrl: string,
): string {
  return JSON.stringify({
    preferenceId: input.preferenceId,
    method: input.method ?? "GET",
    url: normalizedUrl,
    headers: input.headers ?? {},
    body: input.body ?? "",
    prompt: input.prompt ?? "",
  });
}

function normalizeStringRecord(value: unknown): Record<string, string> | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }

  const record: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry !== "string") {
      return undefined;
    }
    record[key] = entry;
  }

  return record;
}

function buildPreferenceSecretMap(apiKeys: Array<{ name: string; value: string }>): Record<string, string> {
  const secretMap: Record<string, string> = {};
  for (const key of apiKeys) {
    if (!key.name.trim() || !key.value) {
      continue;
    }
    secretMap[key.name.trim()] = key.value;
  }
  return secretMap;
}

function replaceSecretPlaceholders(template: string, secretMap: Record<string, string>): string {
  return template.replace(SECRET_PLACEHOLDER_PATTERN, (_match, keyName: string) => {
    const value = secretMap[keyName];
    if (!value) {
      throw new Error(`Missing configured API key "${keyName}" for this preference.`);
    }
    return value;
  });
}

function redactSecrets(text: string, secrets: string[]): string {
  let redacted = text;
  for (const secret of secrets) {
    if (!secret) continue;
    redacted = redacted.split(secret).join("[REDACTED]");
  }
  return redacted;
}

function buildSearchVariants(input: SearchInput): string[] {
  const variants = [buildSearchQuery(input)];

  if (!input.allowed_domains?.length) {
    if (looksLikeDocumentationQuery(input.query)) {
      variants.push(buildSearchQuery({
        ...input,
        query: `${input.query} official documentation`,
      }));
      variants.push(buildSearchQuery({
        ...input,
        query: `${input.query} API reference`,
      }));
    } else if (RECENCY_HINT_PATTERNS.some((pattern) => pattern.test(input.query))) {
      variants.push(buildSearchQuery({
        ...input,
        query: `${input.query} official source`,
      }));
    } else {
      variants.push(buildSearchQuery({
        ...input,
        query: `${input.query} official site`,
      }));
    }
  }

  return dedupeStrings(variants).slice(0, 2);
}

function buildSearchQuery(input: SearchInput): string {
  const query = maybeAddRecencyHint(input.query);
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
    ? `${query} ${filters.join(" ")}`
    : query;
}

function maybeAddRecencyHint(query: string): string {
  const currentYear = new Date().getFullYear().toString();
  if (query.includes(currentYear)) return query;
  if (!RECENCY_HINT_PATTERNS.some((pattern) => pattern.test(query))) return query;
  return `${query} ${currentYear}`;
}

function formatPublishedAge(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) {
    return null;
  }

  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) {
    return null;
  }

  const deltaHours = Math.max(0, Date.now() - timestamp) / (60 * 60 * 1000);
  if (deltaHours < 1) return "today";
  if (deltaHours < 24) return `${Math.floor(deltaHours)} hours ago`;

  const deltaDays = Math.floor(deltaHours / 24);
  if (deltaDays < 7) return `${deltaDays} days ago`;

  const deltaWeeks = Math.floor(deltaDays / 7);
  if (deltaWeeks < 5) return `${deltaWeeks} weeks ago`;

  const deltaMonths = Math.floor(deltaDays / 30);
  if (deltaMonths < 12) return `${deltaMonths} months ago`;

  return `${Math.floor(deltaDays / 365)} years ago`;
}

function rankSearchResults(
  results: SearchResultItem[],
  input: SearchInput,
): Array<SearchResultItem & { score: number }> {
  return results
    .map((result) => ({
      ...result,
      score: scoreSearchResult(result, input),
    }))
    .sort((a, b) => b.score - a.score);
}

function shouldTrySearchFallback(results: Array<SearchResultItem & { score: number }>): boolean {
  if (results.length === 0) return true;
  if (results[0].score < 24) return true;
  return results.filter((result) => result.score >= 28).length === 0;
}

function formatSearchResults(
  input: SearchInput,
  executedQueries: string[],
  results: Array<SearchResultItem & { score: number }>,
): string {
  const lines: string[] = [];
  lines.push(`Web search results for query: "${input.query}"`);
  if (executedQueries.length === 1 && executedQueries[0] !== input.query) {
    lines.push(`Executed query: "${executedQueries[0]}"`);
  }
  if (executedQueries.length > 1) {
    lines.push(`Queries tried: ${executedQueries.map((query) => `"${query}"`).join(" | ")}`);
  }
  if (input.allowed_domains?.length) {
    lines.push(`Allowed domains: ${input.allowed_domains.join(", ")}`);
  }
  if (input.blocked_domains?.length) {
    lines.push(`Blocked domains: ${input.blocked_domains.join(", ")}`);
  }
  lines.push("");

  if (results.length === 0) {
    lines.push("No results found.");
    return lines.join("\n");
  }

  lines.push("Top results:");
  results.forEach((result, index) => {
    lines.push(`${index + 1}. ${result.title || "Untitled result"}`);
    lines.push(`   URL: ${result.url}`);
    if (result.domain) lines.push(`   Domain: ${result.domain}`);
    if (result.snippet) lines.push(`   Snippet: ${truncate(result.snippet, 280)}`);
  });
  lines.push("");
  lines.push("Sources:");
  results.forEach((result) => {
    lines.push(`- [${result.title || result.url}](${result.url})`);
  });
  lines.push("");
  lines.push("Use fetch_url on promising results to verify the page or endpoint before building the widget.");
  return lines.join("\n");
}

async function executeSearchRequest(
  apiKey: string,
  input: SearchInput,
  executedQuery: string,
  searchDepth: "basic" | "advanced",
  context: ToolExecutionContext,
): Promise<SearchExecution> {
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
            search_depth: searchDepth,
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
      label: `web_search_${searchDepth}`,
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
    throw new Error(`Search failed: ${res.status} ${res.statusText}`);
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
        age: formatPublishedAge(r.published_date ?? r.publishedDate),
      } satisfies SearchResultItem;
    })
    .filter((result): result is SearchResultItem => Boolean(result));

  return {
    executedQuery,
    results,
  };
}

function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<Response> {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  return fetch(input, { ...init, signal: AbortSignal.any([signal, timeoutSignal]) });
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

  const searchVariants = buildSearchVariants(input);
  const triedQueries: string[] = [];
  const mergedResults = new Map<string, SearchResultItem>();
  let rankedResults: Array<SearchResultItem & { score: number }> = [];

  try {
    for (let index = 0; index < searchVariants.length; index++) {
      const executedQuery = searchVariants[index]!;
      const searchExecution = await executeSearchRequest(
        apiKey,
        input,
        executedQuery,
        index === 0 ? "basic" : "advanced",
        context,
      );

      triedQueries.push(searchExecution.executedQuery);
      for (const result of searchExecution.results) {
        const existing = mergedResults.get(result.url);
        if (!existing || scoreSearchResult(result, input) > scoreSearchResult(existing, input)) {
          mergedResults.set(result.url, result);
        }
      }

      rankedResults = rankSearchResults([...mergedResults.values()], input);
      if (!shouldTrySearchFallback(rankedResults)) {
        break;
      }
    }
  } catch (error) {
    return JSON.stringify({
      error: error instanceof Error ? error.message : String(error),
      queries_tried: triedQueries,
    });
  }

  const output = truncate(
    formatSearchResults(input, triedQueries, rankedResults),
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

async function executeConfiguredApiFetch(
  input: ConfiguredApiFetchInput,
  context: ToolExecutionContext,
  maxResultChars: number,
): Promise<string> {
  const preference = await getUserPreferenceById(context.uid, input.preferenceId);
  if (!preference) {
    return JSON.stringify({ error: `Unknown preferenceId: ${input.preferenceId}` });
  }

  const secretMap = buildPreferenceSecretMap(preference.apiKeys);
  const secretValues = Object.values(secretMap);
  const availablePlaceholders = Object.keys(secretMap).map((keyName) => `{{${keyName}}}`);

  let resolvedUrl: string;
  let resolvedHeaders: Record<string, string> | undefined;
  let resolvedBody: string | undefined;
  try {
    resolvedUrl = replaceSecretPlaceholders(input.url, secretMap);
    resolvedHeaders = input.headers
      ? Object.fromEntries(
          Object.entries(input.headers).map(([key, value]) => [key, replaceSecretPlaceholders(value, secretMap)]),
        )
      : undefined;
    resolvedBody = typeof input.body === "string"
      ? replaceSecretPlaceholders(input.body, secretMap)
      : undefined;
  } catch (error) {
    return JSON.stringify({
      error: error instanceof Error ? error.message : String(error),
      preference_id: preference.id,
      preference_title: preference.title,
      available_key_placeholders: availablePlaceholders,
    });
  }

  let normalizedUrl: string;
  try {
    normalizedUrl = normalizeUrl(resolvedUrl);
  } catch {
    return JSON.stringify({ error: "Resolved URL was invalid after applying placeholders." });
  }

  if (isBlockedUrl(normalizedUrl)) {
    return JSON.stringify({ error: "Cannot fetch internal URLs" });
  }

  const method = input.method ?? "GET";
  const safeUrlForModel = redactSecrets(normalizedUrl, secretValues);
  const cacheKey = buildConfiguredApiFetchCacheKey(input, safeUrlForModel);
  const cached = readCache(fetchCache, cacheKey);
  if (cached) {
    context.send({ type: "tool_cache_hit", tool: "configured_api_fetch" });
    return cached;
  }

  context.send({
    type: "configured_api_used",
    preferenceId: preference.id,
    title: preference.title,
    method,
  });

  const res = await withRetry(
    () =>
      fetchWithRedirects(
        normalizedUrl,
        {
          method,
          headers: {
            "User-Agent": "WidgetAgent/1.0",
            Accept: "application/json, text/html, text/plain, */*",
            ...(resolvedHeaders ?? {}),
          },
          body: method === "GET" || method === "DELETE" ? undefined : resolvedBody,
        },
        10_000,
        context.signal,
      ),
    {
      label: "configured_api_fetch",
      signal: context.signal,
      onRetry: (attempt, error, delayMs) => {
        context.send({
          type: "retrying",
          scope: "tool",
          tool: "configured_api_fetch",
          attempt,
          delayMs,
          error: error instanceof Error ? error.message : String(error),
        });
      },
    },
  );

  if (!res.ok) {
    return JSON.stringify({
      error: `Fetch failed: ${res.status} ${res.statusText}`,
      preference_id: preference.id,
      preference_title: preference.title,
      status: res.status,
      status_text: res.statusText,
    });
  }

  const contentType = res.headers.get("content-type") || "";
  const finalUrl = redactSecrets(res.url || normalizedUrl, secretValues);
  let rawText: string;
  if (contentType.includes("application/json")) {
    rawText = JSON.stringify(await res.json(), null, 2);
  } else {
    rawText = cleanFetchedText(await res.text());
  }

  const extractedText = applyExtractionPrompt(redactSecrets(rawText, secretValues), input.prompt);
  const output = truncate(
    JSON.stringify({
      tool: "ConfiguredApiFetch",
      preference_id: preference.id,
      preference_title: preference.title,
      available_key_placeholders: availablePlaceholders,
      request_template: {
        preference_id: preference.id,
        method,
        url: input.url,
        headers: input.headers ?? null,
        body: input.body ?? null,
      },
      request_method: method,
      url: safeUrlForModel,
      final_url: finalUrl,
      content_type: contentType || "unknown",
      extraction_prompt: input.prompt ?? null,
      content: extractedText,
    }),
    maxResultChars,
  );
  return writeCache(fetchCache, cacheKey, output, FETCH_CACHE_TTL_MS);
}

async function executeConfiguredApiDocs(
  input: ConfiguredApiDocsInput,
  context: ToolExecutionContext,
  maxResultChars: number,
): Promise<string> {
  const preference = await getUserPreferenceById(context.uid, input.preferenceId);
  if (!preference) {
    return JSON.stringify({ error: `Unknown preferenceId: ${input.preferenceId}` });
  }

  return truncate(formatPreferenceForDocsTool(preference), maxResultChars);
}

export const agentTools: Array<
  AgentToolDefinition<SearchInput | FetchInput | ConfiguredApiDocsInput | ConfiguredApiFetchInput | AskUserInput | CreateWidgetInput>
> = [
  {
    name: "web_search",
    description: "WebSearch: discover candidate sources on the public web. Use this first for current facts, docs, APIs, and source discovery; if one search is weak, refine the query and search again.",
    readonly: true,
    timeoutMs: 12_000,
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
    description: "WebFetch: fetch and extract content from a public URL. Use this after search to verify the exact page or endpoint instead of only saying that you will check it.",
    readonly: true,
    timeoutMs: 10_000,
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
    name: "configured_api_docs",
    description: "Read the saved documentation for a configured API preference by preferenceId. Use this before configured_api_fetch when you need the exact auth placement, params, endpoint shape, or request examples from the user's saved docs.",
    readonly: true,
    timeoutMs: 0,
    maxResultChars: 20_000,
    inputSchema: {
      type: "object",
      properties: {
        preferenceId: { type: "string", description: "Saved preference entry id to inspect" },
      },
      required: ["preferenceId"],
    },
    validate(input) {
      if (typeof input.preferenceId !== "string" || !input.preferenceId.trim()) {
        return fail("preferenceId must be a non-empty string");
      }

      return ok({
        preferenceId: input.preferenceId.trim(),
      });
    },
    execute(input, context) {
      return executeConfiguredApiDocs(input as ConfiguredApiDocsInput, context, 20_000);
    },
  },
  {
    name: "configured_api_fetch",
    description: "Use a saved API preference by preferenceId. This fetches a URL with stored API keys attached server-side by replacing placeholders like {{default}} in the URL, headers, or body. It returns the API response plus a reusable request_template for the final widget. Prefer this before web_search when a configured API is relevant.",
    readonly: true,
    timeoutMs: 10_000,
    maxResultChars: 20_000,
    inputSchema: {
      type: "object",
      properties: {
        preferenceId: { type: "string", description: "Saved preference entry id to use" },
        url: { type: "string", description: "Full API URL. May include placeholders like {{default}}." },
        method: {
          type: "string",
          description: "HTTP method. One of GET, POST, PUT, PATCH, DELETE. Defaults to GET.",
        },
        headers: {
          type: "object",
          description: "Optional string headers. Values may include placeholders like {{default}}.",
          additionalProperties: true,
        },
        body: {
          type: "string",
          description: "Optional raw request body. May include placeholders like {{default}}.",
        },
        prompt: {
          type: "string",
          description: "Optional extraction prompt describing what to pull from the response.",
        },
      },
      required: ["preferenceId", "url"],
    },
    validate(input) {
      if (typeof input.preferenceId !== "string" || !input.preferenceId.trim()) {
        return fail("preferenceId must be a non-empty string");
      }
      if (typeof input.url !== "string" || !input.url.trim()) {
        return fail("url must be a non-empty string");
      }
      if (!/^https?:\/\//i.test(input.url.trim())) {
        return fail("url must start with http:// or https://");
      }

      let headers: Record<string, string> | undefined;
      if (input.headers !== undefined) {
        headers = normalizeStringRecord(input.headers);
        if (!headers) {
          return fail("headers must be an object with string values");
        }
      }

      if (input.method !== undefined && typeof input.method !== "string") {
        return fail("method must be a string when provided");
      }
      const method = typeof input.method === "string" ? input.method.trim().toUpperCase() : "GET";
      if (!ALLOWED_HTTP_METHODS.has(method)) {
        return fail("method must be one of GET, POST, PUT, PATCH, DELETE");
      }

      if (input.body !== undefined && typeof input.body !== "string") {
        return fail("body must be a string when provided");
      }
      if (input.prompt !== undefined && typeof input.prompt !== "string") {
        return fail("prompt must be a string when provided");
      }

      return ok({
        preferenceId: input.preferenceId.trim(),
        url: input.url.trim(),
        method,
        headers,
        body: typeof input.body === "string" ? input.body : undefined,
        prompt: typeof input.prompt === "string" && input.prompt.trim()
          ? input.prompt.trim()
          : undefined,
      });
    },
    execute(input, context) {
      return executeConfiguredApiFetch(input as ConfiguredApiFetchInput, context, 20_000);
    },
  },
  {
    name: "ask_user",
    description: "Ask the user a single clarification question when the request is ambiguous or missing critical information.",
    readonly: false,
    timeoutMs: 0,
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
    timeoutMs: 0,
    maxResultChars: 0,
    inputSchema: {
      type: "object",
      properties: {
        jsx: {
          type: "string",
          description: "Complete JSX component code. Must define Widget and export it as default.",
        },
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

function isVisibleAgentTool(name: string): boolean {
  return !name.startsWith("configured_api_");
}

export function getAnthropicTools(): Anthropic.Messages.Tool[] {
  return agentTools
    .filter((tool) => isVisibleAgentTool(tool.name))
    .map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema as Anthropic.Messages.Tool["input_schema"],
  }));
}

export function getOpenAITools(): OpenAIChatTool[] {
  return agentTools
    .filter((tool) => isVisibleAgentTool(tool.name))
    .map((tool) => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema,
    },
  }));
}

export function getToolByName(name: string) {
  return agentTools.find((tool) => tool.name === name);
}
