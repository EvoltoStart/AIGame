import type { Discussion, GameSession, Player, Speech, SpeechIntensity } from "../../shared/game-types";
import { getSpeechIntensity } from "../domain/speech-intensity";
import { cleanAIText, validatePlayerText } from "./ai-output-validator";
import type { AIPublicPlayer } from "./ai-types";
import type { AIProvider } from "./ai-provider";

export class AIOrchestrator {
  constructor(private readonly provider: AIProvider) {}

  async generateTopic(): Promise<string> {
    if (!this.provider.generateTopic) {
      return "如果周末只剩半天，你会怎么安排？";
    }
    return this.provider.generateTopic();
  }

  async generateSpeech(game: GameSession, aiPlayer: Player): Promise<string> {
    const input = {
      role: aiPlayer.role,
      word: aiPlayer.word,
      round: game.round,
      intensity: getSpeechIntensity(game.round),
      selfPlayerId: aiPlayer.id,
      alivePlayers: toPublicAlivePlayers(game),
      speechHistory: game.speeches,
      discussionHistory: game.discussions,
      voteHistory: game.votes
    };

    return this.withTextRetry(
      () => this.provider.generateSpeech(input),
      [game.civilianWord, game.undercoverWord],
      input.intensity,
      getRecentTextContents(game.speeches, game.round)
    );
  }

  async generateDiscussion(game: GameSession, aiPlayer: Player, userMessage: string): Promise<string> {
    const input = {
      role: aiPlayer.role,
      word: aiPlayer.word,
      round: game.round,
      selfPlayerId: aiPlayer.id,
      alivePlayers: toPublicAlivePlayers(game),
      speechHistory: game.speeches,
      discussionHistory: game.discussions,
      voteHistory: game.votes,
      userMessage
    };

    return this.withTextRetry(
      () => this.provider.generateDiscussion(input),
      [game.civilianWord, game.undercoverWord],
      undefined,
      getRecentTextContents([...game.speeches, ...game.discussions], game.round)
    );
  }

  async generateVote(game: GameSession, aiPlayer: Player): Promise<string> {
    const candidates = toPublicAlivePlayers(game).filter((player) => player.id !== aiPlayer.id);
    const input = {
      role: aiPlayer.role,
      word: aiPlayer.word,
      round: game.round,
      selfPlayerId: aiPlayer.id,
      alivePlayers: toPublicAlivePlayers(game),
      candidates,
      speechHistory: game.speeches,
      discussionHistory: game.discussions,
      voteHistory: game.votes
    };

    const result = await this.safeGenerateVote(input);
    if (candidates.some((candidate) => candidate.id === result)) {
      return result;
    }

    return pickRandomCandidate(candidates)?.id ?? "";
  }

  async generateHumanLikeSpeech(game: GameSession, aiPlayer: Player): Promise<string> {
    const input = {
      selfPlayerId: aiPlayer.id,
      topic: game.topic,
      phase: game.status === "questioning" ? "questioning" as const : "speaking" as const,
      alivePlayers: toPublicAlivePlayers(game),
      speechHistory: game.speeches,
      voteHistory: game.votes
    };

    return this.withTextRetry(
      () => {
        if (!this.provider.generateHumanLikeSpeech) {
          throw new Error("AI provider does not support human-like speech generation.");
        }
        return this.provider.generateHumanLikeSpeech(input);
      },
      [],
      undefined,
      getRecentTextContents(game.speeches, game.round)
    );
  }

  private async withTextRetry(
    generate: () => Promise<string>,
    forbiddenWords: string[],
    intensity: SpeechIntensity | undefined,
    recentContents: string[]
  ): Promise<string> {
    let lastContent: string | null = null;

    for (let attempt = 0; attempt < 4; attempt += 1) {
      const content = await safeGenerateText(generate);
      if (!content) continue;
      lastContent = content;

      const error = validatePlayerText(content, forbiddenWords, intensity, recentContents);
      if (!error) return content;
    }

    if (lastContent) {
      return lastContent;
    }

    throw new Error("AI 没有返回可用回复。");
  }

  private async safeGenerateVote(input: Parameters<AIProvider["generateVote"]>[0]): Promise<string> {
    try {
      return (await this.provider.generateVote(input)).trim();
    } catch (error) {
      console.warn(readAIWarning(error));
      return "";
    }
  }
}

function toPublicAlivePlayers(game: GameSession): AIPublicPlayer[] {
  return game.players.filter((player) => player.alive).map(({ id, name, type, alive }) => ({ id, name, type, alive }));
}

function pickRandomCandidate(candidates: AIPublicPlayer[]): AIPublicPlayer | undefined {
  if (candidates.length === 0) return undefined;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function getRecentTextContents(items: Array<Speech | Discussion>, round: number): string[] {
  return items
    .filter((item) => item.round >= round - 1)
    .slice(-10)
    .map((item) => item.content);
}

async function safeGenerateText(generate: () => Promise<string>): Promise<string | null> {
  try {
    return cleanAIText(await generate());
  } catch (error) {
    console.warn(readAIWarning(error));
    return null;
  }
}

function readAIWarning(error: unknown): string {
  if (error instanceof Error) {
    return `AI 生成失败，已使用兜底策略：${error.message}`;
  }

  return "AI 生成失败，已使用兜底策略。";
}
