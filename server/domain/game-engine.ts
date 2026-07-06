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
import { ABSTAIN_TARGET_ID } from "../../shared/game-types";
import { wordPairs } from "../data/word-pairs";
import { createId } from "./id";
import { getSpeechIntensity } from "./speech-intensity";

export class GameRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GameRuleError";
  }
}

const whoIsAITopics = [
  // 生活日常
  "如果周末只剩半天，你会怎么安排？",
  "点外卖时你最先看什么？",
  "你最近一次熬夜大概是因为什么？",
  "买一件新东西前，你会先看评价还是直接下单？",
  "你平时更像计划型的人，还是临场发挥型的人？",
  "如果临时被朋友放鸽子，你通常会怎么反应？",
  "手机里哪个 App 你用得最多？为什么？",
  "你觉得自己算社恐还是社牛？举个例子。",
  "心情不好的时候，做什么最能让你缓过来？",
  "说一个你最近养成的好习惯或者戒掉的坏习惯。",
  // 观点讨论
  "你觉得一个人像不像 AI，最容易暴露在哪里？",
  "如果要推荐一部最近看过的东西，你会怎么介绍？",
  "线上聊天和线下见面，你更喜欢哪种？为什么？",
  "你觉得 AI 写的东西和人写的，最大的区别是什么？",
  "你相信一见钟情还是日久生情？",
  "如果有个按钮按下去就能知道别人对你的真实看法，你会按吗？",
  "什么样的人会让你第一眼就觉得靠谱？",
  "你觉得自己更偏向感性还是理性？举一个最近的例子。",
  "钱和自由时间只能选一个，你选哪个？",
  "你赞同「选择比努力重要」还是「努力比选择重要」？",
  // 趣味脑洞
  "如果能瞬间学会一个技能，你会选什么？",
  "假如你有一台时光机，但只能往前或往后选一个方向，你选哪个？",
  "如果明天醒来你变成了一只猫，但是保留人的意识，你第一件事干什么？",
  "给你一千万，但是未来十年每天只睡四小时，干不干？",
  "如果你能跟任何一个人（活着的或已故的）吃一顿饭，你选谁？",
  "你最想拥有哪个超能力？隐形、读心、飞行还是瞬移？",
  "假如你知道今天是你在地球上的最后一天，你会怎么过？",
  "给你一个机会回到过去改变一件事，但不能改变会影响历史的大事，你改什么？",
];

