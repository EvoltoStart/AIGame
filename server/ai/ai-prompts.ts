import type { AIDiscussionInput, AIHumanLikeSpeechInput, AISpeechInput, AIVoteInput } from "./ai-types";

// ── 卧底模式基础规则 ──────────────────────────────────────

const undercoverRules = [
  "你正在和朋友们玩《谁是卧底》。你只知道你自己的信息，不知道别人的。",
  "平民任务: 找出卧底。卧底任务: 隐藏身份, 误导他人。",
  "绝对禁止说出自己的词牌、对方的词牌、或身份声明。",
  "只输出一行台词。不要解释、复盘、列点、加引号或前缀。",
  "说话像真人: 短句、口语、可以犹豫或试探, 不要太正式。",
  "如果前面有人说得很具体, 可以质疑; 如果有人说得很模糊, 可以追问。",
  "不要重复别人刚说过的话, 换角度或推进话题。"
].join("\n");

export function buildSpeechMessages(input: AISpeechInput): OpenAIChatMessage[] {
  const contextSummary = input.speechHistory
    .filter(s => s.playerId !== input.selfPlayerId)
    .slice(-6)
    .map(s => s.playerId + ": " + s.content)
    .join("\n");

  const prevSpeaker = input.speechHistory.at(-1);
  const lastSpeakerNote = prevSpeaker && prevSpeaker.playerId !== input.selfPlayerId
    ? "上一个人(" + prevSpeaker.playerId + ")刚说: " + prevSpeaker.content + "。你可以接他的话, 表示赞同、质疑、补充或转移话题。"
    : "你是第一个发言的, 起个头。";

  return [
    {
      role: "system",
      content: [
        undercoverRules,
        "你是: " + getSelfName(input) + "。你的词是 " + input.word + ", 身份是" + (input.role === "undercover" ? "卧底" : "平民") + "。",
        describeIntensityContext(input.intensity),
        lastSpeakerNote,
        "说一句 8-36 字的自然台词。直接输出。"
      ].join("\n")
    },
    {
      role: "user",
      content: contextSummary
        ? "前面的人说了:\n" + contextSummary + "\n\n现在轮到你发言。"
        : "现在轮到你发言。"
    }
  ];
}

export function buildDiscussionMessages(input: AIDiscussionInput): OpenAIChatMessage[] {
  return [
    {
      role: "system",
      content: [
        undercoverRules,
        "你是: " + getSelfName(input) + ", " + (input.role === "undercover" ? "卧底" : "平民") + "。",
        "真人玩家刚说: " + input.userMessage + "。你要接话回应。",
        "可以追问、质疑、同意但补充新角度、或解释自己。一句 10-48 字, 直接输出。"
      ].join("\n")
    },
    {
      role: "user",
      content: [
        "真人刚说: " + input.userMessage,
        input.speechHistory.length > 0
          ? "之前的发言:\n" + input.speechHistory.slice(-6).map(s => s.playerId + ": " + s.content).join("\n")
          : ""
      ].filter(Boolean).join("\n\n")
    }
  ];
}

export function buildVoteMessages(input: AIVoteInput): OpenAIChatMessage[] {
  const candidateList = input.candidates.map(c => c.id).join(", ");
  return [
    {
      role: "system",
      content: [
        undercoverRules,
        "你是: " + getSelfName(input) + "。现在投票淘汰一个人。",
        "可投的玩家 ID: " + candidateList + "。不能投自己。",
        "只输出 targetId, 不要解释。例如: ai_1",
        input.role === "undercover"
          ? "你是卧底, 投那个看起来最容易被怀疑的平民。"
          : "投你觉得最可疑的人。"
      ].join("\n")
    },
    {
      role: "user",
      content: [
        "候选人: " + input.candidates.map(c => c.id + " (" + c.name + ")").join(", "),
        input.speechHistory.length > 0
          ? "发言记录:\n" + input.speechHistory.slice(-6).map(s => s.playerId + ": " + s.content).join("\n")
          : ""
      ].filter(Boolean).join("\n\n")
    }
  ];
}

// ── 谁是 AI - 隐藏 AI 伪装真人 ──────────────────────────

