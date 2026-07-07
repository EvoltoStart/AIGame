import type { Request, Response } from "express";
import type { VoiceConfig } from "../config/app-config";
import type { ASRProvider } from "../voice/asr-provider";

export class VoiceController {
  constructor(
    private readonly config: VoiceConfig,
    private readonly asrProvider?: ASRProvider
  ) {}

  transcribe = async (request: Request, response: Response) => {
    if (this.config.stt.provider !== "openai" || !this.asrProvider) {
      response.status(503).json({ message: "服务器语音识别未启用，请使用手动输入或浏览器语音输入。" });
      return;
    }

    const audio = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
    if (audio.length === 0) {
      response.status(400).json({ message: "没有收到语音数据。" });
      return;
    }
    if (audio.length > this.config.stt.maxAudioBytes) {
      response.status(413).json({ message: "语音太长，请控制在十几秒内。" });
      return;
    }

    const mimeType = String(request.headers["content-type"] ?? "audio/webm");
    try {
      const result = await this.asrProvider.transcribe({
        audio,
        mimeType,
        language: this.config.stt.language
      });

      response.json({ text: result.text });
    } catch (error) {
      const message = error instanceof Error ? error.message : "语音识别失败。";
      response.status(502).json({ message });
    }
  };
}
