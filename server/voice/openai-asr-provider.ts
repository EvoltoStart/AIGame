import type { VoiceConfig } from "../config/app-config";
import type { ASRProvider, TranscribeInput, TranscribeResult } from "./asr-provider";

interface TranscriptionResponse {
  text?: unknown;
}

export class OpenAICompatibleASRProvider implements ASRProvider {
  constructor(private readonly config: VoiceConfig["stt"]) {
    if (!config.apiKey || !config.baseUrl || !config.model) {
      throw new Error("服务器语音识别未配置，请在 config.yaml 配置 voice.stt。");
    }
  }

  async transcribe(input: TranscribeInput): Promise<TranscribeResult> {
    const urls = buildTranscriptionUrls(this.config.baseUrl ?? "");
    const errors: string[] = [];

    for (const url of urls) {
      try {
        return await this.requestTranscription(url, input);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        errors.push(message);
        if (!message.includes("HTTP 404")) throw new Error(message);
      }
    }

    throw new Error(`所有语音识别端点均失败：${errors.join("；")}`);
  }

  private async requestTranscription(url: string, input: TranscribeInput): Promise<TranscribeResult> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);
    const arrayBuffer = input.audio.buffer.slice(
      input.audio.byteOffset,
      input.audio.byteOffset + input.audio.byteLength
    ) as ArrayBuffer;
    const file = new Blob([arrayBuffer], { type: input.mimeType || "audio/webm" });
    const form = new FormData();
    form.append("model", this.config.model ?? "");
    form.append("file", file, buildAudioFileName(input.mimeType));
    form.append("language", input.language || this.config.language);

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`
        },
        body: form,
        signal: controller.signal
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(readTranscriptionError(payload, response.status, url, this.config.model ?? ""));
      }

      const text = readTranscriptionText(payload);
      if (!text) throw new Error("语音识别没有返回文字。");
      return { text };
    } finally {
      clearTimeout(timeout);
    }
  }
}

function buildTranscriptionUrls(baseUrl: string): string[] {
  const normalized = baseUrl.replace(/\/$/, "");
  const primary = `${normalized}/audio/transcriptions`;
  if (normalized.endsWith("/v1")) return [primary];
  return [`${normalized}/v1/audio/transcriptions`, primary];
}

function buildAudioFileName(mimeType: string): string {
  if (mimeType.includes("mp4")) return "speech.mp4";
  if (mimeType.includes("mpeg")) return "speech.mp3";
  if (mimeType.includes("wav")) return "speech.wav";
  if (mimeType.includes("ogg")) return "speech.ogg";
  return "speech.webm";
}

function readTranscriptionText(payload: unknown): string {
  if (typeof payload === "object" && payload !== null && "text" in payload) {
    const text = (payload as TranscriptionResponse).text;
    return typeof text === "string" ? text.trim() : "";
  }
  return "";
}

function readTranscriptionError(payload: unknown, status: number, url: string, model: string): string {
  const prefix = `语音识别接口请求失败：HTTP ${status}，url=${url}，model=${model}`;
  if (typeof payload === "object" && payload !== null) {
    const error = (payload as { error?: unknown }).error;
    if (typeof error === "object" && error !== null && "message" in error) {
      const message = (error as { message?: unknown }).message;
      if (typeof message === "string") return `${prefix}，message=${message}`;
    }
    const message = (payload as { message?: unknown }).message;
    if (typeof message === "string") return `${prefix}，message=${message}`;
  }
  return `${prefix}。`;
}
