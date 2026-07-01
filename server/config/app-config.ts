import type { AIProviderName, OpenAIModelConfig } from "../ai/ai-config";

export interface DelayConfig {
  replyMinMs: number;
  replyMaxMs: number;
  voteMinMs: number;
  voteMaxMs: number;
}

export interface AppConfig {
  port: number;
  ai: OpenAIModelConfig;
  delay: DelayConfig;
}

export const appConfig: AppConfig = {
  port: 8787,
  ai: {
    provider: "openai" satisfies AIProviderName,
    apiKey: "v1HdHS91V9z1PiG0eWIxhg1BSTebU9Nmk5E3nPDshNO5dYXQ",
    baseUrl: "http://172.22.5.107:30041/silver",
    speechModel: "Doubao Seed Character",
    discussionModel: "Doubao Seed Character",
    voteModel: "Doubao Seed Character",
    playerModels: {
      ai_1: "DeepSeek V4 Pro",
      ai_2: "Kimi K2.6",
      ai_3: "Doubao Seed Character"
    },
    timeoutMs: 30000
  },
  delay: {
    replyMinMs: 900,
    replyMaxMs: 2600,
    voteMinMs: 700,
    voteMaxMs: 1800
  }
};
