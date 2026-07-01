export type AIProviderName = "mock" | "openai";

export interface OpenAIModelConfig {
  provider: AIProviderName;
  apiKey?: string;
  baseUrl: string;
  speechModel: string;
  discussionModel: string;
  voteModel: string;
  playerModels: Record<string, string>;
  timeoutMs: number;
}

const defaultModel = "Doubao Seed Character";

export function loadAIConfig(env: NodeJS.ProcessEnv = process.env): OpenAIModelConfig {
  const provider = normalizeProvider(env.AI_PROVIDER);
  const model = readEnv(env.OPENAI_MODEL, defaultModel);

  return {
    provider,
    apiKey: env.OPENAI_API_KEY,
    baseUrl: readEnv(env.OPENAI_BASE_URL, "https://api.openai.com/v1"),
    speechModel: readEnv(env.OPENAI_SPEECH_MODEL, model),
    discussionModel: readEnv(env.OPENAI_DISCUSSION_MODEL, model),
    voteModel: readEnv(env.OPENAI_VOTE_MODEL, model),
    playerModels: {
      ai_1: readEnv(env.OPENAI_AI_1_MODEL, model),
      ai_2: readEnv(env.OPENAI_AI_2_MODEL, model),
      ai_3: readEnv(env.OPENAI_AI_3_MODEL, model)
    },
    timeoutMs: readPositiveNumber(env.AI_TIMEOUT_MS, 30000)
  };
}

function normalizeProvider(value: string | undefined): AIProviderName {
  if (value === "openai") return "openai";
  return "mock";
}

function readEnv(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : fallback;
}

function readPositiveNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
