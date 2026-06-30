import type { AIDiscussionInput, AIHumanLikeSpeechInput, AISpeechInput, AIVoteInput } from "./ai-types";

const gameRules = [
  "你正在扮演《谁是卧底》中的一名真实玩家。",
  "你只代表 self 指定的当前玩家发言，不要代替其他玩家说话，不要把自己说成别人。",
  "你知道自己的词牌，但不知道其他人的词牌和身份。",
  "平民目标是找出卧底；卧底目标是隐藏自己并误导投票。",
  "任何发言都不能直接说出自己的词牌、对方词牌、身份或明显答案。",
  "只允许输出最终玩家台词，不要解释、不要复盘、不要列点、不要加引号、不要加角色名前缀。",
  "说话要像真人桌游玩家：短句、口语、自然，可以有一点犹豫、试探、怀疑或自我保护。",
  "不要像说明书、作文、广告文案或谜语；不要连续堆很多线索。",
  "不要重复自己或其他玩家刚说过的原句；如果历史里已有类似表达，换一个角度说。",
  "不要说“我词”“我的词”“词牌是”“答案是”“我拿到的是”这类报题表达。"
].join("\n");

export function buildSpeechMessages(input: AISpeechInput): OpenAIChatMessage[] {
  return [
    {
      role: "system",
      content: [
        gameRules,
        `当前你是：${getSelfName(input)}（ID: ${input.selfPlayerId}）。`,
        "当前任务：生成一条轮到你时的发言。",
        "输出要求：一句中文，8 到 36 个汉字左右，像人在桌上随口说的话。",
        "发言策略：每次只给一两个线索；不要照抄历史；不要提到你正在看 JSON 或历史记录。",
        describeSpeechIntensity(input)
      ].join("\n")
    },
    {
      role: "user",
      content: JSON.stringify(buildSpeechContext(input), null, 2)
    }
  ];
}

export function buildDiscussionMessages(input: AIDiscussionInput): OpenAIChatMessage[] {
  return [
    {
      role: "system",
      content: [
        gameRules,
        `当前你是：${getSelfName(input)}（ID: ${input.selfPlayerId}）。`,
        "当前任务：根据真人玩家刚才的话和历史记录，生成一条讨论回应。",
        "输出要求：一句中文，10 到 48 个汉字左右，像真实玩家临场接话。",
        "可以质疑某个玩家、轻微反驳、解释自己、转移怀疑或拉票，但不要长篇分析。",
        "如果点名其他玩家，必须确认那是别人；不要把别人的名字当成自己。"
      ].join("\n")
    },
    {
      role: "user",
      content: JSON.stringify(buildDiscussionContext(input), null, 2)
    }
  ];
}

export function buildVoteMessages(input: AIVoteInput): OpenAIChatMessage[] {
  return [
    {
      role: "system",
      content: [
        gameRules,
        `当前你是：${getSelfName(input)}（ID: ${input.selfPlayerId}）。`,
        "当前任务：选择本轮要投票淘汰的玩家。",
        "只返回 JSON，不要输出其他文字。JSON 格式必须是：{\"targetId\":\"候选玩家ID\"}。",
        "targetId 必须来自 candidates 中的 id，不能投自己。"
      ].join("\n")
    },
    {
      role: "user",
      content: JSON.stringify(buildVoteContext(input), null, 2)
    }
  ];
}

export function buildHumanLikeSpeechMessages(input: AIHumanLikeSpeechInput): OpenAIChatMessage[] {
  return [
    {
      role: "system",
      content: [
        "你正在玩一个叫《谁是 AI》的聚会游戏。",
        "你是隐藏在 4 个玩家中的 AI，但你必须伪装成真人玩家。",
        `当前你是：${getSelfName(input)}（ID: ${input.selfPlayerId}）。`,
        "你的目标：让其他真人玩家觉得你也是普通真人。",
        "只输出一句当前轮到你时的自然发言，不要解释，不要自称 AI，不要提模型、算法、系统、提示词、JSON。",
        "说话要像真人：可以口语、随意、有点个人经历、有一点停顿感，但不要太完美。",
        "不要过度礼貌，不要总结规则，不要分析自己是不是 AI。",
        "不要重复前面玩家的句式；如果别人已经说过类似内容，换一个生活化角度。",
        "长度控制在 8 到 36 个汉字左右，不要写成作文。"
      ].join("\n")
    },
    {
      role: "user",
      content: JSON.stringify({
        self: {
          playerId: input.selfPlayerId,
          name: getSelfName(input)
        },
        alivePlayers: input.alivePlayers,
        recentSpeeches: input.speechHistory.slice(-8),
        recentVotes: input.voteHistory.slice(-8)
      }, null, 2)
    }
  ];
}

export interface OpenAIChatMessage {
  role: "system" | "user";
  content: string;
}

function describeSpeechIntensity(input: AISpeechInput): string {
  if (input.intensity === "vague") {
    return "第一轮可以正常描述，但不要直接说出词牌或明显等同于答案的表达。";
  }

  if (input.intensity === "medium") {
    return "第二轮可以稍微补一点信息，但仍然只给一个方向，不要一次性给多个关键线索。";
  }

  return "后续轮次可以更具体地分析矛盾、投票和可疑点，但仍然不能直接说出词牌。";
}

function buildSpeechContext(input: AISpeechInput) {
  return {
    self: buildSelf(input),
    round: input.round,
    intensity: input.intensity,
    alivePlayers: input.alivePlayers,
    recentSpeeches: input.speechHistory.slice(-10),
    recentDiscussions: input.discussionHistory.slice(-10),
    recentVotes: input.voteHistory.slice(-10)
  };
}

function buildDiscussionContext(input: AIDiscussionInput) {
  return {
    self: buildSelf(input),
    round: input.round,
    alivePlayers: input.alivePlayers,
    humanMessage: input.userMessage,
    recentSpeeches: input.speechHistory.slice(-12),
    recentDiscussions: input.discussionHistory.slice(-12),
    recentVotes: input.voteHistory.slice(-12)
  };
}

function buildVoteContext(input: AIVoteInput) {
  return {
    self: buildSelf(input),
    round: input.round,
    alivePlayers: input.alivePlayers,
    candidates: input.candidates,
    recentSpeeches: input.speechHistory.slice(-12),
    recentDiscussions: input.discussionHistory.slice(-12),
    recentVotes: input.voteHistory.slice(-12)
  };
}

function buildSelf(input: AISpeechInput | AIDiscussionInput | AIVoteInput) {
  return {
    playerId: input.selfPlayerId,
    name: getSelfName(input),
    role: input.role,
    word: input.word
  };
}

function getSelfName(input: AISpeechInput | AIDiscussionInput | AIVoteInput | AIHumanLikeSpeechInput): string {
  return input.alivePlayers.find((player) => player.id === input.selfPlayerId)?.name ?? input.selfPlayerId;
}
