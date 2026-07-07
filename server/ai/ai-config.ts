import { appConfig } from "../config/app-config";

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

type AIConfigOverrides = Partial<Record<
  | "AI_PROVIDER"
  | "OPENAI_API_KEY"
  | "OPENAI_BASE_URL"
  | "OPENAI_MODEL"
  | "OPENAI_SPEECH_MODEL"
  | "OPENAI_DISCUSSION_MODEL"
  | "OPENAI_VOTE_MODEL"
  | "OPENAI_AI_1_MODEL"
  | "OPENAI_AI_2_MODEL"
  | "OPENAI_AI_3_MODEL"
  | "AI_TIMEOUT_MS",
  string
>>;

export function loadAIConfig(overrides: AIConfigOverrides = {}): OpenAIModelConfig {
  const defaults = appConfig.ai;
  const provider = normalizeProvider(overrides.AI_PROVIDER, defaults.provider);
  const model = readConfig(overrides.OPENAI_MODEL, defaults.speechModel);
  const hasModelOverride = Boolean(overrides.OPENAI_MODEL?.trim());

  return {
    provider,
    apiKey: readConfig(overrides.OPENAI_API_KEY, defaults.apiKey),
    baseUrl: readConfig(overrides.OPENAI_BASE_URL, defaults.baseUrl),
    speechModel: readConfig(overrides.OPENAI_SPEECH_MODEL, model),
    discussionModel: readConfig(overrides.OPENAI_DISCUSSION_MODEL, hasModelOverride ? model : defaults.discussionModel),
    voteModel: readConfig(overrides.OPENAI_VOTE_MODEL, hasModelOverride ? model : defaults.voteModel),
    playerModels: {
      ai_1: readConfig(overrides.OPENAI_AI_1_MODEL, hasModelOverride ? model : defaults.playerModels.ai_1),
      ai_2: readConfig(overrides.OPENAI_AI_2_MODEL, hasModelOverride ? model : defaults.playerModels.ai_2),
      ai_3: readConfig(overrides.OPENAI_AI_3_MODEL, hasModelOverride ? model : defaults.playerModels.ai_3)
    },
    timeoutMs: readPositiveNumber(overrides.AI_TIMEOUT_MS, defaults.timeoutMs)
  };
}

function normalizeProvider(value: string | undefined, fallback: AIProviderName): AIProviderName {
  if (value === "openai") return "openai";
  if (value === "mock") return "mock";
  return fallback;
}

function readConfig<T extends string | undefined>(value: string | undefined, fallback: T): T extends string ? string : string | undefined {
  const trimmed = value?.trim();
  return (trimmed ? trimmed : fallback) as T extends string ? string : string | undefined;
}

function readPositiveNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
