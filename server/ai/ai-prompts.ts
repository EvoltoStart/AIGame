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
  const othersSaid = input.speechHistory
    .filter(s => s.playerId !== input.selfPlayerId)
    .slice(-6)
    .map(s => getSpeakerName(input, s.playerId) + ": " + s.content);

  const prevSpeaker = input.speechHistory.at(-1);
  const reactHint = prevSpeaker && prevSpeaker.playerId !== input.selfPlayerId
    ? "上个人(" + getSpeakerName(input, prevSpeaker.playerId) + ")说: " + prevSpeaker.content + "。你接他的话，赞同、质疑或换个角度都行。"
    : "你先说，随便起头。";

  const roleHint = input.role === "undercover"
    ? "你是卧底(词=" + input.word + ")，描述要模糊、往平民词靠，别暴露。如果有人说得太准可以质疑他。"
    : "你是平民(词=" + input.word + ")，给一个自然线索但别说词牌。";

  return [
    {
      role: "system",
      content: [
        undercoverRules,
        "你是 " + getSelfName(input) + "。" + roleHint,
        describeIntensityContext(input.intensity),
        reactHint,
        "说一句 8-36 字。直接输出。"
      ].join("\n")
    },
    {
      role: "user",
      content: othersSaid.length > 0
        ? "前面说了:\n" + othersSaid.map((l, i) => (i + 1) + ". " + l).join("\n") + "\n\n轮到你。"
        : "轮到你发言。"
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

  // Last few things others said — what you just heard and need to react to
  const recentOthers = input.speechHistory
    .filter(s => s.playerId !== input.selfPlayerId)
    .slice(-5);

  const conversationSoFar = recentOthers.map(s => {
    const name = input.alivePlayers.find(p => p.id === s.playerId)?.name ?? s.playerId;
    return name + "说: " + s.content;
  });

  const lastSpeaker = recentOthers.at(-1);
  const reactTo = lastSpeaker
    ? "你刚听到 " + (input.alivePlayers.find(p => p.id === lastSpeaker.playerId)?.name ?? "") + " 说: \"" + lastSpeaker.content + "\"。你要接这句话。"
    : "还没人说话，你开个头。";

  const topicLine = input.topic
    ? "话题是《" + input.topic + "》，你就当是朋友聚会随便聊到的话题。"
    : "随便聊天，没有固定话题。";

  const phaseHint = input.phase === "questioning"
    ? "现在是追问轮，你可以追问某个人之前说的、或者质疑某个观点。"
    : "正常聊天，想说什么说什么。";

  return [
    {
      role: "system",
      content: [
        "你是" + selfName + "，一帮朋友在聚会聊天，其中藏了一个AI，但你不是。你是个普通人。",
        topicLine,
        phaseHint,
        reactTo,
        "",
        "说话要点:",
        "- 接前面人的话，不要自说自话。人家说A你却说B，一眼就看出是AI。",
        "- 可以点名回应某人: \"我同意小林说的\"\"阿北那话有点奇怪吧\"。",
        "- 口语化: 用 我觉得/有点/其实/好像/不是…这样说话。",
        "- 可以犹豫、改口、说记不清。真人不会每句话都完美。",
        "- 不要列一二三，不要做总结，不要分析。",
        "- 绝对不提AI/模型/算法/提示词/JSON。",
        "说一句 8-42 字的话。直接输出，不要引号。"
      ].join("\n")
    },
    {
      role: "user",
      content: conversationSoFar.length > 0
        ? "前面大家说的:\n" + conversationSoFar.map((l, i) => (i + 1) + ". " + l).join("\n") + "\n\n轮到你了，接话。"
        : "轮到你了，开个头。"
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

function getSpeakerName(input: { alivePlayers: Array<{ id: string; name: string }> }, playerId: string): string {
  return input.alivePlayers.find(p => p.id === playerId)?.name ?? playerId;
}
