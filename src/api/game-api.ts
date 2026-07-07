import type { GameMode, GameResult, PublicGameState } from "../types/game";

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  let response: Response;

  try {
    response = await fetch(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...options?.headers
      }
    });
  } catch {
    throw new Error("后端服务没有响应，请先运行 npm run dev 或 npm run dev:server。");
  }

  const text = await response.text();
  const payload = parseJsonPayload(text);

  if (!response.ok) {
    throw new Error(readErrorMessage(payload) ?? `请求失败：HTTP ${response.status}`);
  }

  if (!payload) {
    throw new Error("后端返回了空响应，请检查后端服务日志。");
  }

  return payload as T;
}

function parseJsonPayload(text: string): unknown {
  if (!text.trim()) return null;

  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error("后端返回的不是合法 JSON，请确认 API 服务正在 8787 端口运行。");
  }
}

function readErrorMessage(payload: unknown): string | null {
  if (typeof payload === "object" && payload !== null && "message" in payload) {
    const message = (payload as { message?: unknown }).message;
    return typeof message === "string" ? message : null;
  }

  return null;
}

export const gameApi = {
  createGame(mode: GameMode = "undercover", roomCode?: string, playerId?: string) {
    return request<PublicGameState>("/api/game/create", {
      method: "POST",
      body: JSON.stringify({ mode, roomCode, playerId })
    });
  },

  getGame(gameId: string, playerId?: string, secret?: string) {
    return request<PublicGameState>(`/api/game/${gameId}`, {
      headers: authHeaders(playerId, secret)
    });
  },

  submitSpeech(gameId: string, playerId: string, content: string, authPlayerId?: string, authSecret?: string) {
    return request<PublicGameState>(`/api/game/${gameId}/speech`, {
      method: "POST",
      body: JSON.stringify({ playerId, content }),
      headers: authHeaders(authPlayerId, authSecret)
    });
  },

  submitDiscussion(gameId: string, playerId: string, content: string, authPlayerId?: string, authSecret?: string) {
    return request<PublicGameState>(`/api/game/${gameId}/discussion`, {
      method: "POST",
      body: JSON.stringify({ playerId, content }),
      headers: authHeaders(authPlayerId, authSecret)
    });
  },

  submitVote(gameId: string, voterId: string, targetId: string, authPlayerId?: string, authSecret?: string) {
    return request<PublicGameState>(`/api/game/${gameId}/vote`, {
      method: "POST",
      body: JSON.stringify({ voterId, targetId }),
      headers: authHeaders(authPlayerId, authSecret)
    });
  },

  getResult(gameId: string, playerId?: string, secret?: string) {
    return request<GameResult>(`/api/game/${gameId}/result`, {
      headers: authHeaders(playerId, secret)
    });
  },

  generateAssist(gameId: string, playerId?: string, secret?: string) {
    return request<{ text: string }>(`/api/game/${gameId}/assist`, {
      method: "POST",
      body: JSON.stringify({ playerId }),
      headers: authHeaders(playerId, secret)
    });
  },

  restartGame(gameId: string, playerId?: string, secret?: string) {
    return request<PublicGameState>(`/api/game/${gameId}/restart`, {
      method: "POST",
      body: JSON.stringify({ playerId }),
      headers: authHeaders(playerId, secret)
    });
  },

  startGame(gameId: string, playerId?: string, secret?: string) {
    return request<PublicGameState>(`/api/game/${gameId}/start`, {
      method: "POST",
      body: JSON.stringify({ playerId }),
      headers: authHeaders(playerId, secret)
    });
  }
};

function authHeaders(playerId?: string, secret?: string): Record<string, string> | undefined {
  if (!playerId) return undefined;
  return {
    "X-Player-Id": playerId,
    "X-Player-Secret": secret ?? ""
  };
}
