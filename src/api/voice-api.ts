async function requestTranscription(audio: Blob): Promise<{ text: string }> {
  let response: Response;

  try {
    response = await fetch("/api/voice/transcribe", {
      method: "POST",
      headers: {
        "Content-Type": audio.type || "application/octet-stream"
      },
      body: audio
    });
  } catch {
    throw new Error("后端语音识别服务没有响应。");
  }

  const text = await response.text();
  const payload = parseJsonPayload(text);
  if (!response.ok) {
    throw new Error(readErrorMessage(payload) ?? `语音识别失败：HTTP ${response.status}`);
  }

  const transcript = readTranscript(payload);
  if (!transcript) throw new Error("语音识别没有返回文字。");
  return { text: transcript };
}

function parseJsonPayload(text: string): unknown {
  if (!text.trim()) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error("语音识别接口返回的不是合法 JSON。");
  }
}

function readErrorMessage(payload: unknown): string | null {
  if (typeof payload === "object" && payload !== null && "message" in payload) {
    const message = (payload as { message?: unknown }).message;
    return typeof message === "string" ? message : null;
  }
  return null;
}

function readTranscript(payload: unknown): string {
  if (typeof payload === "object" && payload !== null && "text" in payload) {
    const value = (payload as { text?: unknown }).text;
    return typeof value === "string" ? value.trim() : "";
  }
  return "";
}

export const voiceApi = {
  transcribe: requestTranscription
};

