import type {
  Discussion,
  GameMode,
  GameSession,
  Player,
  PlayerRole,
  RoundResult,
  Speech,
  Vote,
  Winner
} from "../../shared/game-types";
import { wordPairs } from "../data/word-pairs";
import { createId } from "./id";
import { getSpeechIntensity } from "./speech-intensity";

export class GameRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GameRuleError";
  }
}

export function createGameSession(mode: GameMode = "undercover"): GameSession {
  return mode === "who_is_ai" ? createWhoIsAISession() : createUndercoverSession();
}

function createUndercoverSession(): GameSession {
  const now = new Date().toISOString();
  const players = createUndercoverPlayers();
  const pair = pickRandom(wordPairs);
  const undercoverPlayerId = assignRoles(players, pair.civilian, pair.undercover);

  return {
    id: createId("game"),
    mode: "undercover",
    status: "speaking",
    round: 1,
    players,
    civilianWord: pair.civilian,
    undercoverWord: pair.undercover,
    undercoverPlayerId,
    currentTurnPlayerId: "human_1",
    speeches: [],
    discussions: [],
    votes: [],
    roundResults: [],
    eliminatedPlayerIds: [],
    createdAt: now,
    updatedAt: now
  };
}

function createWhoIsAISession(): GameSession {
  const now = new Date().toISOString();
  const players = createWhoIsAIPlayers();
  const aiPlayer = pickRandom(players);
  aiPlayer.type = "ai";

  return {
    id: createId("game"),
    mode: "who_is_ai",
    status: "speaking",
    round: 1,
    players,
    civilianWord: "找出 AI",
    undercoverWord: "AI 伪装者",
    undercoverPlayerId: "",
    aiPlayerId: aiPlayer.id,
    currentTurnPlayerId: players.find((p) => p.type === "human")?.id ?? players[0].id,
    speeches: [],
    discussions: [],
    votes: [],
    roundResults: [],
    eliminatedPlayerIds: [],
    createdAt: now,
    updatedAt: now
  };
}

export function createUndercoverPlayers(): Player[] {
  return [
    createPlayer("human_1", "你", "human"),
    createPlayer("ai_1", "AI 1", "ai"),
    createPlayer("ai_2", "AI 2", "ai"),
    createPlayer("ai_3", "AI 3", "ai")
  ];
}

export function createWhoIsAIPlayers(): Player[] {
  return [
    createPlayer("p1", "玩家 1", "human"),
    createPlayer("p2", "玩家 2", "human"),
    createPlayer("p3", "玩家 3", "human"),
    createPlayer("p4", "玩家 4", "human")
  ];
}

export function addSpeech(game: GameSession, playerId: string, content: string): Speech {
  if (game.status !== "speaking") {
    throw new GameRuleError("当前不是发言阶段。");
  }

  const player = requireAlivePlayer(game, playerId);
  if (game.mode === "who_is_ai" && game.currentTurnPlayerId !== player.id) {
    throw new GameRuleError(`还没轮到 ${player.name} 发言。`);
  }

  const existing = game.speeches.find((speech) => speech.round === game.round && speech.playerId === player.id);
  if (existing) {
    throw new GameRuleError(`${player.name} 本轮已经发过言。`);
  }

  const speech: Speech = {
    id: createId("speech"),
    round: game.round,
    playerId: player.id,
    content: content.trim(),
    intensity: getSpeechIntensity(game.round),
    createdAt: new Date().toISOString()
  };

  game.speeches.push(speech);
  touch(game);
  return speech;
}

export function addDiscussion(game: GameSession, playerId: string, content: string): Discussion {
  if (game.status !== "discussion") {
    throw new GameRuleError("当前不是讨论阶段。");
  }

  const player = requireAlivePlayer(game, playerId);
  const existing = game.discussions.find(
    (discussion) => discussion.round === game.round && discussion.playerId === player.id
  );
  if (existing) {
    throw new GameRuleError(`${player.name} 本轮已经讨论过。`);
  }

  const discussion: Discussion = {
    id: createId("discussion"),
    round: game.round,
    playerId: player.id,
    content: content.trim(),
    createdAt: new Date().toISOString()
  };

  game.discussions.push(discussion);
  touch(game);
  return discussion;
}

