import type { AIAssistInput, AIDiscussionInput, AIHumanLikeSpeechInput, AIPublicPlayer, AISpeechInput, AIVoteInput } from "./ai-types";
import type { AIProvider } from "./ai-provider";

const vagueLines = [
  "这个东西在生活里挺常见的。",
  "大多数人应该都知道它。",
  "它不是特别冷门的东西。",
  "它和日常习惯有点关系。"
];

const mediumLines = [
  "它经常和一些固定习惯有关。",
  "它在日常场景里出现频率不低。",
  "不同人对它的接触方式不太一样。",
  "它通常会和普通生活消费有关。"
];

const specificCivilianLines = [
  "我觉得它更偏日常需求，不是特别稀有的东西。",
  "它一般不会让人觉得特别陌生。",
  "前面有人说得太空，我会先观察这个方向。",
  "我更在意谁一直没有给出有效信息。"
];

const specificUndercoverLines = [
  "它和日常场景联系很强，但每个人理解可能不一样。",
  "我更关注谁前后描述突然变了方向。",
  "这个东西本身不难猜，难点是别被带偏。",
  "我觉得现在应该看谁一直不愿意给有效信息。"
];

const firstRoundHumanLikeLines = [
  "我一般会先看当时心情吧。",
  "这个问题我还真有点纠结。",
  "我平时其实挺随意的。",
  "我会先按自己的习惯来。"
];

const questioningHumanLikeLines = [
  "我有点怀疑刚才说得太稳的人。",
  "我觉得前后有点不太一致。",
  "我先不急着定，想再看一眼。",
  "刚才那句听着有点像套话。"
];

export class MockAIProvider implements AIProvider {
  async generateSpeech(input: AISpeechInput): Promise<string> {
    if (input.intensity === "vague") return pickLine(vagueLines, input.selfPlayerId, input.round);
    if (input.intensity === "medium") return pickLine(mediumLines, input.selfPlayerId, input.round);
    return pickLine(input.role === "undercover" ? specificUndercoverLines : specificCivilianLines, input.selfPlayerId, input.round);
  }

  async generateDiscussion(input: AIDiscussionInput): Promise<string> {
    const target = chooseSuspicionTarget(input.alivePlayers, input.selfPlayerId);
    if (!target) return "我现在还没有特别明确的判断。";

    if (input.role === "undercover") {
      return `${target.name}刚才的方向有点突然，我觉得不能只盯着说话谨慎的人。`;
    }

    return `${target.name}的信息量一直偏少，我会先把这个点记下来。`;
  }

  async generateVote(input: AIVoteInput): Promise<string> {
    const aiCandidate = input.candidates.find((candidate) => candidate.type === "ai");
    return aiCandidate?.id ?? input.candidates[0]?.id ?? "";
  }

  async generateHumanLikeSpeech(input: AIHumanLikeSpeechInput): Promise<string> {
    const lines = input.phase === "questioning" ? questioningHumanLikeLines : firstRoundHumanLikeLines;
    return pickLine(lines, input.selfPlayerId, input.speechHistory.length + 1);
  }

  async generateAssist(_input: AIAssistInput): Promise<string> {
    return "我先听听，感觉这个方向有点意思。";
  }

  async generateTopic(): Promise<string> {
    const pool = ["周末只剩半天怎么安排？", "你最常用的 App 是什么？", "你算社恐还是社牛？"];
    return pool[Math.floor(Math.random() * pool.length)];
  }
}

function chooseSuspicionTarget(players: AIPublicPlayer[], selfPlayerId: string): AIPublicPlayer | null {
  const candidates = players.filter((player) => player.id !== selfPlayerId);
  if (candidates.length === 0) return null;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function pickLine(lines: string[], playerId: string, round: number): string {
  const number = Number(playerId.replace(/\D/g, "")) || 0;
  return lines[(number + round) % lines.length];
}
