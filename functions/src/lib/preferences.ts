import { getFirestore } from "firebase-admin/firestore";

const MAX_PREFERENCES = 32;
const MAX_API_KEYS = 8;
const MAX_PROMPT_ENTRIES = 12;
const MAX_PROMPT_TOTAL_CHARS = 20_000;
const MAX_PROMPT_SUMMARY_CHARS = 1_600;
const MAX_PROMPT_HEADINGS = 6;
const MAX_PROMPT_DOMAINS = 4;
const MAX_PROMPT_KEY_PLACEHOLDERS = 6;
const MAX_PROMPT_AUTH_CHARS = 500;
const MAX_PROMPT_EXAMPLE_CHARS = 700;

export type PreferenceApiKey = {
  name: string;
  value: string;
};

export type PreferenceEntry = {
  id: string;
  title: string;
  markdown: string;
  apiKeys: PreferenceApiKey[];
};

function createPreferenceId(): string {
  return `pref_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function inferTitleFromMarkdown(markdown: string): string | null {
  const heading = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim();
  return heading || null;
}

function truncate(value: string, maxChars: number): string {
  if (value.length <= maxChars) {
    return value;
  }

  return `${value.slice(0, maxChars - 1).trimEnd()}…`;
}

function compact(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function dedupe(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}

function isSecretHeading(title: string): boolean {
  return /\b(secret|secrets|password|credentials?)\b/i.test(title);
}

function stripSecretSections(markdown: string): string {
  const lines = markdown.split("\n");
  const kept: string[] = [];
  let skipping = false;
  let skipLevel = 7;

  for (const line of lines) {
    const trimmed = line.trim();
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);

    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const title = headingMatch[2]!.trim();

      if (skipping && level <= skipLevel) {
        skipping = false;
        skipLevel = 7;
      }

      if (!skipping && isSecretHeading(title)) {
        skipping = true;
        skipLevel = level;
        continue;
      }
    }

    if (!skipping) {
      kept.push(line);
    }
  }

  return kept.join("\n").trim();
}

function extractSection(markdown: string, sectionNamePattern: RegExp): string | null {
  const lines = markdown.split("\n");
  let startIndex = -1;
  let startLevel = 7;

  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index]?.trim().match(/^(#{1,6})\s+(.+)$/);
    if (!match) continue;
    if (!sectionNamePattern.test(match[2] ?? "")) continue;
    startIndex = index + 1;
    startLevel = match[1]!.length;
    break;
  }

  if (startIndex === -1) {
    return null;
  }

  const sectionLines: string[] = [];
  for (let index = startIndex; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const match = line.trim().match(/^(#{1,6})\s+(.+)$/);
    if (match && match[1]!.length <= startLevel) {
      break;
    }
    sectionLines.push(line);
  }

  const result = sectionLines.join("\n").trim();
  return result || null;
}

function replaceExampleApiKeyTokens(value: string, placeholder: string | null): string {
  if (!placeholder) {
    return value;
  }

  return value.replace(/YOUR_API_KEY|<YOUR_API_KEY>|API_KEY/g, placeholder);
}

function formatApiKeys(apiKeys: PreferenceApiKey[]): string {
  if (apiKeys.length === 0) {
    return "none";
  }

  return apiKeys
    .map((apiKey) => `${apiKey.name}: ${apiKey.value}`)
    .join("\n");
}

function extractHeadings(markdown: string): string[] {
  return dedupe(
    [...markdown.matchAll(/^#{1,6}\s+(.+)$/gm)]
      .map((match) => compact(match[1] ?? ""))
      .filter((heading) => heading.length > 0)
      .slice(0, MAX_PROMPT_HEADINGS),
  );
}

function extractDomains(markdown: string): string[] {
  const matches = markdown.match(/https?:\/\/[^\s)]+/g) ?? [];
  const domains = matches
    .map((url) => {
      try {
        return new URL(url).hostname.replace(/^www\./, "");
      } catch {
        return "";
      }
    })
    .filter(Boolean);

  return dedupe(domains).slice(0, MAX_PROMPT_DOMAINS);
}

function buildPreferenceSummary(markdown: string, title: string): string {
  const cleaned = stripSecretSections(markdown);
  const lines = cleaned
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => line !== `# ${title}`)
    .filter((line) => !/^#{1,6}\s+/i.test(line))
    .slice(0, 12);

  if (lines.length === 0) {
    return `# ${title}`;
  }

  return truncate(lines.join("\n"), MAX_PROMPT_SUMMARY_CHARS);
}

function buildAuthenticationSummary(
  markdown: string,
  keyPlaceholder: string | null,
): string {
  const authSection = extractSection(markdown, /^authentication$/i);
  const source = authSection ?? markdown;
  const authLines = source
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => /\bauth|api key|apikey|authorization|bearer|header|query parameter|token\b/i.test(line))
    .slice(0, 6);

  if (authLines.length === 0) {
    return "No explicit authentication instructions found in the preference.";
  }

  return truncate(
    replaceExampleApiKeyTokens(authLines.join("\n"), keyPlaceholder),
    MAX_PROMPT_AUTH_CHARS,
  );
}

