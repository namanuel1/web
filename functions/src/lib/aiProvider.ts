export type AiProvider = "anthropic" | "openai";
export type AiTask = "agent" | "intent_resolver" | "text_edit";

const DEFAULT_PROVIDER: AiProvider = "openai";

const DEFAULT_MODELS: Record<AiProvider, Record<AiTask, string>> = {
  anthropic: {
    agent: "claude-opus-4-6",
    intent_resolver: "claude-4-5-haiku-latest",
    text_edit: "claude-sonnet-4-20250514",
  },
  openai: {
    agent: "gpt-5.4",
    intent_resolver: "gpt-5.4-nano",
    text_edit: "gpt-5.4-mini",
  },
};

function normalizeProvider(value: string): AiProvider | null {
  const normalized = value.trim().toLowerCase();
  if (normalized === "anthropic" || normalized === "claude") return "anthropic";
  if (
    normalized === "openai" ||
    normalized === "chatgpt" ||
    normalized === "chat-gpt" ||
    normalized === "gpt"
  ) {
    return "openai";
  }
  return null;
}

function readEnv(...keys: Array<string | undefined>): string | undefined {
  for (const key of keys) {
    if (!key) continue;
    const value = process.env[key]?.trim();
    if (value) return value;
  }
  return undefined;
}

export function getAiProvider(): AiProvider {
  const configured = readEnv("AI_PROVIDER", "MODEL_PROVIDER", "LLM_PROVIDER");
  if (!configured) return DEFAULT_PROVIDER;

  const provider = normalizeProvider(configured);
  if (!provider) {
    throw new Error(
      `Unsupported AI_PROVIDER "${configured}". Use "anthropic" or "openai".`,
    );
  }

  return provider;
}

export function getAiModel(provider: AiProvider, task: AiTask): string {
  if (provider === "anthropic") {
    if (task === "agent") {
      return readEnv("AI_AGENT_MODEL", "ANTHROPIC_AGENT_MODEL") ?? DEFAULT_MODELS.anthropic.agent;
    }
    if (task === "intent_resolver") {
      return readEnv(
        "AI_INTENT_RESOLVER_MODEL",
        "ANTHROPIC_INTENT_RESOLVER_MODEL",
        "INTENT_RESOLVER_MODEL",
      ) ?? DEFAULT_MODELS.anthropic.intent_resolver;
    }
    return readEnv("AI_TEXT_EDIT_MODEL", "ANTHROPIC_TEXT_EDIT_MODEL", "TEXT_EDIT_MODEL")
      ?? DEFAULT_MODELS.anthropic.text_edit;
  }

  if (task === "agent") {
    return readEnv("AI_AGENT_MODEL", "OPENAI_AGENT_MODEL") ?? DEFAULT_MODELS.openai.agent;
  }
  if (task === "intent_resolver") {
    return readEnv("AI_INTENT_RESOLVER_MODEL", "OPENAI_INTENT_RESOLVER_MODEL")
      ?? DEFAULT_MODELS.openai.intent_resolver;
  }
  return readEnv("AI_TEXT_EDIT_MODEL", "OPENAI_TEXT_EDIT_MODEL")
    ?? DEFAULT_MODELS.openai.text_edit;
}
