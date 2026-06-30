import type { GameMode, GameResult, GameSession, Player, PublicGameState } from "../../shared/game-types";
import { AIOrchestrator } from "../ai/ai-orchestrator.service";
import { validatePlayerText } from "../ai/ai-output-validator";
import {
  addDiscussion,
  addSpeech,
  addVote,
  advanceAfterVoteResolution,
  advanceWhoIsAITurn,
  advanceWhoIsAIVoteTurn,
  createGameSession,
  GameRuleError,
  getAlivePlayers,
  getHumanPlayer,
  getNextPendingSpeaker,
  getPlayer,
  getWhoIsAIHumanPlayers,
  moveToDiscussionIfRoundSpeechesComplete,
  moveToVotingIfRoundDiscussionsComplete,
  resolveRoundVotes
} from "../domain/game-engine";
import { getSpeechIntensity } from "../domain/speech-intensity";
import type { GameRepository } from "../repositories/game.repository";
import { serializePublicGame, serializeResult } from "../serializers/public-game.serializer";

export class GameService {
  constructor(
    private readonly repository: GameRepository,
    private readonly ai: AIOrchestrator
  ) {}

  async createGame(mode: GameMode = "undercover"): Promise<PublicGameState> {
    const game = createGameSession(mode);
    await this.repository.create(game);
    await this.autoAdvanceWhoIsAI(game);
    await this.repository.save(game);
    return serializePublicGame(game);
  }

  async getGame(gameId: string): Promise<PublicGameState> {
    const game = await this.requireGame(gameId);
    return serializePublicGame(game);
  }

  async submitSpeech(gameId: string, playerId: string, content: string): Promise<PublicGameState> {
    const game = await this.requireGame(gameId);
    const player = getPlayer(game, playerId);
    if (player.type !== "human") {
      throw new GameRuleError("只能提交真人玩家发言。");
    }

    const error = validatePlayerText(content, [game.civilianWord, game.undercoverWord], getSpeechIntensity(game.round));
    if (error) throw new GameRuleError(error);

    addSpeech(game, playerId, content);

    if (game.mode === "who_is_ai") {
      advanceWhoIsAITurn(game);
      await this.autoAdvanceWhoIsAI(game);
      await this.repository.save(game);
      return serializePublicGame(game);
    }

    for (const aiPlayer of getPendingAIPlayers(game, "speech")) {
      const aiSpeech = await this.ai.generateSpeech(game, aiPlayer);
      addSpeech(game, aiPlayer.id, aiSpeech);
    }

    moveToDiscussionIfRoundSpeechesComplete(game);
    await this.repository.save(game);
    return serializePublicGame(game);
  }

  async submitDiscussion(gameId: string, playerId: string, content: string): Promise<PublicGameState> {
    const game = await this.requireGame(gameId);
    if (game.mode === "who_is_ai") {
      throw new GameRuleError("谁是 AI 模式没有讨论阶段。");
    }

    const player = getPlayer(game, playerId);
    if (player.type !== "human") {
      throw new GameRuleError("只能提交真人玩家讨论。");
    }

    const error = validatePlayerText(content, [game.civilianWord, game.undercoverWord]);
    if (error) throw new GameRuleError(error);

    addDiscussion(game, playerId, content);

    for (const aiPlayer of getPendingAIPlayers(game, "discussion")) {
      const aiDiscussion = await this.ai.generateDiscussion(game, aiPlayer, content);
      addDiscussion(game, aiPlayer.id, aiDiscussion);
    }

    moveToVotingIfRoundDiscussionsComplete(game);
    await this.repository.save(game);
    return serializePublicGame(game);
  }

