import type { Request, Response } from "express";
import crypto from "node:crypto";
import type { CreateRoomResponse, JoinRoomResponse, Room, RoomPlayer, RoomStateResponse } from "../../shared/room-types";
import type { RoomRepository } from "../repositories/room.repository";
import type { GameService } from "../services/game.service";

export class RoomController {
  constructor(
    private readonly roomRepository: RoomRepository,
    private readonly gameService: GameService
  ) {}

  create = async (request: Request, response: Response) => {
    const playerName = readPlayerName(request.body.playerName);
    if (!playerName) {
      response.status(400).json({ message: "请输入玩家名称。" });
      return;
    }

    const roomCode = await this.generateRoomCode();
    const playerId = `room_${roomCode}_host`;
    const secret = crypto.randomUUID();
    const now = new Date().toISOString();

    const humanCount = clampHumanCount(Number(request.body.humanCount) || 3);
    const aiCount = clampAICount(Number(request.body.aiCount) || 1);
    const topic = await this.generateRoomTopic();

    const room: Room = {
      roomCode,
      hostPlayerId: playerId,
      players: [{ id: playerId, name: playerName, secret, isHost: true, joinedAt: now }],
      maxHumans: humanCount,
      topic,
      createdAt: now,
      updatedAt: now
    };

    await this.roomRepository.create(room);

    const playerSlots: Array<{ id: string; name: string }> = [
      { id: playerId, name: playerName }
    ];
    for (let i = 1; i < humanCount; i += 1) {
      playerSlots.push({ id: `room_${roomCode}_p${i + 1}`, name: `玩家 ${i + 1}` });
    }
    for (let i = 0; i < aiCount; i += 1) {
      const suffix = i === 0 ? "ai" : `ai${i + 1}`;
      playerSlots.push({ id: `room_${roomCode}_${suffix}`, name: "神秘玩家" });
    }

    const game = await this.gameService.createPreparingGame(roomCode, playerSlots, topic);

    room.gameId = game.gameId;
    await this.roomRepository.save(room);

    const result: CreateRoomResponse = {
      roomCode,
      playerId,
      secret,
      name: playerName,
      isHost: true,
      gameId: game.gameId
    };

    response.json(result);
  };

  join = async (request: Request, response: Response) => {
    const roomCode = String(request.body.roomCode ?? "").trim();
    const playerName = readPlayerName(request.body.playerName);

    if (!roomCode) {
      response.status(400).json({ message: "请输入房间码。" });
      return;
    }

    if (!playerName) {
      response.status(400).json({ message: "请输入玩家名称。" });
      return;
    }

    const room = await this.roomRepository.get(roomCode);
    if (!room) {
      response.status(404).json({ message: "房间不存在，请检查房间码。" });
      return;
    }

    if (room.players.length >= room.maxHumans) {
      response.status(400).json({ message: "房间已满。" });
      return;
    }

    const playerId = `room_${roomCode}_p${room.players.length + 1}`;
    const secret = crypto.randomUUID();
    const now = new Date().toISOString();

    const player: RoomPlayer = { id: playerId, name: playerName, secret, isHost: false, joinedAt: now };
    room.players.push(player);
    room.updatedAt = now;
    await this.roomRepository.save(room);

    if (room.gameId) {
      await this.gameService.updatePlayerName(room.gameId, playerId, playerName);
    }

    const result: JoinRoomResponse = {
      roomCode,
      playerId,
      secret,
      name: playerName,
      isHost: false,
      gameId: room.gameId
    };

    response.json(result);
  };

  topic = async (request: Request, response: Response) => {
    try {
      const topic = await this.gameService.generateTopic();
      const roomCode = String(request.query.roomCode ?? "").trim();
      // Update room topic
      if (roomCode) {
        const room = await this.roomRepository.get(roomCode);
        if (room) {
          room.topic = topic;
          room.updatedAt = new Date().toISOString();
          await this.roomRepository.save(room);
          // Also update game topic if game exists
          if (room.gameId) {
            await this.gameService.updateGameTopic(room.gameId, topic);
          }
        }
      }
      response.json({ topic });
    } catch {
      response.json({ topic: "如果周末只剩半天，你会怎么安排？" });
    }
  };

  state = async (request: Request, response: Response) => {
    const roomCode = String(request.params.roomCode ?? "").trim();
    if (!roomCode) {
      response.status(400).json({ message: "缺少房间码。" });
      return;
    }

    const room = await this.roomRepository.get(roomCode);
    if (!room) {
      response.status(404).json({ message: "房间不存在。" });
      return;
    }

    const result: RoomStateResponse = {
      roomCode: room.roomCode,
      players: room.players.map((p) => ({ id: p.id, name: p.name, isHost: p.isHost })),
      gameId: room.gameId,
      topic: room.topic
    };

    response.json(result);
  };

  private async generateRoomTopic(): Promise<string> {
    try {
      return await this.gameService.generateTopic();
    } catch {
      return "如果周末只剩半天，你会怎么安排？";
    }
  }

  private async generateRoomCode(): Promise<string> {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const code = String(Math.floor(1000 + Math.random() * 9000));
      const existing = await this.roomRepository.get(code);
      if (!existing) return code;
    }
    throw new Error("无法生成唯一房间码，请稍后重试。");
  }
}

function readPlayerName(value: unknown): string {
  return String(value ?? "").trim().slice(0, 12);
}

function clampHumanCount(value: number): number {
  if (!Number.isFinite(value) || value < 1) return 1;
  if (value > 8) return 8;
  return Math.round(value);
}

function clampAICount(value: number): number {
  if (!Number.isFinite(value) || value < 1) return 1;
  if (value > 8) return 8;
  return Math.round(value);
}
