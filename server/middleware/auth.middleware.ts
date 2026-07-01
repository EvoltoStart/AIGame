import type { Request, Response, NextFunction } from "express";
import type { GameRepository } from "../repositories/game.repository";
import type { RoomRepository } from "../repositories/room.repository";

declare global {
  namespace Express {
    interface Request {
      requestingPlayerId?: string;
    }
  }
}

export function createAuthMiddleware(
  gameRepository: GameRepository,
  roomRepository: RoomRepository
) {
  return async (request: Request, response: Response, next: NextFunction): Promise<void> => {
    const gameId = String(request.params.gameId ?? "").trim();
    if (!gameId) {
      response.status(400).json({ message: "缺少游戏 ID。" });
      return;
    }

    const game = await gameRepository.get(gameId);
    if (!game) {
      response.status(404).json({ message: "游戏不存在。" });
      return;
    }

    // Undercover mode: single-player, no room → no auth needed
    if (!game.roomCode) {
      next();
      return;
    }

    // Who-is-AI mode: validate player credentials against the room
    const playerId = String(request.headers["x-player-id"] ?? request.query.playerId ?? "").trim();
    const secret = String(request.headers["x-player-secret"] ?? request.query.secret ?? "").trim();

    if (!playerId || !secret) {
      response.status(403).json({ message: "缺少玩家身份凭证。" });
      return;
    }

    const room = await roomRepository.get(game.roomCode);
    if (!room) {
      response.status(404).json({ message: "房间不存在。" });
      return;
    }

    const roomPlayer = room.players.find((p) => p.id === playerId && p.secret === secret);
    if (!roomPlayer) {
      response.status(403).json({ message: "玩家身份验证失败。" });
      return;
    }

    request.requestingPlayerId = playerId;
    next();
  };
}