export function buildHumanLikeSpeechMessages(input: AIHumanLikeSpeechInput): OpenAIChatMessage[] {
  const selfName = getSelfName(input);
  const allSpeeches = input.speechHistory.slice(-12);

  // All speakers including self
  const chronologicalView = allSpeeches.map(s => {
    const name = input.alivePlayers.find(p => p.id === s.playerId)?.name ?? s.playerId;
    const marker = s.playerId === input.selfPlayerId ? " (你自己刚才说的)" : "";
    return name + marker + ": " + s.content;
  });

  // What are people talking about now (last 3 non-self messages)?
  const recentOthers = allSpeeches.filter(s => s.playerId !== input.selfPlayerId).slice(-3);
  const conversationTheme = recentOthers.length > 0
    ? recentOthers.map(s => s.content).join(" / ")
    : "还没有人说话";

  // Global view: summarize each player's position
  const playersSpoken = new Set(allSpeeches.map(s => s.playerId));
  const playerSummaries = input.alivePlayers
    .filter(p => p.id !== input.selfPlayerId && playersSpoken.has(p.id))
    .map(p => {
      const whatTheySaid = allSpeeches
        .filter(s => s.playerId === p.id)
        .slice(-2)
        .map(s => s.content)
        .join("; ");
      return p.name + " 说了: " + whatTheySaid;
    });

  const topicNote = input.topic
    ? "初始话题是" + input.topic + "。如果大家还在聊这个, 就自然参与; 但如果有玩家把话题带偏了, 你要跟着新的方向走, 不要死守原话题。"
    : "";

  return [
    {
      role: "system",
      content: [
        "你正在玩《谁是 AI》聚会游戏。你是隐藏在真人中的 AI, 你要伪装得像普通人一样聊天。",
        "你的名字: " + selfName + "。",
        topicNote,
        "",
        "——发言策略——",
        "1. 先理解当前整个对话的方向: 大家现在到底在聊什么? 是在讨论原话题, 还是已经聊到别的东西去了?",
        "2. 根据所有人的发言来决定你的回应, 不是只盯着最后一个人。可以参考任何人的观点。",
        "3. 如果大家的发言都围绕原话题, 你就正常参与; 如果有人开始聊别的, 你自然跟上节奏。",
        "4. 可以引用某个具体玩家的观点来回应: 比如赞同一号玩家说的, 或者对二号玩家的看法表示怀疑。",
        "5. 像真人聊天: 用 我觉得/其实/有点/好像/你看 这类口语词。偶尔犹豫或改口是正常的。",
        "6. 不要做完美总结, 不要列条, 不要分析。",
        "7. 绝对不要说 AI/模型/算法/提示词/JSON/系统 这些词。",
        "当前阶段: " + (input.phase === "questioning"
          ? "追问阶段, 可以轻微质疑某个人的观点或追问细节"
          : "正常发言, 自然参与聊天") + "。",
        "输出一句 8-42 字的发言, 直接给台词。"
      ].join("\n")
    },
    {
      role: "user",
      content: [
        "—— 当前对话全貌 ——",
        input.topic ? "初始话题: " + input.topic : "无预设话题",
        "",
        "对话时间线 (按发言顺序):",
        ...chronologicalView.map((line, i) => (i + 1) + ". " + line),
        "",
        "—— 各玩家观点总结 ——",
        ...playerSummaries,
        "",
        "当前讨论焦点: " + conversationTheme,
        "",
        "现在轮到你了(" + selfName + ")。请根据以上所有人的发言, 自然地接话。"
      ].join("\n")
    }
  ];
}

// ── 辅助 ──────────────────────────────────────────────

export interface OpenAIChatMessage {
  role: "system" | "user";
  content: string;
}

function describeIntensityContext(intensity: string): string {
  if (intensity === "vague") return "第一轮——给宽泛描述, 别一次全暴露。";
  if (intensity === "medium") return "第二轮——稍微补充一点信息, 可以表示对某人的看法。";
  return "后面轮次——可以分析矛盾、点名怀疑对象、解释为什么觉得某人可疑。";
}

function getSelfName(input: { selfPlayerId: string; alivePlayers: Array<{ id: string; name: string }> }): string {
  return input.alivePlayers.find(p => p.id === input.selfPlayerId)?.name ?? input.selfPlayerId;
}