function buildRequestExample(
  markdown: string,
  keyPlaceholder: string | null,
): string {
  const httpSection = extractSection(markdown, /^minimal http example$/i);
  const requestExampleSection = extractSection(markdown, /^request example$/i);
  const exampleRequestSection = extractSection(markdown, /^example request$/i);
  const requestPatternSection = extractSection(markdown, /^request pattern$/i);
  const endpointSection = extractSection(markdown, /^endpoint$/i);
  const source = httpSection
    ?? requestExampleSection
    ?? exampleRequestSection
    ?? requestPatternSection
    ?? endpointSection;

  if (!source) {
    return "No explicit request example found.";
  }

  const codeBlockMatch = source.match(/```[a-zA-Z0-9_-]*\n([\s\S]*?)```/);
  const example = codeBlockMatch?.[1]?.trim() ?? source;
  return truncate(
    replaceExampleApiKeyTokens(example, keyPlaceholder),
    MAX_PROMPT_EXAMPLE_CHARS,
  );
}

function normalizePreferenceKeys(input: unknown): PreferenceApiKey[] {
  if (!Array.isArray(input)) {
    return [];
  }

  return input
    .map((item) => {
      if (!item || typeof item !== "object") {
        return null;
      }

      const candidate = item as Record<string, unknown>;
      const name = typeof candidate.name === "string" ? candidate.name.trim() : "";
      const value = typeof candidate.value === "string" ? candidate.value : "";

      if (!name && !value) {
        return null;
      }

      return {
        name: name || "default",
        value,
      };
    })
    .filter((item): item is PreferenceApiKey => item !== null)
    .slice(0, MAX_API_KEYS);
}

export function normalizePreferences(input: unknown): PreferenceEntry[] {
  if (!Array.isArray(input)) {
    return [];
  }

  return input
    .map((item, index) => {
      if (!item || typeof item !== "object") {
        return null;
      }

      const candidate = item as Record<string, unknown>;
      const markdown = typeof candidate.markdown === "string" ? candidate.markdown : "";
      const title = typeof candidate.title === "string" && candidate.title.trim()
        ? candidate.title.trim()
        : inferTitleFromMarkdown(markdown) || `API ${index + 1}`;
      const apiKeys = normalizePreferenceKeys(candidate.apiKeys);

      return {
        id: typeof candidate.id === "string" && candidate.id.trim() ? candidate.id.trim() : createPreferenceId(),
        title,
        markdown,
        apiKeys,
      };
    })
    .filter((item): item is PreferenceEntry => item !== null)
    .slice(0, MAX_PREFERENCES);
}

export async function getUserPreferences(uid: string): Promise<PreferenceEntry[]> {
  const doc = await getFirestore().collection("users").doc(uid).get();
  if (!doc.exists) {
    return [];
  }

  const data = doc.data() ?? {};
  return normalizePreferences(data.preferences);
}

