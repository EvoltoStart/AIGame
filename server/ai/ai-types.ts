import type {
  Discussion,
  PlayerRole,
  Speech,
  SpeechIntensity,
  Vote
} from "../../shared/game-types";

export interface AIPublicPlayer {
  id: string;
  name: string;
  type: "human" | "ai";
  alive: boolean;
}

export interface AISpeechInput {
  role: PlayerRole;
  word: string;
  round: number;
  intensity: SpeechIntensity;
  selfPlayerId: string;
  alivePlayers: AIPublicPlayer[];
  speechHistory: Speech[];
  discussionHistory: Discussion[];
  voteHistory: Vote[];
}

export interface AIDiscussionInput {
  role: PlayerRole;
  word: string;
  round: number;
  selfPlayerId: string;
  alivePlayers: AIPublicPlayer[];
  speechHistory: Speech[];
  discussionHistory: Discussion[];
  voteHistory: Vote[];
  userMessage: string;
}

export interface AIVoteInput {
  role: PlayerRole;
  word: string;
  round: number;
  selfPlayerId: string;
  alivePlayers: AIPublicPlayer[];
  candidates: AIPublicPlayer[];
  speechHistory: Speech[];
  discussionHistory: Discussion[];
  voteHistory: Vote[];
}

export interface AIAssistInput {
  playerName: string;
  topic: string;
  phase: string;
  context: string;
}

export interface AIHumanLikeSpeechInput {
  selfPlayerId: string;
  topic?: string;
  phase: "speaking" | "questioning";
  alivePlayers: AIPublicPlayer[];
  speechHistory: Speech[];
  voteHistory: Vote[];
}
