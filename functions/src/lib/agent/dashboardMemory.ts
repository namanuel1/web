export interface MemorySource {
  id: string;
  label: string;
  kind: "api" | "site" | "file" | "internal";
  baseUrl?: string;
  notes?: string;
  reusable: boolean;
  tags: string[];
  lastUsedAt?: string;
}

export interface ReusableConfig {
  id: string;
  label: string;
  widgetType: string;
  sourceId?: string;
  summary: string;
  config: Record<string, unknown>;
  tags: string[];
  lastUsedAt?: string;
}

export interface ActivitySummary {
  id: string;
  prompt: string;
  action: "create" | "edit" | "fix" | "text_edit";
  targetWidgetId: string | null;
  resultSummary: string;
  sourceIds: string[];
  reusableConfigIds: string[];
  createdAt: string;
}

export interface DashboardMemory {
  version: 1;
  goal: string | null;
  entities: string[];
  sources: MemorySource[];
  reusableConfigs: ReusableConfig[];
  preferences: string[];
  constraints: string[];
  decisions: string[];
  glossary: Array<{ term: string; meaning: string }>;
  openQuestions: string[];
  recentActivity: ActivitySummary[];
}

function compact(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function tokenize(text: string): string[] {
  return compact(text)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3);
}

function scoreText(haystack: string, promptTokens: Set<string>): number {
  let score = 0;
  for (const token of promptTokens) {
    if (haystack.includes(token)) score += 12;
  }
  return score;
}

function normalizeMemory(input: unknown): DashboardMemory | null {
  if (!input || typeof input !== "object") return null;
  const candidate = input as Partial<DashboardMemory>;
  return {
    version: 1,
    goal: typeof candidate.goal === "string" ? candidate.goal : null,
    entities: Array.isArray(candidate.entities) ? candidate.entities.filter((item): item is string => typeof item === "string") : [],
    sources: Array.isArray(candidate.sources) ? candidate.sources.filter((item): item is MemorySource => !!item && typeof item === "object" && typeof item.id === "string" && typeof item.label === "string") : [],
    reusableConfigs: Array.isArray(candidate.reusableConfigs) ? candidate.reusableConfigs.filter((item): item is ReusableConfig => !!item && typeof item === "object" && typeof item.id === "string" && typeof item.label === "string") : [],
    preferences: Array.isArray(candidate.preferences) ? candidate.preferences.filter((item): item is string => typeof item === "string") : [],
    constraints: Array.isArray(candidate.constraints) ? candidate.constraints.filter((item): item is string => typeof item === "string") : [],
    decisions: Array.isArray(candidate.decisions) ? candidate.decisions.filter((item): item is string => typeof item === "string") : [],
    glossary: Array.isArray(candidate.glossary) ? candidate.glossary.filter((item): item is { term: string; meaning: string } => !!item && typeof item === "object" && typeof item.term === "string" && typeof item.meaning === "string") : [],
    openQuestions: Array.isArray(candidate.openQuestions) ? candidate.openQuestions.filter((item): item is string => typeof item === "string") : [],
    recentActivity: Array.isArray(candidate.recentActivity) ? candidate.recentActivity.filter((item): item is ActivitySummary => !!item && typeof item === "object" && typeof item.id === "string" && typeof item.prompt === "string" && typeof item.resultSummary === "string" && typeof item.createdAt === "string") : [],
  };
}

export function formatDashboardMemoryForPrompt(
  input: unknown,
  requestPrompt: string,
  widgetId: string | null,
): string {
  const memory = normalizeMemory(input);
  if (!memory) {
    return "No persisted dashboard memory yet.";
  }

  const promptTokens = new Set(tokenize(requestPrompt));

  const relevantSources = [...memory.sources]
    .map((source, index) => ({
      source,
      index,
      score: scoreText(
        `${source.label} ${source.baseUrl || ""} ${source.notes || ""} ${(source.tags || []).join(" ")}`.toLowerCase(),
        promptTokens,
      ),
    }))
    .sort((a, b) => (b.score - a.score) || (a.index - b.index))
    .slice(0, 4)
    .map((entry) => entry.source);

  const relevantConfigs = [...memory.reusableConfigs]
    .map((config, index) => {
      let score = scoreText(
        `${config.label} ${config.widgetType} ${config.summary} ${(config.tags || []).join(" ")}`.toLowerCase(),
        promptTokens,
      );
      if (widgetId && config.config && config.config.widgetId === widgetId) score += 40;
      return { config, index, score };
    })
    .sort((a, b) => (b.score - a.score) || (a.index - b.index))
    .slice(0, 4)
    .map((entry) => entry.config);

  const relevantActivity = [...memory.recentActivity]
    .map((activity, index) => {
      let score = scoreText(
        `${activity.prompt} ${activity.resultSummary}`.toLowerCase(),
        promptTokens,
      );
      if (widgetId && activity.targetWidgetId === widgetId) score += 50;
      return { activity, index, score };
    })
    .sort((a, b) => (b.score - a.score) || (a.index - b.index))
    .slice(0, 6)
    .map((entry) => entry.activity);

  const lines: string[] = [];
  lines.push("Dashboard memory:");

  if (memory.goal) {
    lines.push(`- Goal: ${memory.goal}`);
  }

  if (memory.entities.length > 0) {
    lines.push(`- Important entities/topics: ${memory.entities.slice(0, 12).join(", ")}`);
  }

  if (memory.preferences.length > 0) {
    lines.push("Preferences:");
    for (const item of memory.preferences.slice(0, 8)) {
      lines.push(`- ${item}`);
    }
  }

  if (memory.constraints.length > 0) {
    lines.push("Constraints:");
    for (const item of memory.constraints.slice(0, 8)) {
      lines.push(`- ${item}`);
    }
  }

  if (memory.decisions.length > 0) {
    lines.push("Prior decisions:");
    for (const item of memory.decisions.slice(0, 8)) {
      lines.push(`- ${item}`);
    }
  }

  if (relevantSources.length > 0) {
    lines.push("Reusable sources:");
    for (const source of relevantSources) {
      const extra = [source.baseUrl, source.notes].filter(Boolean).join(" | ");
      lines.push(`- [${source.id}] ${source.label} (${source.kind})${extra ? `: ${extra}` : ""}`);
    }
  }

  if (relevantConfigs.length > 0) {
    lines.push("Reusable configs/patterns:");
    for (const config of relevantConfigs) {
      lines.push(`- [${config.id}] ${config.label} for ${config.widgetType}: ${config.summary}`);
    }
  }

  if (relevantActivity.length > 0) {
    lines.push("Recent related work:");
    for (const activity of relevantActivity) {
      lines.push(`- ${activity.createdAt}: ${activity.action} ${activity.targetWidgetId || "new widget"} from "${compact(activity.prompt)}" -> ${activity.resultSummary}`);
    }
  }

  if (lines.length === 1) {
    return "No persisted dashboard memory yet.";
  }

  lines.push("Prefer reusing these remembered sources, patterns, and decisions before searching externally.");
  return lines.join("\n");
}
