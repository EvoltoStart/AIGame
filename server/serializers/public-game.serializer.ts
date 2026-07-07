import type {
  ChatMessage,
  GameResult,
  GameSession,
  GameStatus,
  Player,
  PublicGameState,
  PublicPlayer,
  ResultPlayer,
  RoundResult,
  Vote,
  Winner
} from "../../shared/game-types";
import { ABSTAIN_TARGET_ID } from "../../shared/game-types";
import { getHumanPlayer, getPlayer } from "../domain/game-engine";

const undercoverAvatars: Record<string, { title: string; face: string; accent: string }> = {
  human_1: { title: "街头侦探", face: "human", accent: "#27f5ff" },
  ai_1: { title: "霓虹猫客", face: "cat", accent: "#ff4fd8" },
  ai_2: { title: "像素机甲", face: "bot", accent: "#ffe66d" },
  ai_3: { title: "滑板幽影", face: "mask", accent: "#7cff6b" }
};

const whoIsAIAvatarPool: Array<{ title: string; face: string; accent: string }> = [
  { title: "圆桌玩家", face: "human", accent: "#27f5ff" },
  { title: "圆桌玩家", face: "cat", accent: "#ff4fd8" },
  { title: "圆桌玩家", face: "bot", accent: "#ffe66d" },
  { title: "圆桌玩家", face: "mask", accent: "#7cff6b" }
];

export function serializePublicGame(game: GameSession, requestingPlayerId?: string): PublicGameState {
  const player = requestingPlayerId ? getPlayer(game, requestingPlayerId) : getHumanPlayer(game);
  const messages = buildMessages(game);

  return {
    gameId: game.id,
    mode: game.mode,
    playerId: player.id,
    yourWord: game.mode === "who_is_ai"
      ? (game.players.filter(p => p.type === "ai").length > 0
        ? `找出 ${game.players.filter(p => p.type === "ai").length} 个隐藏 AI`
        : `找出隐藏的 AI`)
      : player.word,
    topic: game.topic,
    status: game.status,
    round: game.round,
    currentTurnPlayerId: game.currentTurnPlayerId,
    currentVotePlayerId: game.currentVotePlayerId,
    players: game.players.map((p, index) => toPublicPlayer(game, p, index)),
    messages,
    votes: game.votes,
    roundResults: game.roundResults,
    phase: getPhaseInfo(game, requestingPlayerId),
    latestEvent: messages.at(-1),
    chatEndsAt: game.chatEndsAt,
    winner: game.winner,
    _tiebreakRetry: game._tiebreakRetry,
    _tiebreakCandidates: game._tiebreakCandidates
  };
}

export function serializeResult(game: GameSession): GameResult {
  if (!game.winner) {
    throw new Error("游戏尚未结束。");
  }

  return {
    gameId: game.id,
    mode: game.mode,
    winner: game.winner,
    civilianWord: game.civilianWord,
    undercoverWord: game.undercoverWord,
    aiPlayerId: game.aiPlayerId,
    players: game.players.map((player, index) => toResultPlayer(game, player, index))
  };
}

function toPublicPlayer(game: GameSession, player: Player, index: number): PublicPlayer {
  const publicType = game.mode === "who_is_ai" && game.status !== "ended" ? "human" : player.type;
  const avatar = getPlayerAvatar(game, player, index, publicType);
  return {
    id: player.id,
    name: game.mode === "who_is_ai" && game.status !== "ended" && player.id === game.aiPlayerId ? player.name : player.name,
    type: publicType,
    alive: player.alive,
    seat: index,
    avatar
  };
}

function getPlayerAvatar(
  game: GameSession,
  player: Player,
  index: number,
  publicType: "human" | "ai"
): { title: string; face: string; accent: string } {
  if (game.mode === "undercover") {
    return undercoverAvatars[player.id] ?? { title: publicType === "human" ? "玩家" : "AI 玩家", face: "bot", accent: "#27f5ff" };
  }

  const pool = shuffleWithSeed(whoIsAIAvatarPool, game.id);
  return pool[index] ?? { title: "圆桌玩家", face: "human", accent: "#27f5ff" };
}

