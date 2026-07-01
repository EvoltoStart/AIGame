import type { SpeechIntensity } from "../../shared/game-types";

const nonPlayerPhrases = [
  "Thinking Process",
  "Analyze",
  "根据记录",
  "从逻辑上",
  "综上",
  "作为",
  "我会生成",
  "这句话",
  "输出",
  "玩家台词",
  "JSON",
  "system",
  "assistant",
  "我词",
  "我的词",
  "词牌是",
  "答案是",
  "我拿到的是",
  "我是 AI",
  "我是AI",
  "作为 AI",
  "作为AI",
  "模型",
  "提示词"
];

export function validatePlayerText(
  content: string,
  forbiddenWords: string[],
  intensity?: SpeechIntensity,
  recentContents: string[] = []
): string | null {
  const normalized = content.trim();

  if (!normalized) {
    return "内容不能为空。";
  }

  if (normalized.length > maxLengthForIntensity(intensity)) {
    return "发言太长，不像真实玩家的临场发言。";
  }

  if (containsForbiddenWord(normalized, forbiddenWords)) {
    return "不能直接说出词牌或明显答案。";
  }

  if (nonPlayerPhrases.some((phrase) => normalized.includes(phrase))) {
    return "发言不能像模型分析或系统说明。";
  }

  if (isRepeatedText(normalized, recentContents)) {
    return "发言和前面内容太重复。";
  }

  return null;
}

export function containsForbiddenWord(content: string, words: string[]): boolean {
  return words.filter(Boolean).some((word) => content.includes(word));
}

export function cleanAIText(content: string): string {
  return content
    // Remove thinking/reasoning XML blocks (various formats)
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, "")
    .replace(/<reasoning>[\s\S]*?<\/reasoning>/gi, "")
    .replace(/<thought>[\s\S]*?<\/thought>/gi, "")
    .replace(/<analysis>[\s\S]*?<\/analysis>/gi, "")
    // Remove markdown code blocks
    .replace(/^```(?:json|text)?\s*/i, "")
    .replace(/```$/g, "")
    // Remove role prefixes
    .replace(/^(AI\s*\d+|玩家|我方|发言|回复|助手|assistant)[：: \t]*/gim, "")
    // Filter out analysis/thinking lines
    .split("\n")
    .filter(line => {
      const t = line.trim();
      if (!t) return false;
      // English thinking patterns
      if (/^(Let me|I need|I should|First,|Then,|The user|Based on|Looking at|Analyzing|This is|My response)/i.test(t)) return false;
      // Chinese thinking patterns (be specific, don't over-filter)
      if (/^(我需要|让我来分析|根据记录|综合来看|分析一下[:：]|思考[:：]|推理[:：]|第一步|第二步)/.test(t)) return false;
      return true;
    })
    .join(" ")
    // Normalize whitespace
    .replace(/\s+/g, " ")
    .trim()
    // Remove surrounding quotes (ASCII and smart)
    .replace(/^["“”‘’]+|["“”‘’]+$/g, "")
    .trim()
    .slice(0, 96);
}

export function isRepeatedText(content: string, recentContents: string[]): boolean {
  const normalized = normalizeForRepeat(content);
  if (normalized.length < 8) return false;

  return recentContents
    .map(normalizeForRepeat)
    .filter((item) => item.length >= 8)
    .some((item) => item === normalized || overlapRatio(item, normalized) >= 0.82);
}

function normalizeForRepeat(content: string): string {
  return content.replace(/[，。！？、,.!?\s]/g, "").trim();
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

function maxLengthForIntensity(intensity?: SpeechIntensity): number {
  if (intensity === "vague") return 48;
  if (intensity === "medium") return 58;
  return 72;
}