  async submitVote(gameId: string, voterId: string, targetId: string): Promise<PublicGameState> {
    const game = await this.requireGame(gameId);
    const voter = getPlayer(game, voterId);
    if (voter.type !== "human") {
      throw new GameRuleError("只能提交真人玩家投票。");
    }

    addVote(game, voterId, targetId);

    if (game.mode === "who_is_ai") {
      const humanPlayers = getWhoIsAIHumanPlayers(game);
      const allHumansVoted = humanPlayers.every((p) =>
        game.votes.some((v) => v.round === game.round && v.voterId === p.id)
      );

      if (allHumansVoted) {
        const aiPlayer = game.players.find((p) => p.id === game.aiPlayerId);
        if (aiPlayer) {
          try {
            const aiTargetId = await this.ai.generateVote(game, aiPlayer);
            const validTarget = getAlivePlayers(game).find((p) => p.id === aiTargetId && p.id !== aiPlayer.id);
            if (validTarget) {
              addVote(game, aiPlayer.id, validTarget.id);
            }
          } catch {
            const fallbackTarget = getAlivePlayers(game).find((p) => p.id !== aiPlayer.id);
            if (fallbackTarget) {
              addVote(game, aiPlayer.id, fallbackTarget.id);
            }
          }
        }
      }

      advanceWhoIsAIVoteTurn(game);
      await this.repository.save(game);
      return serializePublicGame(game);
    }

    for (const aiPlayer of getPendingAIPlayers(game, "vote")) {
      const aiTargetId = await this.ai.generateVote(game, aiPlayer);
      addVote(game, aiPlayer.id, aiTargetId);
    }

    resolveRoundVotes(game);
    advanceAfterVoteResolution(game);
    await this.autoCompleteIfHumanEliminated(game);
    await this.repository.save(game);
    return serializePublicGame(game);
  }

  async getResult(gameId: string): Promise<GameResult> {
    const game = await this.requireGame(gameId);
    return serializeResult(game);
  }

  private async requireGame(gameId: string): Promise<GameSession> {
    const game = await this.repository.get(gameId);
    if (!game) {
      throw new GameRuleError("游戏不存在。");
    }

    getHumanPlayer(game);
    return game;
  }

  private async autoAdvanceWhoIsAI(game: GameSession): Promise<void> {
    while (game.mode === "who_is_ai" && game.status === "speaking") {
      const current = game.currentTurnPlayerId ? getPlayer(game, game.currentTurnPlayerId) : getNextPendingSpeaker(game);
      if (!current || current.type !== "ai") return;

      const aiSpeech = await this.ai.generateHumanLikeSpeech(game, current);
      addSpeech(game, current.id, aiSpeech);
      advanceWhoIsAITurn(game);
    }
  }

  private async autoCompleteIfHumanEliminated(game: GameSession): Promise<void> {
    const human = getHumanPlayer(game);
    while (game.status !== "ended" && !human.alive) {
      if (game.status === "speaking") {
        for (const aiPlayer of getPendingAIPlayers(game, "speech")) {
          const aiSpeech = await this.ai.generateSpeech(game, aiPlayer);
          addSpeech(game, aiPlayer.id, aiSpeech);
        }
        moveToDiscussionIfRoundSpeechesComplete(game);
      }

      if (game.status === "discussion") {
        for (const aiPlayer of getPendingAIPlayers(game, "discussion")) {
          const aiDiscussion = await this.ai.generateDiscussion(game, aiPlayer, "我已出局，剩下你们继续判断。");
          addDiscussion(game, aiPlayer.id, aiDiscussion);
        }
        moveToVotingIfRoundDiscussionsComplete(game);
      }

      if (game.status === "voting") {
        for (const aiPlayer of getPendingAIPlayers(game, "vote")) {
          const aiTargetId = await this.ai.generateVote(game, aiPlayer);
          addVote(game, aiPlayer.id, aiTargetId);
        }
        resolveRoundVotes(game);
        advanceAfterVoteResolution(game);
      }
    }
  }
}

type PendingAction = "speech" | "discussion" | "vote";

function getPendingAIPlayers(game: GameSession, action: PendingAction): Player[] {
  const aliveAIPlayers = getAlivePlayers(game).filter((player) => player.type === "ai");
  const pending = aliveAIPlayers.filter((player) => {
    if (action === "speech") {
      return !game.speeches.some((speech) => speech.round === game.round && speech.playerId === player.id);
    }

    if (action === "discussion") {
      return !game.discussions.some((discussion) => discussion.round === game.round && discussion.playerId === player.id);
    }

    return !game.votes.some((vote) => vote.round === game.round && vote.voterId === player.id);
  });

  return shufflePlayers(pending);
}

export function shufflePlayers<T>(players: T[], random: () => number = Math.random): T[] {
  const result = [...players];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}
