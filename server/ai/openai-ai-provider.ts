import type { AIDiscussionInput, AIHumanLikeSpeechInput, AISpeechInput, AIVoteInput } from "./ai-types";
import type { OpenAIModelConfig } from "./ai-config";
import type { AIProvider } from "./ai-provider";
import {
  buildDiscussionMessages,
  buildHumanLikeSpeechMessages,
  buildSpeechMessages,
  buildVoteMessages,
  type OpenAIChatMessage
} from "./ai-prompts";

interface ChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
      reasoning_content?: string | null;
    };
  }>;
}

export class OpenAICompatibleProvider implements AIProvider {
  constructor(private readonly config: OpenAIModelConfig) {
    if (!config.apiKey) {
      throw new Error("使用 OpenAI AI_PROVIDER 时必须配置 OPENAI_API_KEY。");
    }
  }

  generateSpeech(input: AISpeechInput): Promise<string> {
    return this.createChatCompletion(this.config.speechModel, buildSpeechMessages(input));
  }

  generateDiscussion(input: AIDiscussionInput): Promise<string> {
    return this.createChatCompletion(this.config.discussionModel, buildDiscussionMessages(input));
  }

  generateHumanLikeSpeech(input: AIHumanLikeSpeechInput): Promise<string> {
    return this.createChatCompletion(this.config.speechModel, buildHumanLikeSpeechMessages(input), {
      temperature: 0.85
    });
  }

  async generateVote(input: AIVoteInput): Promise<string> {
    const content = await this.createChatCompletion(this.config.voteModel, buildVoteMessages(input), {
      responseFormat: { type: "json_object" },
      temperature: 0.2
    });
    return parseVoteTargetId(content);
  }

  private async createChatCompletion(
    model: string,
    messages: OpenAIChatMessage[],
    options: { responseFormat?: { type: "json_object" }; temperature?: number } = {}
  ): Promise<string> {
    const urls = buildChatCompletionUrls(this.config.baseUrl);
    let lastError: Error | null = null;

    for (const url of urls) {
      try {
        return await this.requestChatCompletion(url, model, messages, options);
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        if (!lastError.message.includes("HTTP 404")) {
          throw lastError;
        }
      }
    }

    throw lastError ?? new Error("AI 接口请求失败。");
  }

  private async requestChatCompletion(
    url: string,
    model: string,
    messages: OpenAIChatMessage[],
    options: { responseFormat?: { type: "json_object" }; temperature?: number }
  ): Promise<string> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: options.temperature ?? 0.7,
          max_tokens: 512,
          chat_template_kwargs: { enable_thinking: false },
          response_format: options.responseFormat
        }),
        signal: controller.signal
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(readOpenAIError(payload, response.status));
      }

      const data = payload as ChatCompletionResponse;
      const content = data.choices?.[0]?.message?.content?.trim();
      if (!content) {
        throw new Error("AI 响应没有可展示内容。");
      }

      return content;
    } finally {
      clearTimeout(timeout);
    }
  }
}

export function parseVoteTargetId(content: string): string {
  const trimmed = content.trim();

  try {
    const parsed = JSON.parse(trimmed) as { targetId?: unknown };
    if (typeof parsed.targetId === "string") {
      return parsed.targetId.trim();
    }
  } catch {
    // 兼容模型偶尔没有严格返回 JSON 的情况，后续仍会由 Orchestrator 校验候选 ID。
  }

  const idMatch = trimmed.match(/(?:human|ai|p)_\d+/);
  return idMatch?.[0] ?? trimmed;
}

function readOpenAIError(payload: unknown, status: number): string {
  if (isRecord(payload)) {
    const error = payload.error;
    if (isRecord(error) && typeof error.message === "string") {
      return `AI 接口请求失败：${error.message}`;
    }
  }

  return `AI 接口请求失败：HTTP ${status}。`;
}

function buildChatCompletionUrls(baseUrl: string): string[] {
  const normalized = baseUrl.replace(/\/$/, "");
  const primary = `${normalized}/chat/completions`;
  if (normalized.endsWith("/v1")) {
    return [primary];
  }

  return [primary, `${normalized}/v1/chat/completions`];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
