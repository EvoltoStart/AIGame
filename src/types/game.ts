export type GameMode = "undercover" | "who_is_ai";
export type PlayerType = "human" | "ai";
export type PlayerRole = "civilian" | "undercover";
export type GameStatus = "preparing" | "freechat" | "speaking" | "questioning" | "discussion" | "voting" | "ended";
export type Winner = "civilian" | "undercover" | "humans" | "ai";
export const ABSTAIN_TARGET_ID = "__abstain__";

export interface ClientPlayer {
  id: string;
  name: string;
  type: PlayerType;
  alive: boolean;
  seat: number;
  avatar: {
    title: string;
    face: string;
    accent: string;
  };
}

export interface ResultPlayer extends ClientPlayer {
  role: PlayerRole;
  word: string;
}

export interface ChatMessage {
  id: string;
  type: "speech" | "discussion" | "system" | "vote";
  playerId?: string;
  playerName?: string;
  content: string;
  round: number;
  createdAt: string;
}

export interface Vote {
  id: string;
  round: number;
  voterId: string;
  targetId: string;
  createdAt: string;
}

export interface RoundResult {
  id: string;
  round: number;
  eliminatedPlayerId: string;
  eliminatedPlayerName: string;
  voteCounts: Record<string, number>;
  isTieBroken: boolean;
  createdAt: string;
}

export interface PhaseInfo {
  title: string;
  actionLabel: string;
  helperText: string;
}

export interface PublicGameState {
  gameId: string;
  mode: GameMode;
  playerId: string;
  yourWord: string;
  topic?: string;
  status: GameStatus;
  round: number;
  currentTurnPlayerId?: string;
  currentVotePlayerId?: string;
  players: ClientPlayer[];
  messages: ChatMessage[];
  votes: Vote[];
  roundResults: RoundResult[];
  phase: PhaseInfo;
  latestEvent?: ChatMessage;
  chatEndsAt?: string;
  winner?: Winner;
  _tiebreakRetry?: boolean;
  _tiebreakCandidates?: string[];
}

export interface GameResult {
  gameId: string;
  mode: GameMode;
  winner: Winner;
  civilianWord: string;
  undercoverWord: string;
  aiPlayerId?: string;
  players: ResultPlayer[];
}
