import type { GameSession } from "../../shared/game-types";
import type { GameRepository } from "./game.repository";

export class MemoryGameRepository implements GameRepository {
  private games = new Map<string, GameSession>();

  async create(game: GameSession): Promise<GameSession> {
    this.games.set(game.id, game);
    return game;
  }

  async get(gameId: string): Promise<GameSession | null> {
    return this.games.get(gameId) ?? null;
  }

  async save(game: GameSession): Promise<GameSession> {
    this.games.set(game.id, game);
    return game;
  }
}
