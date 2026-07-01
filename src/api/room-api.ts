interface RoomAPIResponse {
  roomCode: string;
  playerId: string;
  secret: string;
  name: string;
  isHost: boolean;
  gameId?: string;
}

interface RoomStateResponse {
  roomCode: string;
  players: Array<{ id: string; name: string; isHost: boolean }>;
  gameId?: string;
}

export interface LocalRoomSession {
  playerId: string;
  secret: string;
  playerName: string;
  roomCode: string;
  isHost: boolean;
}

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
    throw new Error("后端服务没有响应，请确认服务已启动。");
  }

  const text = await response.text();
  const payload = parseJsonPayload(text);

  if (!response.ok) {
    throw new Error(readErrorMessage(payload) ?? `请求失败：HTTP ${response.status}`);
  }

  if (!payload) {
    throw new Error("后端返回了空响应。");
  }

  return payload as T;
}

function parseJsonPayload(text: string): unknown {
  if (!text.trim()) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error("后端返回的不是合法 JSON。");
  }
}

function readErrorMessage(payload: unknown): string | null {
  if (typeof payload === "object" && payload !== null && "message" in payload) {
    const message = (payload as { message?: unknown }).message;
    return typeof message === "string" ? message : null;
  }
  return null;
}

export const roomApi = {
  async createRoom(playerName: string, humanCount = 3, aiCount = 1): Promise<RoomAPIResponse> {
    return request<RoomAPIResponse>("/api/room/create", {
      method: "POST",
      body: JSON.stringify({ playerName, humanCount, aiCount })
    });
  },

  async joinRoom(roomCode: string, playerName: string): Promise<RoomAPIResponse> {
    return request<RoomAPIResponse>("/api/room/join", {
      method: "POST",
      body: JSON.stringify({ roomCode, playerName })
    });
  },

  async getRoomState(roomCode: string): Promise<RoomStateResponse> {
    return request<RoomStateResponse>(`/api/room/${roomCode}`);
  }
};

export function saveSession(data: LocalRoomSession): void {
  sessionStorage.setItem("playerId", data.playerId);
  sessionStorage.setItem("secret", data.secret);
  sessionStorage.setItem("playerName", data.playerName);
  sessionStorage.setItem("roomCode", data.roomCode);
  sessionStorage.setItem("isHost", String(data.isHost));
}

export function loadSession(): LocalRoomSession | null {
  const playerId = sessionStorage.getItem("playerId");
  const secret = sessionStorage.getItem("secret");
  const playerName = sessionStorage.getItem("playerName");
  const roomCode = sessionStorage.getItem("roomCode");
  const isHost = sessionStorage.getItem("isHost");

  if (!playerId || !secret || !roomCode) return null;
  return { playerId, secret, playerName: playerName ?? "", roomCode, isHost: isHost === "true" };
}

export function clearSession(): void {
  sessionStorage.removeItem("playerId");
  sessionStorage.removeItem("secret");
  sessionStorage.removeItem("playerName");
  sessionStorage.removeItem("roomCode");
  sessionStorage.removeItem("isHost");
}