function shuffleWithSeed<T>(items: T[], seed: string): T[] {
  const result = [...items];
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0;
  }
  for (let i = result.length - 1; i > 0; i -= 1) {
    hash = ((hash << 5) - hash + i) | 0;
    const j = Math.abs(hash) % (i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function toResultPlayer(game: GameSession, player: Player, index: number): ResultPlayer {
  const displayName = game.displayNames?.[player.id] ?? player.name;
  const publicPlayer = toPublicPlayer({ ...game, status: "ended" }, player, index);
  return {
    ...publicPlayer,
    name: displayName,
    role: player.role,
    word: game.mode === "who_is_ai"
      ? (player.type === "ai" ? "隐藏 AI" : "真人玩家")
      : player.word
  };
}

function buildMessages(game: GameSession): ChatMessage[] {
  const playerNameById = new Map(game.players.map((player) => [player.id, player.name]));
  const speechMessages = game.speeches.map<ChatMessage>((speech) => ({
    id: speech.id,
    type: "speech",
    playerId: speech.playerId,
    playerName: playerNameById.get(speech.playerId),
    content: speech.content,
    round: speech.round,
    createdAt: speech.createdAt
  }));

  const discussionMessages = game.discussions.map<ChatMessage>((discussion) => ({
    id: discussion.id,
    type: "discussion",
    playerId: discussion.playerId,
    playerName: playerNameById.get(discussion.playerId),
    content: discussion.content,
    round: discussion.round,
    createdAt: discussion.createdAt
  }));

  const voteMessages = game.votes.map<ChatMessage>((vote) => voteToMessage(vote, playerNameById));
  const roundMessages = game.roundResults.map<ChatMessage>((result) => ({
    id: result.id,
    type: "system",
    content: formatRoundResultMessage(game, result, playerNameById),
    round: result.round,
    createdAt: result.createdAt
  }));

  const endMessage =
    game.status === "ended" && game.winner
      ? [
          {
            id: `${game.id}_ended`,
            type: "system" as const,
            content: getEndMessage(game.winner, game),
            round: game.round,
            createdAt: game.updatedAt
          }
        ]
      : [];

  return [...speechMessages, ...discussionMessages, ...voteMessages, ...roundMessages, ...endMessage].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt)
  );
}

function formatRoundResultMessage(game: GameSession, result: RoundResult, playerNameById: Map<string, string>): string {
  const counts = formatVoteCounts(result.voteCounts, playerNameById);
  if (!result.eliminatedPlayerId) {
    return `本轮无人出局。票数: ${counts}`;
  }

  if (game.mode === "who_is_ai") {
    return `投票结果锁定 ${result.eliminatedPlayerName}。票数: ${counts}${result.isTieBroken ? "（平票随机选定）" : ""}`;
  }

  return `${result.eliminatedPlayerName} 已出局，身份暂不公开。票数: ${counts}${result.isTieBroken ? "（平票随机淘汰）" : ""}`;
}

function voteToMessage(vote: Vote, playerNameById: Map<string, string>): ChatMessage {
  const voterName = playerNameById.get(vote.voterId) ?? vote.voterId;
  const isAbstain = vote.targetId === ABSTAIN_TARGET_ID;
  const targetName = playerNameById.get(vote.targetId) ?? vote.targetId;

  return {
    id: vote.id,
    type: "vote",
    playerId: vote.voterId,
    playerName: voterName,
    content: isAbstain ? `${voterName} 弃票` : `${voterName} 投给了 ${targetName}`,
    round: vote.round,
    createdAt: vote.createdAt
  };
}

