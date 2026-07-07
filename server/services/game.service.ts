import type { GameMode, GameResult, GameSession, Player, PublicGameState } from "../../shared/game-types";
import { ABSTAIN_TARGET_ID } from "../../shared/game-types";
import { AIOrchestrator } from "../ai/ai-orchestrator.service";
import { validatePlayerText } from "../ai/ai-output-validator";
import { appConfig } from "../config/app-config";
import {
  addDiscussion,
  addSpeech,
  addVote,
  advanceAfterVoteResolution,
  advanceWhoIsAITurn,
  advanceWhoIsAIVoteTurn,
  canPlayerSpeak,
  checkFreechatEnded,
  createGameSession,
  createWhoIsAISession,
  endFreechat,
  GameRuleError,
  getAlivePlayers,
  getHumanPlayer,
  getNextPendingSpeaker,
  getPlayer,
  getWhoIsAIHumanPlayers,
  moveToDiscussionIfRoundSpeechesComplete,
  moveToVotingIfRoundDiscussionsComplete,
  resolveRoundVotes,
  startWhoIsAIGame
} from "../domain/game-engine";
import { getSpeechIntensity } from "../domain/speech-intensity";
import type { GameRepository } from "../repositories/game.repository";
import type { RoomRepository } from "../repositories/room.repository";
import { serializePublicGame, serializeResult } from "../serializers/public-game.serializer";

const defaultAIReplyDelayMinMs = 900;
const defaultAIReplyDelayMaxMs = 2600;
const backgroundAIJobs = new Set<string>();
const defaultAITypingCharsPerSecondMin = 5;
const defaultAITypingCharsPerSecondMax = 11;
const defaultAITypingDelayMaxMs = 8000;

export class GameService {
  constructor(
    private readonly repository: GameRepository,
    private readonly ai: AIOrchestrator,
    private readonly roomRepository: RoomRepository
  ) {}

  async createPreparingGame(roomCode: string, playerSlots: Array<{ id: string; name: string }>, topic?: string): Promise<PublicGameState> {
    const players: Player[] = playerSlots.map((slot) => ({
      id: slot.id,
      name: slot.name,
      type: "human",
      role: "civilian",
      word: "",
      alive: true
    }));

    const game = createWhoIsAISession(players);
    game.roomCode = roomCode;
    if (topic) game.topic = topic;
    await this.repository.create(game);
    return serializePublicGame(game, playerSlots[0].id);
  }

  async updateGameTopic(gameId: string, topic: string): Promise<void> {
    const game = await this.requireGame(gameId);
    game.topic = topic;
    await this.repository.save(game);
  }

  async updatePlayerName(gameId: string, playerId: string, name: string): Promise<void> {
    const game = await this.requireGame(gameId);
    if (game.status !== "preparing") return;
    const player = game.players.find((p) => p.id === playerId);
    if (!player) return;
    player.name = name;
    await this.repository.save(game);
  }

  async restartGame(gameId: string, hostPlayerId: string): Promise<PublicGameState> {
    const oldGame = await this.requireGame(gameId);
    if (oldGame.mode !== "who_is_ai") {
      throw new GameRuleError("仅谁是 AI 模式支持重开。");
    }
    if (!oldGame.roomCode) {
      throw new GameRuleError("游戏缺少房间信息。");
    }

    const room = await this.roomRepository.get(oldGame.roomCode);
    if (!room) throw new GameRuleError("房间不存在。");
    if (room.hostPlayerId !== hostPlayerId) {
      throw new GameRuleError("只有房主可以重开游戏。");
    }

    // Build player slots from the room
    const playerSlots: Array<{ id: string; name: string }> = room.players.map((p, i) => ({
      id: p.id,
      name: p.name
    }));
    // Add AI slots
    const aiCount = oldGame.players.filter(p => p.type === "ai" || p.id.includes("_ai")).length;
    for (let i = 0; i < aiCount; i += 1) {
      const suffix = i === 0 ? "ai" : `ai${i + 1}`;
      playerSlots.push({ id: `room_${oldGame.roomCode}_${suffix}`, name: "神秘玩家" });
    }

    // Generate new topic
    let topic = room.topic;
    try {
      topic = await this.generateTopic();
      room.topic = topic;
    } catch { /* keep old topic */ }

    const newGame = await this.createPreparingGame(oldGame.roomCode, playerSlots, topic);

    room.gameId = newGame.gameId;
    room.updatedAt = new Date().toISOString();
    await this.roomRepository.save(room);

    return newGame;
  }