export function addVote(game: GameSession, voterId: string, targetId: string): Vote {
  if (game.status !== "voting") {
    throw new GameRuleError("当前不是投票阶段。");
  }

  const voter = requireAlivePlayer(game, voterId);
  const target = requireAlivePlayer(game, targetId);
  if (voter.id === target.id) {
    throw new GameRuleError("不能投自己。");
  }

  if (game.mode === "who_is_ai" && voter.type === "human" && game.currentVotePlayerId !== voter.id) {
    throw new GameRuleError(`还没轮到 ${voter.name} 投票。`);
  }

  const existing = game.votes.find((vote) => vote.round === game.round && vote.voterId === voter.id);
  if (existing) {
    throw new GameRuleError(`${voter.name} 本轮已经投过票。`);
  }

  const vote: Vote = {
    id: createId("vote"),
    round: game.round,
    voterId: voter.id,
    targetId: target.id,
    createdAt: new Date().toISOString()
  };

  game.votes.push(vote);
  touch(game);
  return vote;
}

export function advanceWhoIsAITurn(game: GameSession): void {
  if (game.mode !== "who_is_ai" || game.status !== "speaking") return;
  const next = getNextPendingSpeaker(game);
  if (next) {
    game.currentTurnPlayerId = next.id;
    touch(game);
    return;
  }

  game.status = "voting";
  game.currentTurnPlayerId = undefined;
  game.currentVotePlayerId = getWhoIsAIHumanPlayers(game)[0]?.id;
  touch(game);
}

export function advanceWhoIsAIVoteTurn(game: GameSession): void {
  if (game.mode !== "who_is_ai" || game.status !== "voting") return;
  const next = getWhoIsAIHumanPlayers(game).find(
    (player) => !game.votes.some((vote) => vote.round === game.round && vote.voterId === player.id)
  );
  if (next) {
    game.currentVotePlayerId = next.id;
    touch(game);
    return;
  }
  resolveWhoIsAIVotes(game);
}

export function moveToDiscussionIfRoundSpeechesComplete(game: GameSession): void {
  if (game.mode === "who_is_ai") {
    advanceWhoIsAITurn(game);
    return;
  }

  if (game.status !== "speaking") return;
  const alivePlayerIds = getAlivePlayers(game).map((player) => player.id);
  const roundSpeakerIds = new Set(
    game.speeches.filter((speech) => speech.round === game.round).map((speech) => speech.playerId)
  );
  if (alivePlayerIds.every((id) => roundSpeakerIds.has(id))) {
    game.status = "discussion";
    touch(game);
  }
}

export function moveToVotingIfRoundDiscussionsComplete(game: GameSession): void {
  if (game.status !== "discussion") return;
  const alivePlayerIds = getAlivePlayers(game).map((player) => player.id);
  const roundDiscussionIds = new Set(
    game.discussions.filter((discussion) => discussion.round === game.round).map((discussion) => discussion.playerId)
  );
  if (alivePlayerIds.every((id) => roundDiscussionIds.has(id))) {
    game.status = "voting";
    touch(game);
  }
}

export function resolveRoundVotes(game: GameSession): RoundResult {
  if (game.status !== "voting") {
    throw new GameRuleError("当前不是投票阶段。");
  }

  const alivePlayers = getAlivePlayers(game);
  const roundVotes = game.votes.filter((vote) => vote.round === game.round);
  const voterIds = new Set(roundVotes.map((vote) => vote.voterId));

  if (!alivePlayers.every((player) => voterIds.has(player.id))) {
    throw new GameRuleError("还有玩家未投票。");
  }

  const voteCounts = countVotes(roundVotes);
  const maxVotes = Math.max(...Object.values(voteCounts));
  const candidates = Object.entries(voteCounts)
    .filter(([, count]) => count === maxVotes)
    .map(([playerId]) => playerId);
  const eliminatedPlayerId = pickRandom(candidates);
  const eliminatedPlayer = getPlayer(game, eliminatedPlayerId);

  eliminatedPlayer.alive = false;
  game.eliminatedPlayerIds.push(eliminatedPlayerId);

  const roundResult: RoundResult = {
    id: createId("round"),
    round: game.round,
    eliminatedPlayerId,
    eliminatedPlayerName: eliminatedPlayer.name,
    voteCounts,
    isTieBroken: candidates.length > 1,
    createdAt: new Date().toISOString()
  };

  game.roundResults.push(roundResult);
  touch(game);
  return roundResult;
}

export function advanceAfterVoteResolution(game: GameSession): Winner | null {
  if (game.mode === "who_is_ai") return game.winner ?? null;

  const winner = checkWinner(game);
  if (winner) {
    game.status = "ended";
    game.winner = winner;
    touch(game);
    return winner;
  }

  game.round += 1;
  game.status = "speaking";
  game.currentTurnPlayerId = getHumanPlayer(game).id;
  touch(game);
  return null;
}

