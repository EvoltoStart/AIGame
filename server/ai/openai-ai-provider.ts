import type { AIAssistInput, AIDiscussionInput, AIHumanLikeSpeechInput, AISpeechInput, AIVoteInput } from "./ai-types";
import { ABSTAIN_TARGET_ID } from "../../shared/game-types";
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
    return this.createChatCompletion(this.getPlayerModel(input.selfPlayerId, this.config.speechModel), buildSpeechMessages(input));
  }

  generateDiscussion(input: AIDiscussionInput): Promise<string> {
    return this.createChatCompletion(this.getPlayerModel(input.selfPlayerId, this.config.discussionModel), buildDiscussionMessages(input));
  }

  generateHumanLikeSpeech(input: AIHumanLikeSpeechInput): Promise<string> {
    return this.createChatCompletion(this.config.speechModel, buildHumanLikeSpeechMessages(input), {
      temperature: 0.85
    });
  }

  async generateAssist(input: AIAssistInput): Promise<string> {
    return this.createChatCompletion(this.config.speechModel, [
      {
        role: "system",
        content: [
          "你是一个聚会游戏中的普通玩家。",
          `你的名字是${input.playerName}。${input.topic}现在${input.phase}。`,
          "根据对话上下文，生成一句你会说的话。要像真人临场反应——口语化、自然，可以接话、质疑、附和或转移话题。",
          "绝对不要像AI分析，不要列点，不要提模型/算法/提示词。",
          "输出一句8-36字的自然发言，直接给台词不要引号。"
        ].join("\n")
      },
      { role: "user", content: input.context ? `当前对话: ${input.context}\n\n说一句:` : "说一句:" }
    ], { temperature: 0.85 });
  }

  async generateTopic(): Promise<string> {
    return this.createChatCompletion(this.config.speechModel, [
      {
        role: "system",
        content: "你是一个聚会游戏的话题生成器。生成一个适合朋友聊天的话题，要开放、有趣、能让人聊起来。只输出话题本身（一行中文，15-30字），不要解释、不要引号、不要编号。例如：如果周末只剩半天你会怎么安排。不要重复之前生成过的。"
      },
      { role: "user", content: "给我一个新鲜的聚会聊天话题。" }
    ], { temperature: 1.0 });
  }

  async generateVote(input: AIVoteInput): Promise<string> {
    const content = await this.createChatCompletion(this.getPlayerModel(input.selfPlayerId, this.config.voteModel), buildVoteMessages(input), {
      temperature: 0.1
    });
    return parseVoteTargetId(content);
  }

  private getPlayerModel(playerId: string, fallbackModel: string): string {
    return this.config.playerModels[playerId] ?? fallbackModel;
  }

  private async createChatCompletion(
    model: string,
    messages: OpenAIChatMessage[],
    options: { responseFormat?: { type: "json_object" }; temperature?: number } = {}
  ): Promise<string> {
    const urls = buildChatCompletionUrls(this.config.baseUrl);
    const errors: string[] = [];
    console.log(`[AI] 调用模型: ${model}, 尝试 URL: ${urls.join(", ")}`);

    for (const url of urls) {
      try {
        console.log(`[AI] 请求: ${url}`);
        return await this.requestChatCompletion(url, model, messages, options);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`[AI] 失败: ${url} — ${message}`);
        errors.push(message);
        if (!message.includes("HTTP 404")) {
          throw new Error(message);
        }
      }
    }

    throw new Error(`所有 API 端点均失败: ${errors.join("；")}`);
  }

  private async requestChatCompletion(
    url: string,
    model: string,
    messages: OpenAIChatMessage[],
    options: { responseFormat?: { type: "json_object" }; temperature?: number }
  ): Promise<string> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);
    const startedAt = Date.now();
    const temperature = options.temperature ?? 0.7;

    try {
      logAIRequestPrompt({ model, url, messages, temperature });
      const response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model,
          messages,
          temperature,
          max_tokens: 512,
          ...(options.responseFormat ? { response_format: options.responseFormat } : {})
        }),
        signal: controller.signal
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(readOpenAIError(payload, response.status, url, model));
      }

      const data = payload as ChatCompletionResponse;
      const content = data.choices?.[0]?.message?.content?.trim();
      if (!content) {
        throw new Error("AI 响应没有可展示内容。");
      }

      logAIResponse({ model, url, content, durationMs: Date.now() - startedAt });
      return content;
    } finally {
      clearTimeout(timeout);
    }
  }
}

export function parseVoteTargetId(content: string): string {
  const trimmed = content.trim();
  const normalized = trimmed.toLowerCase();
  if (
    trimmed === ABSTAIN_TARGET_ID ||
    normalized === "abstain" ||
    normalized.includes("弃票") ||
    normalized.includes("不投") ||
    normalized.includes("pass")
  ) {
    return ABSTAIN_TARGET_ID;
  }

  try {
    const parsed = JSON.parse(trimmed) as { targetId?: unknown };
    if (typeof parsed.targetId === "string") {
      const targetId = parsed.targetId.trim();
      if (targetId === ABSTAIN_TARGET_ID || targetId.toLowerCase() === "abstain") {
        return ABSTAIN_TARGET_ID;
      }
      return targetId;
    }
  } catch {
    // 兼容模型偶尔没有严格返回 JSON 的情况，后续仍会由 Orchestrator 校验候选 ID。
  }

  const idMatch = trimmed.match(/(?:human|ai|p)_\d+/);
  return idMatch?.[0] ?? trimmed;
}

function readOpenAIError(payload: unknown, status: number, url: string, model: string): string {
  const prefix = `AI 接口请求失败：HTTP ${status}，url=${url}，model=${model}`;
  if (isRecord(payload)) {
    const error = payload.error;
    if (isRecord(error) && typeof error.message === "string") {
      return `${prefix}，message=${error.message}`;
    }

    const message = payload.message;
    if (typeof message === "string") {
      return `${prefix}，message=${message}`;
    }
  }

  return `${prefix}。`;
}

function buildChatCompletionUrls(baseUrl: string): string[] {
  const normalized = baseUrl.replace(/\/$/, "");
  const primary = `${normalized}/chat/completions`;
  if (normalized.endsWith("/v1")) {
    return [primary];
  }

  return [`${normalized}/v1/chat/completions`, primary];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function logAIRequestPrompt(input: {
  model: string;
  url: string;
  messages: OpenAIChatMessage[];
  temperature: number;
}): void {
  console.log(`[AI][request_prompt] model=${input.model} url=${input.url} temperature=${input.temperature}`);
  console.log(
    JSON.stringify({
      model: input.model,
      url: input.url,
      temperature: input.temperature,
      messages: input.messages
    }, null, 2)
  );
}

function logAIResponse(input: {
  model: string;
  url: string;
  content: string;
  durationMs: number;
}): void {
  console.log(`[AI][response] model=${input.model} url=${input.url} durationMs=${input.durationMs}`);
  console.log(input.content);
}
