import type { GameSession } from "../../shared/game-types";

export interface GameRepository {
  create(game: GameSession): Promise<GameSession>;
  get(gameId: string): Promise<GameSession | null>;
  save(game: GameSession): Promise<GameSession>;
}
