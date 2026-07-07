export type GameMode = "undercover" | "who_is_ai";
export type PlayerType = "human" | "ai";
export type PlayerRole = "civilian" | "undercover";
export type GameStatus = "preparing" | "freechat" | "speaking" | "questioning" | "discussion" | "voting" | "ended";
export type Winner = "civilian" | "undercover" | "humans" | "ai";
export type SpeechIntensity = "vague" | "medium" | "specific";
export const ABSTAIN_TARGET_ID = "__abstain__";

export interface Player {
  id: string;
  name: string;
  type: PlayerType;
  role: PlayerRole;
  word: string;
  alive: boolean;
}

export interface PublicPlayer {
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

export interface ResultPlayer extends PublicPlayer {
  role: PlayerRole;
  word: string;
}

export interface Speech {
  id: string;
  round: number;
  playerId: string;
  content: string;
  intensity: SpeechIntensity;
  createdAt: string;
}

export interface Discussion {
  id: string;
  round: number;
  playerId: string;
  content: string;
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

export interface GameSession {
  id: string;
  mode: GameMode;
  status: GameStatus;
  round: number;
  players: Player[];
  civilianWord: string;
  undercoverWord: string;
  topic?: string;
  undercoverPlayerId: string;
  aiPlayerId?: string;
  currentTurnPlayerId?: string;
  currentVotePlayerId?: string;
  speeches: Speech[];
  discussions: Discussion[];
  votes: Vote[];
  roundResults: RoundResult[];
  eliminatedPlayerIds: string[];
  winner?: Winner;
  roomCode?: string;
  displayNames?: Record<string, string>;
  chatEndsAt?: string;
  lastSpeechTime?: Record<string, string>;
  _tiebreakRetry?: boolean;
  _tiebreakCount?: number;
  _tiebreakCandidates?: string[];
  createdAt: string;
  updatedAt: string;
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
  players: PublicPlayer[];
  messages: ChatMessage[];
  votes: Vote[];
  roundResults: RoundResult[];
  phase: PhaseInfo;
  latestEvent?: ChatMessage;
  chatEndsAt?: string;
  winner?: Winner;
  _tiebreakRetry?: boolean;
  _tiebreakCount?: number;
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

export interface CreateGameResponse extends PublicGameState {}