export function createGameSession(mode: GameMode = "undercover"): GameSession {
  if (mode === "who_is_ai") {
    throw new GameRuleError("谁是 AI 模式需要通过房间创建。");
  }
  return createUndercoverSession();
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

export function createWhoIsAISession(players: Player[]): GameSession {
  const now = new Date().toISOString();
  if (players.length < 2 || players.length > 16) {
    throw new GameRuleError(`谁是 AI 模式需要 2-16 名玩家，当前 ${players.length}。`);
  }

  return {
    id: createId("game"),
    mode: "who_is_ai",
    status: "preparing",
    round: 1,
    players,
    civilianWord: "找出 AI",
    undercoverWord: "AI 伪装者",
    topic: pickRandom(whoIsAITopics),
    undercoverPlayerId: "",
    speeches: [],
    discussions: [],
    votes: [],
    roundResults: [],
    eliminatedPlayerIds: [],
    createdAt: now,
    updatedAt: now
  };
}

export function startWhoIsAIGame(game: GameSession): void {
  if (game.mode !== "who_is_ai" || game.status !== "preparing") {
    throw new GameRuleError("游戏不处于准备状态。");
  }

  // Find all AI placeholder slots and mark them
  const aiPlayers = game.players.filter(p => p.id.includes("_ai"));
  if (aiPlayers.length === 0) {
    throw new GameRuleError("谁是 AI 模式缺少隐藏 AI 玩家。");
  }

  aiPlayers.forEach((ai) => { ai.type = "ai"; });
  game.aiPlayerId = aiPlayers[0].id;

  // Randomize turn order
  shuffleArray(game.players);

  // Save original names for result display, then anonymize
  game.displayNames = {};
  const namePool = [
    "小林", "阿北", "橘子", "晨晨", "小周", "阿言", "木木", "小野", "阿南", "豆豆",
    "叶子", "大刘", "阿星", "小鱼", "老K", "卷毛", "阿白", "胖虎", "米米", "小七",
    "皮皮", "安安", "小野猫", "三石", "阿花", "黑子", "小太阳", "蓝蓝", "长风", "丸子",
    "果果", "七月", "番茄", "闪电", "泡泡", "小北", "海湾", "雪糕", "麦子", "小满",
    "石头", "西瓜", "咖啡", "浪花", "月亮", "打工人", "奶茶", "可乐", "汤圆", "布丁",
    "橙子", "蜜桃", "葡萄", "荔枝", "芒果", "青柠", "山竹", "龙眼", "榴莲", "椰子"
  ];
  // Shuffle name pool so each game gets different name assignments
  shuffleArray(namePool);
  game.players.forEach((player, index) => {
    game.displayNames![player.id] = player.name;
    player.name = namePool[index] ?? `${index + 1}号`;
  });

  // Who-is-AI: start in free-chat mode
  game.status = "freechat";
  game.round = 1;
  game.lastSpeechTime = {};
  const chatSeconds = 180; // 3 minutes, could be configurable
  game.chatEndsAt = new Date(Date.now() + chatSeconds * 1000).toISOString();
  game.currentTurnPlayerId = undefined;
  touch(game);
}

// Free-chat speech cooldown: 10 seconds between speeches per player
const FREE_CHAT_COOLDOWN_MS = 10_000;

export function canPlayerSpeak(game: GameSession, playerId: string): boolean {
  if (game.status !== "freechat") return false;
  const lastTime = game.lastSpeechTime?.[playerId];
  if (!lastTime) return true;
  return Date.now() - new Date(lastTime).getTime() >= FREE_CHAT_COOLDOWN_MS;
}

export function getCooldownRemaining(game: GameSession, playerId: string): number {
  const lastTime = game.lastSpeechTime?.[playerId];
  if (!lastTime) return 0;
  const remaining = FREE_CHAT_COOLDOWN_MS - (Date.now() - new Date(lastTime).getTime());
  return Math.max(0, remaining);
}

export function checkFreechatEnded(game: GameSession): boolean {
  if (game.status !== "freechat" || !game.chatEndsAt) return false;
  return Date.now() >= new Date(game.chatEndsAt).getTime();
}

function restartFreechatPhase(game: GameSession): void {
  game.round += 1;
  game.status = "freechat";
  game.lastSpeechTime = {};
  const chatSeconds = 180;
  game.chatEndsAt = new Date(Date.now() + chatSeconds * 1000).toISOString();
  game.currentTurnPlayerId = undefined;
  game.currentVotePlayerId = undefined;
  game._tiebreakRetry = undefined;
  game._tiebreakCount = undefined;
  game._tiebreakCandidates = undefined;
}

export function endFreechat(game: GameSession): void {
  game.status = "voting";
  game.currentTurnPlayerId = undefined;
  game.currentVotePlayerId = getWhoIsAIHumanPlayers(game)[0]?.id;
  game.chatEndsAt = undefined;
  touch(game);
}

export function createUndercoverPlayers(): Player[] {
  return [
    createPlayer("human_1", "你", "human"),
    createPlayer("ai_1", "AI 1", "ai"),
    createPlayer("ai_2", "AI 2", "ai"),
    createPlayer("ai_3", "AI 3", "ai")
  ];
}

export function addSpeech(game: GameSession, playerId: string, content: string): Speech {
  if (game.status === "preparing") {
    throw new GameRuleError("游戏尚未开始，请等待房主开始。");
  }
  if (game.status !== "speaking" && game.status !== "questioning" && game.status !== "freechat") {
    throw new GameRuleError("当前不是发言阶段。");
  }

  const player = requireAlivePlayer(game, playerId);

  // Free-chat mode: cooldown check, no turn order
  if (game.status === "freechat") {
    if (!canPlayerSpeak(game, playerId)) {
      const remaining = Math.ceil(getCooldownRemaining(game, playerId) / 1000);
      throw new GameRuleError(`发言太快了，请再等 ${remaining} 秒。`);
    }
    game.lastSpeechTime = game.lastSpeechTime ?? {};
    game.lastSpeechTime[playerId] = new Date().toISOString();
  } else if (game.mode === "who_is_ai" && game.currentTurnPlayerId !== player.id) {
    throw new GameRuleError(`还没轮到 ${player.name} 发言。`);
  }

  if (game.status !== "freechat") {
    const existing = game.speeches.find((speech) => speech.round === game.round && speech.playerId === player.id);
    if (existing) {
      throw new GameRuleError(`${player.name} 本轮已经发过言。`);
    }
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
  if (game.status === "preparing") {
    throw new GameRuleError("游戏尚未开始，请等待房主开始。");
  }
  if (game.status !== "voting") {
    throw new GameRuleError("当前不是投票阶段。");
  }

  const isAbstain = targetId === ABSTAIN_TARGET_ID;

  // Tiebreak: only allow voting for tied candidates, or abstaining.
  if (!isAbstain && game._tiebreakRetry && game._tiebreakCandidates && !game._tiebreakCandidates.includes(targetId)) {
    throw new GameRuleError("平票加时阶段只能投给平票的候选人。");
  }

  const voter = requireAlivePlayer(game, voterId);
  const target = isAbstain ? null : requireAlivePlayer(game, targetId);
  if (target && voter.id === target.id) {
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
    targetId: target?.id ?? ABSTAIN_TARGET_ID,
    createdAt: new Date().toISOString()
  };

  game.votes.push(vote);
  touch(game);
  return vote;
}

export function advanceWhoIsAITurn(game: GameSession): void {
  if (game.mode !== "who_is_ai" || (game.status !== "speaking" && game.status !== "questioning")) return;
  const next = getNextPendingSpeaker(game);
  if (next) {
    game.currentTurnPlayerId = next.id;
    touch(game);
    return;
  }

  if (game.status === "speaking") {
    // Tiebreak: skip questioning, go directly to voting
    if (game._tiebreakRetry) {
      game.status = "voting";
      game.currentTurnPlayerId = undefined;
      game.currentVotePlayerId = getWhoIsAIHumanPlayers(game)[0]?.id;
      touch(game);
      return;
    }
    game.status = "questioning";
    game.round += 1;
    game.currentTurnPlayerId = game.players.find(p => p.alive)?.id;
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
  const entries = Object.entries(voteCounts);
  if (entries.length === 0) {
    const roundResult: RoundResult = {
      id: createId("round"),
      round: game.round,
      eliminatedPlayerId: "",
      eliminatedPlayerName: "",
      voteCounts,
      isTieBroken: false,
      createdAt: new Date().toISOString()
    };
    game.roundResults.push(roundResult);
    touch(game);
    return roundResult;
  }

  const maxVotes = Math.max(...Object.values(voteCounts));
  const candidates = entries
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

  // If the human player was eliminated, game ends
  const human = game.players.find(p => p.type === "human" && p.alive);
  if (!human) {
    game.status = "ended";
    game.winner = "undercover";
    touch(game);
    return "undercover";
  }

  const winner = checkWinner(game);
  if (winner) {
    game.status = "ended";
    game.winner = winner;
    touch(game);
    return winner;
  }

  game.round += 1;
  game.status = "speaking";
  game.currentTurnPlayerId = human.id;
  touch(game);
  return null;
}

export function resolveWhoIsAIVotes(game: GameSession): RoundResult {
  if (game.status !== "voting") {
    throw new GameRuleError("当前不是投票阶段。");
  }

  const humanPlayers = getWhoIsAIHumanPlayers(game);
  const aiPlayers = game.players.filter(p => p.type === "ai");
  const roundVotes = game.votes.filter((vote) => vote.round === game.round);

  // All alive players must vote (humans + AI)
  const alivePlayers = getAlivePlayers(game);
  const voterIds = new Set(roundVotes.map((vote) => vote.voterId));
  if (!alivePlayers.every((player) => voterIds.has(player.id))) {
    throw new GameRuleError("还有玩家未投票。");
  }

  // All votes count equally — AI votes are real votes
  const voteCounts = countVotes(roundVotes);
  const entries = Object.entries(voteCounts);
  if (entries.length === 0) {
    delete game._tiebreakRetry;
    delete game._tiebreakCandidates;
    delete game._tiebreakCount;
    restartFreechatPhase(game);
    const fallbackResult: RoundResult = {
      id: createId("round"), round: game.round - 1,
      eliminatedPlayerId: "",
      eliminatedPlayerName: "",
      voteCounts, isTieBroken: false,
      createdAt: new Date().toISOString()
    };
    game.roundResults.push(fallbackResult);
    touch(game);
    return fallbackResult;
  }

  const maxVotes = Math.max(...Object.values(voteCounts));
  const topCandidates = Object.entries(voteCounts)
    .filter(([, count]) => count === maxVotes)
    .map(([playerId]) => playerId);

  let eliminatedPlayerId: string | null = null;

  // Tie → discussion then re-vote (up to 3 rounds)
  if (topCandidates.length > 1) {
    const retryCount = (game._tiebreakCount ?? 0) + 1;
    if (retryCount <= 3) {
      game._tiebreakRetry = true;
      game._tiebreakCount = retryCount;
      game._tiebreakCandidates = topCandidates;
      game.status = "freechat";
      game.lastSpeechTime = {};
      // Short tiebreak discussion: 60 seconds
      const tiebreakSeconds = 60;
      game.chatEndsAt = new Date(Date.now() + tiebreakSeconds * 1000).toISOString();
      game.currentTurnPlayerId = undefined;
      game.currentVotePlayerId = undefined;
      const noticeResult: RoundResult = {
        id: createId("round"), round: game.round,
        eliminatedPlayerId: "", eliminatedPlayerName: "",
        voteCounts, isTieBroken: true, createdAt: new Date().toISOString()
      };
      game.roundResults.push(noticeResult);
      touch(game);
      return noticeResult;
    }
    // 3 retries exhausted → random
    eliminatedPlayerId = pickRandom(topCandidates);
  } else {
    eliminatedPlayerId = topCandidates[0];
  }

  // Eliminate the selected player
  const selectedPlayer = getPlayer(game, eliminatedPlayerId);
  selectedPlayer.alive = false;
  game.eliminatedPlayerIds.push(eliminatedPlayerId);
  delete game._tiebreakRetry;
  delete game._tiebreakCandidates;
  delete game._tiebreakCount;

  // Check victory
  const remainingAIs = aiPlayers.filter(p => p.alive).length;
  const remainingHumans = humanPlayers.filter(p => p.alive).length;

  if (remainingAIs === 0) {
    game.status = "ended";
    game.winner = "humans";
  } else if (remainingAIs >= remainingHumans) {
    game.status = "ended";
    game.winner = "ai";
  } else {
    restartFreechatPhase(game);
  }

  const roundResult: RoundResult = {
    id: createId("round"),
    round: game.round,
    eliminatedPlayerId,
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
  const player = game.players.find((item) => item.type === "human" && item.alive);
  if (!player) throw new GameRuleError("缺少真人玩家或真人已出局。");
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
  return game.players.filter((player) => player.type === "human" && player.alive);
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
    if (vote.targetId === ABSTAIN_TARGET_ID) continue;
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

function shuffleArray<T>(items: T[]): void {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
}

function touch(game: GameSession): void {
  game.updatedAt = new Date().toISOString();
}
