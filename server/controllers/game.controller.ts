import type { Request, Response } from "express";
import type { GameMode } from "../../shared/game-types";
import { GameRuleError } from "../domain/game-engine";
import type { GameService } from "../services/game.service";

export class GameController {
  constructor(private readonly gameService: GameService) {}

  create = async (request: Request, response: Response) => {
    const mode = parseGameMode(request.body.mode);
    const roomCode = String(request.body.roomCode ?? "").trim() || undefined;
    const playerId = String(request.body.playerId ?? "").trim() || undefined;
    const game = await this.gameService.createGame(mode, roomCode, playerId);
    response.json(game);
  };

  get = async (request: Request, response: Response) => {
    const requestPlayerId = String(request.query.playerId ?? request.headers["x-player-id"] ?? "").trim();
    const requestingId = request.requestingPlayerId ?? (requestPlayerId || undefined);
    const game = await this.gameService.getGame(paramToString(request.params.gameId), requestingId);
    response.json(game);
  };

  speech = async (request: Request, response: Response) => {
    const game = await this.gameService.submitSpeech(
      paramToString(request.params.gameId),
      String(request.body.playerId ?? ""),
      String(request.body.content ?? ""),
      request.requestingPlayerId
    );
    response.json(game);
  };

  discussion = async (request: Request, response: Response) => {
    const game = await this.gameService.submitDiscussion(
      paramToString(request.params.gameId),
      String(request.body.playerId ?? ""),
      String(request.body.content ?? ""),
      request.requestingPlayerId
    );
    response.json(game);
  };

  vote = async (request: Request, response: Response) => {
    const game = await this.gameService.submitVote(
      paramToString(request.params.gameId),
      String(request.body.voterId ?? ""),
      String(request.body.targetId ?? ""),
      request.requestingPlayerId
    );
    response.json(game);
  };

  start = async (request: Request, response: Response) => {
    const game = await this.gameService.startGame(
      paramToString(request.params.gameId),
      String(request.body.playerId ?? request.requestingPlayerId ?? "")
    );
    response.json(game);
  };

  assist = async (request: Request, response: Response) => {
    const text = await this.gameService.generateAssist(
      paramToString(request.params.gameId),
      String(request.body.playerId ?? request.requestingPlayerId ?? "")
    );
    response.json({ text });
  };

  restart = async (request: Request, response: Response) => {
    const game = await this.gameService.restartGame(
      paramToString(request.params.gameId),
      String(request.body.playerId ?? "")
    );
    response.json(game);
  };

  result = async (request: Request, response: Response) => {
    const result = await this.gameService.getResult(paramToString(request.params.gameId));
    response.json(result);
  };
}

export function handleError(error: unknown, _request: Request, response: Response, _next: unknown): void {
  if (error instanceof GameRuleError) {
    response.status(400).json({ message: error.message });
    return;
  }

  if (error instanceof Error && error.message === "游戏尚未结束。") {
    response.status(400).json({ message: error.message });
    return;
  }

  console.error(error);
  response.status(500).json({ message: "服务器开小差了，请稍后再试。" });
}

function paramToString(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function parseGameMode(value: unknown): GameMode {
  return value === "who_is_ai" ? "who_is_ai" : "undercover";
}