function getPhaseInfo(game: GameSession, requestingPlayerId?: string) {
  if (game.status === "preparing") {
    const humanCount = game.players.filter((p) => p.type === "human" && !p.id.endsWith("_ai")).length;
    return {
      title: "等待玩家",
      actionLabel: "等待中",
      helperText: `已加入 ${Math.min(humanCount, 3)}/3 人，房主可在满员后开始游戏。`
    };
  }

  if (game.mode === "who_is_ai") {
    if (game.status === "freechat") {
      return {
        title: "自由讨论",
        actionLabel: "发送",
        helperText: "所有玩家自由发言，10秒冷却，倒计时结束进入投票。"
      };
    }
    if (game._tiebreakRetry) {
      const names = (game._tiebreakCandidates ?? []).map(id => game.players.find(p => p.id === id)?.name ?? id).join("、");
      return {
        title: "平票加时",
        actionLabel: "提交发言",
        helperText: `平票! ${names} 票数相同，简短讨论后重新投票。`
      };
    }

    if (game.status === "speaking" || game.status === "questioning") {
      const player = game.players.find((item) => item.id === game.currentTurnPlayerId);
      const isMe = requestingPlayerId != null && requestingPlayerId === game.currentTurnPlayerId;
      const isQuestioning = game.status === "questioning";
      return {
        title: isQuestioning ? "追问复盘" : "围绕话题发言",
        actionLabel: isMe ? "提交发言" : "等待中",
        helperText: player
          ? isMe
            ? isQuestioning
              ? "轮到你了，根据前面的发言补充、质疑或澄清。"
              : "轮到你了，围绕本局话题自然回答。"
            : `轮到 ${player.name} 发言，这不是你的回合。`
          : "所有玩家已发言，准备投票。"
      };
    }

    if (game.status === "voting") {
      const player = game.players.find((item) => item.id === game.currentVotePlayerId);
      const isMe = requestingPlayerId != null && requestingPlayerId === game.currentVotePlayerId;
      return {
        title: "投出隐藏 AI",
        actionLabel: isMe ? "锁定投票" : "等待中",
        helperText: player
          ? isMe
            ? "轮到你了，选择你觉得最像 AI 的玩家。"
            : `轮到 ${player.name} 投票，这不是你的回合。`
          : "正在结算投票。"
      };
    }

    return {
      title: "身份揭晓",
      actionLabel: "再来一局",
      helperText: "隐藏 AI 已公开，可以复盘每个人的发言。"
    };
  }

  return getUndercoverPhaseInfo(game.status, game.round);
}

function getUndercoverPhaseInfo(status: GameStatus, round: number) {
  if (status === "speaking") {
    return {
      title: `第 ${round} 轮发言`,
      actionLabel: "发送发言",
      helperText: round === 1 ? "第一轮可以正常描述，但不要直接说出词牌或明显答案。" : "根据前面的信息补充描述，但不能直接说出词牌。"
    };
  }

  if (status === "discussion") {
    return {
      title: `第 ${round} 轮讨论`,
      actionLabel: "加入讨论",
      helperText: "质疑可疑玩家、解释自己的发言，尽量找出真正的卧底。"
    };
  }

  if (status === "voting") {
    return {
      title: `第 ${round} 轮投票`,
      actionLabel: "锁定投票",
      helperText: "投给你最怀疑的玩家，所有存活玩家投票后立即结算本轮。"
    };
  }

  return {
    title: "终局揭晓",
    actionLabel: "再来一局",
    helperText: "身份和词牌已经公开，可以复盘每个人的发言。"
  };
}

function formatVoteCounts(voteCounts: Record<string, number>, nameById: Map<string, string>): string {
  if (Object.keys(voteCounts).length === 0) return "无人得票";
  return Object.entries(voteCounts)
    .sort(([, a], [, b]) => b - a)
    .map(([id, count]) => `${nameById.get(id) ?? id}(${count}票)`)
    .join("、");
}

function getEndMessage(winner: Winner, game: GameSession): string {
  if (game.mode === "who_is_ai") {
    const aiName = game.players.find((player) => player.id === game.aiPlayerId)?.name ?? "隐藏 AI";
    return winner === "humans" ? `游戏结束，真人玩家找到了 ${aiName}。` : `游戏结束，隐藏 AI ${aiName} 成功骗过了大家。`;
  }

  return `游戏结束，${winner === "civilian" ? "平民阵营" : "卧底阵营"}胜利。`;
}