  async generateAssist(gameId: string, playerId: string): Promise<string> {
    const game = await this.requireGame(gameId);
    const player = getPlayer(game, playerId);
    if (!player || player.type !== "human") {
      throw new GameRuleError("只有真人玩家可以使用嘴替。");
    }
    // Build the context: recent speeches, topic, phase
    const recentSpeechContents = game.speeches.slice(-8).map(s => s.content);
    const topic = game.topic ? `话题是"${game.topic}"。` : "";
    const phase = game.status === "freechat" ? "自由讨论中" : "轮流发言中";
    const context = recentSpeechContents.length > 0
      ? `最近大家说: ${recentSpeechContents.join(" | ")}`
      : "还没有人说话";

    const suggestion = await this.ai.generateAssist({
      playerName: player.name,
      topic,
      phase,
      context
    });
    return suggestion.slice(0, 90);
  }

  async generateTopic(): Promise<string> {
    try {
      const topic = await this.ai.generateTopic();
      const cleaned = topic.replace(/["""]/g, "").trim().slice(0, 40);
      return cleaned || "如果周末只剩半天，你会怎么安排？";
    } catch {
      return "如果周末只剩半天，你会怎么安排？";
    }
  }

  async startGame(gameId: string, hostPlayerId: string): Promise<PublicGameState> {
    const game = await this.requireGame(gameId);
    if (game.mode !== "who_is_ai") {
      throw new GameRuleError("只有谁是 AI 模式需要房主开始。");
    }

    const room = game.roomCode ? await this.roomRepository.get(game.roomCode) : null;
    if (!room) throw new GameRuleError("房间不存在。");
    if (room.hostPlayerId !== hostPlayerId) {
      throw new GameRuleError("只有房主可以开始游戏。");
    }
    const minHumans = 2;
    if (room.players.length < minHumans) {
      throw new GameRuleError(`至少需要 ${minHumans} 名真人玩家。`);
    }
    if (room.players.length < room.maxHumans) {
      throw new GameRuleError(`还需要 ${room.maxHumans - room.players.length} 名真人玩家加入。`);
    }

    syncRoomPlayersIntoPreparingGame(game, room.players.map((p) => ({ id: p.id, name: p.name })));
    startWhoIsAIGame(game);
    this.startFreechatScheduler(game);
    await this.repository.save(game);
    return serializePublicGame(game, hostPlayerId);
  }

  async createGame(mode: GameMode = "undercover", roomCode?: string, hostPlayerId?: string): Promise<PublicGameState> {
    if (mode === "who_is_ai") {
      if (!roomCode || !hostPlayerId) {
        throw new GameRuleError("谁是 AI 模式需要房间码和房主 ID。");
      }

      const room = await this.roomRepository.get(roomCode);
      if (!room) throw new GameRuleError("房间不存在。");
      if (room.hostPlayerId !== hostPlayerId) throw new GameRuleError("只有房主可以开始游戏。");
      if (!room.gameId) {
        const preparingGame = await this.createPreparingGame(roomCode, buildPreparingSlots(roomCode, room.players));
        room.gameId = preparingGame.gameId;
        await this.roomRepository.save(room);
        return preparingGame;
      }

      const existingGame = await this.repository.get(room.gameId);
      if (existingGame?.status === "preparing") {
        return serializePublicGame(existingGame, hostPlayerId);
      }

      return this.startGame(room.gameId, hostPlayerId);
    }

    const game = createGameSession(mode);
    await this.repository.create(game);
    return serializePublicGame(game);
  }

  async getGame(gameId: string, requestingPlayerId?: string): Promise<PublicGameState> {
    const game = await this.requireGame(gameId);
    if (game.status === "freechat" && checkFreechatEnded(game)) {
      endFreechat(game);
      await this.repository.save(game);
    }
    return serializePublicGame(game, requestingPlayerId);
  }

  async submitSpeech(gameId: string, playerId: string, content: string, requestingPlayerId?: string): Promise<PublicGameState> {
    const game = await this.requireGame(gameId);
    ensureSamePlayer(playerId, requestingPlayerId);
    const player = getPlayer(game, playerId);
    if (player.type !== "human") {
      throw new GameRuleError("只能提交真人玩家发言。");
    }

    const forbiddenWords = game.mode === "who_is_ai" ? [] : [game.civilianWord, game.undercoverWord];
    const error = validatePlayerText(content, forbiddenWords, getSpeechIntensity(game.round));
    if (error) throw new GameRuleError(error);

    addSpeech(game, playerId, content);

    if (game.mode === "who_is_ai") {
      if (game.status === "freechat") {
        // Free-chat: no turn advancement, just save and return
        await this.repository.save(game);
        return serializePublicGame(game, requestingPlayerId);
      }
      advanceWhoIsAITurn(game);
      await this.autoAdvanceWhoIsAI(game);
      await this.repository.save(game);
      return serializePublicGame(game, requestingPlayerId);
    }

    await this.repository.save(game);
    this.scheduleUndercoverAIReplies(game.id, "speech", content);
    return serializePublicGame(game, requestingPlayerId);
  }

  async submitDiscussion(gameId: string, playerId: string, content: string, requestingPlayerId?: string): Promise<PublicGameState> {
    const game = await this.requireGame(gameId);
    ensureSamePlayer(playerId, requestingPlayerId);
    if (game.mode === "who_is_ai") {
      throw new GameRuleError("谁是 AI 模式没有传统讨论阶段。");
    }

    const player = getPlayer(game, playerId);
    if (player.type !== "human") {
      throw new GameRuleError("只能提交真人玩家讨论。");
    }

    const error = validatePlayerText(content, [game.civilianWord, game.undercoverWord]);
    if (error) throw new GameRuleError(error);

    addDiscussion(game, playerId, content);

    await this.repository.save(game);
    this.scheduleUndercoverAIReplies(game.id, "discussion", content);
    return serializePublicGame(game, requestingPlayerId);
  }

  async submitVote(gameId: string, voterId: string, targetId: string, requestingPlayerId?: string): Promise<PublicGameState> {
    const game = await this.requireGame(gameId);
    ensureSamePlayer(voterId, requestingPlayerId);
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
        await this.addHiddenAIVote(game);
      }

      advanceWhoIsAIVoteTurn(game);

      if (game.status === "freechat") {
        this.startFreechatScheduler(game);
      } else if (game.status === "speaking") {
        await this.autoAdvanceWhoIsAI(game);
      }

      await this.repository.save(game);
      return serializePublicGame(game, requestingPlayerId);
    }

    const pendingVoters = getPendingAIPlayers(game, "vote");
    if (pendingVoters.length > 0) {
      const voteResults = await Promise.all(
        pendingVoters.map(async (aiPlayer) => ({
          aiPlayer,
          targetId: await withAIVoteDelay(
            this.ai.generateVote(game, aiPlayer),
            { game, player: aiPlayer, action: "vote" }
          )
        }))
      );
      for (const { aiPlayer, targetId } of voteResults) {
        logAIEvent("vote_added", { game, player: aiPlayer, action: "vote", targetId });
        addVote(game, aiPlayer.id, targetId);
      }
    }

    resolveRoundVotes(game);
    advanceAfterVoteResolution(game);
    await this.autoCompleteIfHumanEliminated(game);
    await this.repository.save(game);
    return serializePublicGame(game, requestingPlayerId);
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
    if (game.players.length === 0) {
      throw new GameRuleError("游戏没有玩家。");
    }
    return game;
  }

  private async addHiddenAIVote(game: GameSession): Promise<void> {
    const aiPlayers = game.players.filter(p => p.type === "ai" && p.alive &&
      !game.votes.some(v => v.round === game.round && v.voterId === p.id));

    if (aiPlayers.length === 0) return;

    // Each AI votes independently in parallel
    const results = await Promise.all(
      aiPlayers.map(async (aiPlayer) => {
        try {
          const targetId = await withAIVoteDelay(
            this.ai.generateVote(game, aiPlayer),
            { game, player: aiPlayer, action: "hidden_vote" }
          );
          return { aiPlayer, targetId };
        } catch {
          logAIEvent("vote_failed", { game, player: aiPlayer, action: "hidden_vote" });
          return { aiPlayer, targetId: ABSTAIN_TARGET_ID };
        }
      })
    );

    for (const { aiPlayer, targetId } of results) {
      if (targetId === ABSTAIN_TARGET_ID) {
        logAIEvent("vote_added", { game, player: aiPlayer, action: "hidden_vote", targetId });
        addVote(game, aiPlayer.id, targetId);
        continue;
      }

      // During tiebreak, AI vote must be restricted to tie candidates
      const candidatePool = game._tiebreakRetry && game._tiebreakCandidates
        ? getAlivePlayers(game).filter(p => game._tiebreakCandidates!.includes(p.id))
        : getAlivePlayers(game);
      const validTarget = candidatePool.find(
        (p) => p.id === targetId && p.id !== aiPlayer.id
      );
      if (validTarget) {
        logAIEvent("vote_added", { game, player: aiPlayer, action: "hidden_vote", targetId: validTarget.id });
        addVote(game, aiPlayer.id, validTarget.id);
      } else {
        logAIEvent("vote_fallback", { game, player: aiPlayer, action: "hidden_vote", targetId: ABSTAIN_TARGET_ID });
        addVote(game, aiPlayer.id, ABSTAIN_TARGET_ID);
      }
    }
  }

  // Free-chat AI scheduler: AI players speak autonomously during freechat
  private startFreechatScheduler(game: GameSession): void {
    if (game.mode !== "who_is_ai" || game.status !== "freechat") return;

    const aiPlayers = game.players.filter(p => p.type === "ai" && p.alive);
    if (aiPlayers.length === 0) return;

    // Check every 2 seconds if any AI should speak
    const interval = setInterval(async () => {
      if (game.status !== "freechat") {
        clearInterval(interval);
        return;
      }
      // End freechat if time's up
      if (checkFreechatEnded(game)) {
        endFreechat(game);
        await this.repository.save(game);
        clearInterval(interval);
        return;
      }

      for (const ai of aiPlayers) {
        if (!ai.alive || !canPlayerSpeak(game, ai.id)) continue;
        // ~35% per check → each AI speaks ~every 9s on average
        if (Math.random() > 0.35) continue;

        try {
          const speech = await this.ai.generateHumanLikeSpeech(game, ai);
          addSpeech(game, ai.id, speech);
          await this.repository.save(game);
        } catch { /* skip this round, try next time */ }
      }
    }, 2000);

    // Safety: max check count to prevent infinite loop
    const maxChecks = 180; // 180 * 2s = 6 min
    let checkCount = 0;
    const safetyInterval = setInterval(() => {
      checkCount += 1;
      if (checkCount >= maxChecks) {
        clearInterval(interval);
        clearInterval(safetyInterval);
      }
    }, 3000);
  }

  private async autoAdvanceWhoIsAI(game: GameSession): Promise<void> {
    while (game.mode === "who_is_ai" && (game.status === "speaking" || game.status === "questioning")) {
      const current = game.currentTurnPlayerId ? getPlayer(game, game.currentTurnPlayerId) : getNextPendingSpeaker(game);
      if (!current || current.type !== "ai") return;

      // Find all pending AI players who haven't spoken this round (in player order)
      const allPendingAIs = getAlivePlayers(game)
        .filter(p => p.type === "ai" && !game.speeches.some(
          s => s.round === game.round && s.playerId === p.id
        ));

      if (allPendingAIs.length === 0) return;

      // Generate all AI speeches in parallel — each AI is an independent player
      const results = await Promise.all(
        allPendingAIs.map(async (aiPlayer) => ({
          aiPlayer,
          speech: await withAIReplyDelay(
            this.ai.generateHumanLikeSpeech(game, aiPlayer),
            { game, player: aiPlayer, action: "human_like_speech" }
          )
        }))
      );

      // Add speeches in player order to maintain turn sequence
      const usedTexts = game.speeches.map((speech) => speech.content);
      for (const { aiPlayer, speech } of results) {
        const distinctSpeech = await ensureDistinctAIReply(
          speech,
          usedTexts,
          () => withAIReplyDelay(this.ai.generateHumanLikeSpeech(game, aiPlayer), { game, player: aiPlayer, action: "human_like_speech_retry" }),
          { game, player: aiPlayer, action: "human_like_speech" }
        );
        usedTexts.push(distinctSpeech);
        addSpeech(game, aiPlayer.id, distinctSpeech);
        advanceWhoIsAITurn(game);
      }
    }
  }

  private scheduleUndercoverAIReplies(gameId: string, action: "speech" | "discussion", userMessage: string): void {
    const jobKey = `${gameId}:${action}`;
    if (backgroundAIJobs.has(jobKey)) return;

    backgroundAIJobs.add(jobKey);
    void this.runUndercoverAIReplies(gameId, action, userMessage)
      .catch((error) => {
        console.error(`[AI][background_failed] game=${gameId} action=${action}`, error);
      })
      .finally(() => {
        backgroundAIJobs.delete(jobKey);
      });
  }

  private async runUndercoverAIReplies(gameId: string, action: "speech" | "discussion", userMessage: string): Promise<void> {
    while (true) {
      const game = await this.requireGame(gameId);
      if (game.mode !== "undercover") return;

      if (action === "speech") {
        if (game.status !== "speaking") return;
        const aiPlayer = getPendingAIPlayers(game, "speech")[0];
        if (!aiPlayer) {
          moveToDiscussionIfRoundSpeechesComplete(game);
          await this.repository.save(game);
          return;
        }

        const usedTexts = game.speeches.map((speech) => speech.content);
        const speech = await withAIReplyDelay(this.ai.generateSpeech(game, aiPlayer), { game, player: aiPlayer, action: "speech" });
        const distinctSpeech = await ensureDistinctAIReply(
          speech,
          usedTexts,
          () => withAIReplyDelay(this.ai.generateSpeech(game, aiPlayer), { game, player: aiPlayer, action: "speech_retry" }),
          { game, player: aiPlayer, action: "speech" }
        );
        addSpeech(game, aiPlayer.id, distinctSpeech);
        moveToDiscussionIfRoundSpeechesComplete(game);
        await this.repository.save(game);
        continue;
      }

      if (game.status !== "discussion") return;
      const aiPlayer = getPendingAIPlayers(game, "discussion")[0];
      if (!aiPlayer) {
        moveToVotingIfRoundDiscussionsComplete(game);
        await this.repository.save(game);
        return;
      }

      const usedTexts = [...game.speeches, ...game.discussions].map((item) => item.content);
      const discussion = await withAIReplyDelay(this.ai.generateDiscussion(game, aiPlayer, userMessage), { game, player: aiPlayer, action: "discussion" });
      const distinctDiscussion = await ensureDistinctAIReply(
        discussion,
        usedTexts,
        () => withAIReplyDelay(this.ai.generateDiscussion(game, aiPlayer, userMessage), { game, player: aiPlayer, action: "discussion_retry" }),
        { game, player: aiPlayer, action: "discussion" }
      );
      addDiscussion(game, aiPlayer.id, distinctDiscussion);
      moveToVotingIfRoundDiscussionsComplete(game);
      await this.repository.save(game);
    }
  }

  private async autoCompleteIfHumanEliminated(game: GameSession): Promise<void> {
    const human = getHumanPlayer(game);
    while (game.status !== "ended" && !human.alive) {
      if (game.status === "speaking") {
        for (const aiPlayer of getPendingAIPlayers(game, "speech")) {
          const aiSpeech = await withAIReplyDelay(this.ai.generateSpeech(game, aiPlayer), { game, player: aiPlayer, action: "auto_speech" });
          const usedTexts = game.speeches.map((speech) => speech.content);
          addSpeech(game, aiPlayer.id, await ensureDistinctAIReply(
            aiSpeech,
            usedTexts,
            () => withAIReplyDelay(this.ai.generateSpeech(game, aiPlayer), { game, player: aiPlayer, action: "auto_speech_retry" }),
            { game, player: aiPlayer, action: "auto_speech" }
          ));
        }
        moveToDiscussionIfRoundSpeechesComplete(game);
      }

      if (game.status === "discussion") {
        for (const aiPlayer of getPendingAIPlayers(game, "discussion")) {
          const aiDiscussion = await withAIReplyDelay(this.ai.generateDiscussion(game, aiPlayer, "我已出局，剩下你们继续判断。"), { game, player: aiPlayer, action: "auto_discussion" });
          const usedTexts = [...game.speeches, ...game.discussions].map((item) => item.content);
          addDiscussion(game, aiPlayer.id, await ensureDistinctAIReply(
            aiDiscussion,
            usedTexts,
            () => withAIReplyDelay(this.ai.generateDiscussion(game, aiPlayer, "我已出局，剩下你们继续判断。"), { game, player: aiPlayer, action: "auto_discussion_retry" }),
            { game, player: aiPlayer, action: "auto_discussion" }
          ));
        }
        moveToVotingIfRoundDiscussionsComplete(game);
      }

      if (game.status === "voting") {
        for (const aiPlayer of getPendingAIPlayers(game, "vote")) {
          const aiTargetId = await withAIVoteDelay(this.ai.generateVote(game, aiPlayer), { game, player: aiPlayer, action: "auto_vote" });
          logAIEvent("vote_added", { game, player: aiPlayer, action: "auto_vote", targetId: aiTargetId });
          addVote(game, aiPlayer.id, aiTargetId);
        }
        resolveRoundVotes(game);
        advanceAfterVoteResolution(game);
      }
    }
  }
}

type PendingAction = "speech" | "discussion" | "vote";

function syncRoomPlayersIntoPreparingGame(game: GameSession, roomPlayers: Array<{ id: string; name: string }>): void {
  for (const roomPlayer of roomPlayers) {
    const target = game.players.find(p => p.id === roomPlayer.id);
    if (target) {
      target.name = roomPlayer.name;
      target.type = "human";
    }
  }
}

function buildPreparingSlots(roomCode: string, roomPlayers: Array<{ id: string; name: string }>): Array<{ id: string; name: string }> {
  const slots: Array<{ id: string; name: string }> = [];
  // Human slots
  for (let i = 0; i < 4; i += 1) {
    slots.push(roomPlayers[i] ?? { id: `room_${roomCode}_p${i + 1}`, name: `玩家 ${i + 1}` });
  }
  // AI slot
  slots.push({ id: `room_${roomCode}_ai`, name: "隐藏玩家" });
  return slots;
}

function ensureSamePlayer(actionPlayerId: string, requestingPlayerId?: string): void {
  if (requestingPlayerId && actionPlayerId !== requestingPlayerId) {
    throw new GameRuleError("不能代替其他玩家操作。");
  }
}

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

async function withAIReplyDelay(result: Promise<string>, context: AILogContext): Promise<string> {
  const value = await measureAIResult(result, context);
  const thinkDelayMs = randomAIReplyDelayMs();
  const contentLength = countTypingChars(value);
  const typingDelayMs = randomAITypingDelayMs(contentLength);
  const delayMs = thinkDelayMs + typingDelayMs;
  logAIEvent("reply_wait", { ...context, delayMs, thinkDelayMs, typingDelayMs, contentLength });
  await wait(delayMs);
  return value;
}

async function withAIVoteDelay<T>(result: Promise<T>, context: AILogContext): Promise<T> {
  const delayMs = randomAIVoteDelayMs();
  logAIEvent("vote_wait", { ...context, delayMs });
  const [value] = await Promise.all([measureAIResult(result, context), wait(delayMs)]);
  return value;
}

function randomAIReplyDelayMs(): number {
  const min = readDelayConfig(appConfig.delay.replyMinMs, defaultAIReplyDelayMinMs);
  const max = readDelayConfig(appConfig.delay.replyMaxMs, defaultAIReplyDelayMaxMs);
  const lower = Math.max(0, Math.min(min, max));
  const upper = Math.max(lower, Math.max(min, max));

  return Math.round(lower + Math.random() * (upper - lower));
}

function randomAIVoteDelayMs(): number {
  const min = readDelayConfig(appConfig.delay.voteMinMs, 700);
  const max = readDelayConfig(appConfig.delay.voteMaxMs, 1800);
  const lower = Math.max(0, Math.min(min, max));
  const upper = Math.max(lower, Math.max(min, max));

  return Math.round(lower + Math.random() * (upper - lower));
}

function randomAITypingDelayMs(contentLength: number): number {
  const minSpeed = readDelayConfig(appConfig.delay.typingCharsPerSecondMin, defaultAITypingCharsPerSecondMin);
  const maxSpeed = readDelayConfig(appConfig.delay.typingCharsPerSecondMax, defaultAITypingCharsPerSecondMax);
  const maxDelay = readDelayConfig(appConfig.delay.typingDelayMaxMs, defaultAITypingDelayMaxMs);
  const lower = Math.max(1, Math.min(minSpeed, maxSpeed));
  const upper = Math.max(lower, Math.max(minSpeed, maxSpeed));
  const speed = lower + Math.random() * (upper - lower);
  const naturalPauseMs = Math.round(120 + Math.random() * 480);
  const typingMs = Math.round((Math.max(0, contentLength) / speed) * 1000 + naturalPauseMs);

  return Math.min(Math.max(0, maxDelay), typingMs);
}

function countTypingChars(content: string): number {
  return Array.from(content.replace(/\s+/g, "")).length;
}

function readDelayConfig(value: number, fallback: number): number {
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function ensureDistinctAIReply(
  content: string,
  usedTexts: string[],
  regenerate: () => Promise<string>,
  context: AILogContext
): Promise<string> {
  let candidate = content;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (!usedTexts.some((text) => isSimilarReply(text, candidate))) {
      if (attempt > 0) {
        logAIEvent("reply_retry_resolved", { ...context, attempt });
      }
      return candidate;
    }
    logAIEvent("reply_similar_retry", { ...context, attempt: attempt + 1 });
    candidate = await regenerate();
  }

  logAIEvent("reply_retry_exhausted", context);
  return candidate;
}

function isSimilarReply(a: string, b: string): boolean {
  const left = normalizeReply(a);
  const right = normalizeReply(b);
  if (!left || !right) return false;
  if (left === right) return true;
  if (left.length < 6 || right.length < 6) return false;

  return overlapRatio(left, right) >= 0.78;
}

function normalizeReply(content: string): string {
  return content.replace(/[，。！？、,.!?\s"“”‘’]/g, "").trim();
}

function overlapRatio(a: string, b: string): number {
  const shorter = a.length <= b.length ? a : b;
  const longer = a.length > b.length ? a : b;
  let overlap = 0;

  for (const char of shorter) {
    if (longer.includes(char)) overlap += 1;
  }

  return overlap / shorter.length;
}

interface AILogContext {
  game: GameSession;
  player: Player;
  action: string;
  delayMs?: number;
  thinkDelayMs?: number;
  typingDelayMs?: number;
  contentLength?: number;
  durationMs?: number;
  attempt?: number;
  targetId?: string;
}

async function measureAIResult<T>(result: Promise<T>, context: AILogContext): Promise<T> {
  const startedAt = Date.now();
  logAIEvent("request_start", context);
  try {
    const value = await result;
    logAIEvent("request_done", { ...context, durationMs: Date.now() - startedAt });
    return value;
  } catch (error) {
    logAIEvent("request_error", {
      ...context,
      durationMs: Date.now() - startedAt,
      targetId: error instanceof Error ? error.message : String(error)
    });
    throw error;
  }
}

function logAIEvent(event: string, context: AILogContext): void {
  const parts = [
    `event=${event}`,
    `game=${context.game.id}`,
    `mode=${context.game.mode}`,
    `round=${context.game.round}`,
    `status=${context.game.status}`,
    `action=${context.action}`,
    `player=${context.player.id}`,
    `name=${context.player.name}`,
    `role=${context.player.role}`,
    context.delayMs === undefined ? "" : `delayMs=${context.delayMs}`,
    context.thinkDelayMs === undefined ? "" : `thinkDelayMs=${context.thinkDelayMs}`,
    context.typingDelayMs === undefined ? "" : `typingDelayMs=${context.typingDelayMs}`,
    context.contentLength === undefined ? "" : `contentLength=${context.contentLength}`,
    context.durationMs === undefined ? "" : `durationMs=${context.durationMs}`,
    context.attempt === undefined ? "" : `attempt=${context.attempt}`,
    context.targetId === undefined ? "" : `target=${context.targetId}`
  ].filter(Boolean);

  console.log(`[AI][${event}] ${parts.join(" ")}`);
}