export function resolveWhoIsAIVotes(game: GameSession): RoundResult {
  if (game.status !== "voting") {
    throw new GameRuleError("当前不是投票阶段。");
  }

  const humanPlayers = getWhoIsAIHumanPlayers(game);
  const roundVotes = game.votes.filter((vote) => vote.round === game.round);
  const voterIds = new Set(roundVotes.map((vote) => vote.voterId));
  if (!humanPlayers.every((player) => voterIds.has(player.id))) {
    throw new GameRuleError("还有真人玩家未投票。");
  }

  const aiPlayerId = game.aiPlayerId;
  if (!aiPlayerId) {
    throw new GameRuleError("谁是 AI 模式缺少 AI 玩家标识。");
  }

  const humanVotes = roundVotes.filter((vote) => vote.voterId !== aiPlayerId);
  const voteCounts = countVotes(humanVotes);
  const maxVotes = Math.max(...Object.values(voteCounts));
  const topCandidates = Object.entries(voteCounts)
    .filter(([, count]) => count === maxVotes)
    .map(([playerId]) => playerId);
  const selectedPlayerId = topCandidates.includes(aiPlayerId) ? aiPlayerId : pickRandom(topCandidates);
  const selectedPlayer = getPlayer(game, selectedPlayerId);

  game.status = "ended";
  game.winner = selectedPlayerId === aiPlayerId ? "humans" : "ai";
  game.currentVotePlayerId = undefined;

  const roundResult: RoundResult = {
    id: createId("round"),
    round: game.round,
    eliminatedPlayerId: selectedPlayerId,
    eliminatedPlayerName: selectedPlayer.name,
    voteCounts,
    isTieBroken: topCandidates.length > 1,
    createdAt: new Date().toISOString()
  };

  game.roundResults.push(roundResult);
  touch(game);
  return roundResult;
}

export function checkWinner(game: GameSession): Winner | null {
  if (game.mode === "who_is_ai") return game.winner ?? null;

  const alivePlayers = getAlivePlayers(game);
  const undercover = game.players.find((player) => player.role === "undercover");

  if (!undercover || !undercover.alive) {
    return "civilian";
  }

  if (alivePlayers.length <= 2) {
    return "undercover";
  }

  return null;
}

export function getAlivePlayers(game: GameSession): Player[] {
  return game.players.filter((player) => player.alive);
}

export function getHumanPlayer(game: GameSession): Player {
  const player = game.players.find((item) => item.type === "human");
  if (!player) throw new GameRuleError("缺少真人玩家。");
  return player;
}

export function getPlayer(game: GameSession, playerId: string): Player {
  const player = game.players.find((item) => item.id === playerId);
  if (!player) throw new GameRuleError("玩家不存在。");
  return player;
}

export function getNextPendingSpeaker(game: GameSession): Player | null {
  return game.players.find(
    (player) => player.alive && !game.speeches.some((speech) => speech.round === game.round && speech.playerId === player.id)
  ) ?? null;
}

export function getWhoIsAIHumanPlayers(game: GameSession): Player[] {
  return game.players.filter((player) => player.type === "human");
}

function createPlayer(id: string, name: string, type: Player["type"]): Player {
  return {
    id,
    name,
    type,
    role: "civilian",
    word: "",
    alive: true
  };
}

function assignRoles(players: Player[], civilianWord: string, undercoverWord: string): string {
  const undercoverIndex = Math.floor(Math.random() * players.length);

  players.forEach((player, index) => {
    const role: PlayerRole = index === undercoverIndex ? "undercover" : "civilian";
    player.role = role;
    player.word = role === "undercover" ? undercoverWord : civilianWord;
  });

  return players[undercoverIndex].id;
}

function requireAlivePlayer(game: GameSession, playerId: string): Player {
  const player = getPlayer(game, playerId);
  if (!player.alive) {
    throw new GameRuleError(`${player.name} 已经出局。`);
  }
  return player;
}

function countVotes(votes: Vote[]): Record<string, number> {
  const voteCounts: Record<string, number> = {};
  for (const vote of votes) {
    voteCounts[vote.targetId] = (voteCounts[vote.targetId] ?? 0) + 1;
  }
  return voteCounts;
}

function pickRandom<T>(items: T[]): T {
  if (items.length === 0) {
    throw new GameRuleError("无法从空列表中随机选择。");
  }
  return items[Math.floor(Math.random() * items.length)];
}

function touch(game: GameSession): void {
  game.updatedAt = new Date().toISOString();
}