export async function getUserPreferenceById(
  uid: string,
  preferenceId: string,
): Promise<PreferenceEntry | null> {
  const preferences = await getUserPreferences(uid);
  return preferences.find((preference) => preference.id === preferenceId) ?? null;
}

export function formatPreferenceForDocsTool(preference: PreferenceEntry): string {
  const cleanedMarkdown = stripSecretSections(preference.markdown).trim() || `# ${preference.title}`;
  const headings = extractHeadings(cleanedMarkdown);
  const domains = extractDomains(cleanedMarkdown);
  const keyPlaceholders = preference.apiKeys.length > 0
    ? preference.apiKeys.map((key) => `{{${key.name}}}`).slice(0, MAX_PROMPT_KEY_PLACEHOLDERS)
    : [];
  const primaryKeyValue = preference.apiKeys[0]?.value ?? null;
  const authSummary = buildAuthenticationSummary(cleanedMarkdown, primaryKeyValue);
  const requestExample = buildRequestExample(cleanedMarkdown, primaryKeyValue);

  return [
    `Configured API documentation for "${preference.title}"`,
    `Preference ID: ${preference.id}`,
    "",
    "Authoritative API contract:",
    `- Available API keys:\n${formatApiKeys(preference.apiKeys)}`,
    `- Referenced hosts: ${domains.length > 0 ? domains.join(", ") : "none"}`,
    `- Headings: ${headings.length > 0 ? headings.join(" | ") : "none"}`,
    "",
    "Use the following as the authoritative source for authentication placement, required params, request shape, and example requests.",
    "Use the listed API key values directly when implementing requests.",
    "",
    "Authentication summary:",
    authSummary,
    "",
    "Canonical request example:",
    requestExample,
    "",
    "Full saved documentation:",
    cleanedMarkdown,
  ].join("\n");
}

export function formatPreferencesForPrompt(preferences: PreferenceEntry[]): string {
  if (preferences.length === 0) {
    return "None configured.";
  }

  const blocks: string[] = [];
  let totalChars = 0;
  let omittedCount = 0;

  for (const preference of preferences) {
    if (blocks.length >= MAX_PROMPT_ENTRIES || totalChars >= MAX_PROMPT_TOTAL_CHARS) {
      omittedCount += 1;
      continue;
    }

    const headings = extractHeadings(stripSecretSections(preference.markdown));
    const domains = extractDomains(preference.markdown);
    const summary = buildPreferenceSummary(preference.markdown, preference.title);
    const authSummary = buildAuthenticationSummary(preference.markdown, preference.apiKeys[0]?.value ?? null);
    const requestExample = buildRequestExample(preference.markdown, preference.apiKeys[0]?.value ?? null);

    const block = [
      `## Configured API: ${preference.title}`,
      "Status: user-configured source available to use now",
      `Preference ID: ${preference.id}`,
      `Likely title/source name: ${preference.title}`,
      `Relevant headings: ${headings.length > 0 ? headings.join(" | ") : "none"}`,
      `Referenced hosts: ${domains.length > 0 ? domains.join(", ") : "none"}`,
      "Available API keys:",
      formatApiKeys(preference.apiKeys),
      "This preference is an API contract. Build from it directly when relevant.",
      "Authentication instructions:",
      authSummary,
      "Canonical request example:",
      requestExample,
      "Preference summary:",
      summary,
      "Source handling rule:",
      "Use the actual API key values listed above directly in the request. Copy authentication placement exactly from this preference. Do not invent placeholders or move auth between headers and query params unless this preference explicitly says to.",
    ].join("\n");

    if (totalChars + block.length > MAX_PROMPT_TOTAL_CHARS) {
      omittedCount += 1;
      continue;
    }

    blocks.push(block);
    totalChars += block.length;
  }

  if (omittedCount > 0) {
    blocks.push(`Additional configured APIs omitted from the prompt due to length limits: ${omittedCount}.`);
  }

  return blocks.join("\n\n");
}
