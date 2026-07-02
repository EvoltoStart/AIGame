import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { AIProviderName, OpenAIModelConfig } from "../ai/ai-config";

export interface DelayConfig {
  replyMinMs: number;
  replyMaxMs: number;
  voteMinMs: number;
  voteMaxMs: number;
  typingCharsPerSecondMin: number;
  typingCharsPerSecondMax: number;
  typingDelayMaxMs: number;
}

export interface AppConfig {
  port: number;
  ai: OpenAIModelConfig;
  voice: VoiceConfig;
  delay: DelayConfig;
}

export interface VoiceConfig {
  stt: {
    provider: "browser" | "openai";
    apiKey?: string;
    baseUrl?: string;
    model?: string;
    language: string;
    timeoutMs: number;
    maxAudioBytes: number;
  };
}

const configPath = resolve(process.cwd(), "config.yaml");

export const appConfig: AppConfig = loadAppConfig(configPath);

function loadAppConfig(filePath: string): AppConfig {
  if (!existsSync(filePath)) {
    throw new Error(`配置文件不存在：${filePath}`);
  }

  const raw = parseYamlLike(readFileSync(filePath, "utf8"));
  return normalizeAppConfig(raw);
}

function normalizeAppConfig(raw: Record<string, unknown>): AppConfig {
  const ai = readRecord(raw.ai, "ai");
  const voice = readOptionalRecord(raw.voice);
  const stt = readOptionalRecord(voice?.stt);
  const delay = readRecord(raw.delay, "delay");
  const playerModels = readRecord(ai.playerModels, "ai.playerModels");

  return {
    port: readNumber(raw.port, "port"),
    ai: {
      provider: readProvider(ai.provider),
      apiKey: readOptionalString(ai.apiKey),
      baseUrl: readString(ai.baseUrl, "ai.baseUrl"),
      speechModel: readString(ai.speechModel, "ai.speechModel"),
      discussionModel: readString(ai.discussionModel, "ai.discussionModel"),
      voteModel: readString(ai.voteModel, "ai.voteModel"),
      timeoutMs: readNumber(ai.timeoutMs, "ai.timeoutMs"),
      playerModels: {
        ai_1: readString(playerModels.ai_1, "ai.playerModels.ai_1"),
        ai_2: readString(playerModels.ai_2, "ai.playerModels.ai_2"),
        ai_3: readString(playerModels.ai_3, "ai.playerModels.ai_3")
      }
    },
    voice: {
      stt: {
        provider: readVoiceProvider(stt?.provider),
        apiKey: readOptionalString(stt?.apiKey) ?? readOptionalString(ai.apiKey),
        baseUrl: readOptionalString(stt?.baseUrl) ?? readOptionalString(ai.baseUrl),
        model: readOptionalString(stt?.model),
        language: readOptionalString(stt?.language) ?? "zh-CN",
        timeoutMs: readOptionalNumber(stt?.timeoutMs, 15000),
        maxAudioBytes: readOptionalNumber(stt?.maxAudioBytes, 5 * 1024 * 1024)
      }
    },
    delay: {
      replyMinMs: readNumber(delay.replyMinMs, "delay.replyMinMs"),
      replyMaxMs: readNumber(delay.replyMaxMs, "delay.replyMaxMs"),
      voteMinMs: readNumber(delay.voteMinMs, "delay.voteMinMs"),
      voteMaxMs: readNumber(delay.voteMaxMs, "delay.voteMaxMs"),
      typingCharsPerSecondMin: readNumber(delay.typingCharsPerSecondMin, "delay.typingCharsPerSecondMin"),
      typingCharsPerSecondMax: readNumber(delay.typingCharsPerSecondMax, "delay.typingCharsPerSecondMax"),
      typingDelayMaxMs: readNumber(delay.typingDelayMaxMs, "delay.typingDelayMaxMs")
    }
  };
}

function parseYamlLike(content: string): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  const stack: Array<{ indent: number; value: Record<string, unknown> }> = [{ indent: -1, value: root }];

  for (const originalLine of content.split(/\r?\n/)) {
    const withoutComment = originalLine.replace(/\s+#.*$/, "");
    if (!withoutComment.trim()) continue;

    const indent = withoutComment.match(/^ */)?.[0].length ?? 0;
    const trimmed = withoutComment.trim();
    const separatorIndex = trimmed.indexOf(":");
    if (separatorIndex <= 0) {
      throw new Error(`配置行格式错误：${originalLine}`);
    }

    const key = trimmed.slice(0, separatorIndex).trim();
    const rawValue = trimmed.slice(separatorIndex + 1).trim();

    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) {
      stack.pop();
    }

    const parent = stack[stack.length - 1].value;
    if (!rawValue) {
      const next: Record<string, unknown> = {};
      parent[key] = next;
      stack.push({ indent, value: next });
      continue;
    }

    parent[key] = parseScalar(rawValue);
  }

  return root;
}

function parseScalar(value: string): string | number {
  const unquoted = stripQuotes(value);
  const numeric = Number(unquoted);
  if (unquoted !== "" && Number.isFinite(numeric) && String(numeric) === unquoted) {
    return numeric;
  }
  return unquoted;
}

function stripQuotes(value: string): string {
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1);
  }
  return value;
}

function readRecord(value: unknown, key: string): Record<string, unknown> {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  throw new Error(`配置项 ${key} 必须是对象。`);
}

function readOptionalRecord(value: unknown): Record<string, unknown> | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

function readString(value: unknown, key: string): string {
  if (typeof value === "string" && value.trim()) return value.trim();
  throw new Error(`配置项 ${key} 必须是非空字符串。`);
}

function readOptionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function readNumber(value: unknown, key: string): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  throw new Error(`配置项 ${key} 必须是数字。`);
}

function readOptionalNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

function readProvider(value: unknown): AIProviderName {
  if (value === "openai" || value === "mock") return value;
  throw new Error("配置项 ai.provider 只能是 openai 或 mock。");
}

function readVoiceProvider(value: unknown): "browser" | "openai" {
  if (value === "openai") return "openai";
  return "browser";
}
