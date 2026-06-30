import assert from "node:assert/strict";
import { loadAIConfig } from "./ai-config";
import { cleanAIText, isRepeatedText, validatePlayerText } from "./ai-output-validator";
import { buildHumanLikeSpeechMessages, buildSpeechMessages, buildVoteMessages } from "./ai-prompts";
import { parseVoteTargetId } from "./openai-ai-provider";
import { AIOrchestrator } from "./ai-orchestrator.service";
import type { AIProvider } from "./ai-provider";
import type { AIDiscussionInput, AIHumanLikeSpeechInput, AISpeechInput, AIVoteInput } from "./ai-types";
import { GameService, shufflePlayers } from "../services/game.service";
import type { GameRepository } from "../repositories/game.repository";
import type { GameSession } from "../../shared/game-types";

const speechInput: AISpeechInput = {
  role: "civilian",
  word: "牛奶",
  round: 1,
  intensity: "vague",
  selfPlayerId: "ai_2",
  alivePlayers: [
    { id: "human_1", name: "你", type: "human", alive: true },
    { id: "ai_1", name: "AI 1", type: "ai", alive: true },
    { id: "ai_2", name: "AI 2", type: "ai", alive: true },
    { id: "ai_3", name: "AI 3", type: "ai", alive: true }
  ],
  speechHistory: [],
  discussionHistory: [],
  voteHistory: []
};

const voteInput: AIVoteInput = {
  ...speechInput,
  candidates: [{ id: "human_1", name: "你", type: "human", alive: true }]
};

assert.equal(parseVoteTargetId('{"targetId":"ai_2"}'), "ai_2");
assert.equal(parseVoteTargetId("我投 ai_3"), "ai_3");
assert.equal(parseVoteTargetId("p2"), "p2");

assert.equal(cleanAIText("  “我先观察一下” "), "我先观察一下");
assert.equal(cleanAIText("AI 2：我先保守一点"), "我先保守一点");
assert.equal(validatePlayerText("这个答案是牛奶", ["牛奶"], "specific"), "不能直接说出词牌或明显答案。");
assert.equal(validatePlayerText("它是白色的", ["牛奶"], "vague"), null);
assert.equal(validatePlayerText("Thinking Process: 我先分析", ["牛奶"], "specific"), "发言不能像模型分析或系统说明。");
assert.equal(validatePlayerText("我是 AI，我来伪装", [], "specific"), "发言不能像模型分析或系统说明。");
assert.equal(validatePlayerText("我先说保守点，它挺日常的", ["牛奶"], "vague"), null);

assert.equal(isRepeatedText("我先说保守点，它挺日常的", ["我先说保守点，它挺日常的"]), true);
assert.equal(isRepeatedText("我觉得这个更偏生活里常见的东西", ["我先说保守点，它挺日常的"]), false);

const speechSystemPrompt = buildSpeechMessages(speechInput)[0].content;
assert.ok(speechSystemPrompt.includes("当前你是：AI 2"));
assert.ok(speechSystemPrompt.includes("不要代替其他玩家说话"));
assert.ok(speechSystemPrompt.includes("不要重复自己或其他玩家刚说过的原句"));
assert.ok(speechSystemPrompt.includes("不要说“我词”"));
assert.ok(buildVoteMessages(voteInput)[0].content.includes("{\"targetId\":\"候选玩家ID\"}"));

const humanLikePrompt = buildHumanLikeSpeechMessages({
  selfPlayerId: "p2",
  alivePlayers: [
    { id: "p1", name: "玩家 1", type: "human", alive: true },
    { id: "p2", name: "玩家 2", type: "ai", alive: true }
  ],
  speechHistory: [],
  voteHistory: []
})[0].content;
assert.ok(humanLikePrompt.includes("你是隐藏在 4 个玩家中的 AI"));
assert.ok(humanLikePrompt.includes("伪装成真人玩家"));
assert.ok(humanLikePrompt.includes("不要自称 AI"));

assert.deepEqual(
  shufflePlayers(["ai_1", "ai_2", "ai_3"], createFixedRandom([0.1, 0.8])),
  ["ai_3", "ai_2", "ai_1"]
);

const config = loadAIConfig({
  AI_PROVIDER: "openai",
  OPENAI_API_KEY: "test-key",
  OPENAI_MODEL: "base-model",
  OPENAI_VOTE_MODEL: "vote-model",
  AI_TIMEOUT_MS: "3000"
});
assert.equal(config.provider, "openai");
assert.equal(config.speechModel, "base-model");
assert.equal(config.discussionModel, "base-model");
assert.equal(config.voteModel, "vote-model");
assert.equal(config.timeoutMs, 3000);

async function testWhoIsAIFlow() {
  const repository = new MemoryRepository();
  const service = new GameService(repository, new AIOrchestrator(new FixedAIProvider()));
  const game = await service.createGame("who_is_ai");

  assert.equal(game.mode, "who_is_ai");
  assert.equal(game.players.length, 4);
  assert.ok(game.players.every((player) => player.type === "human"));
  assert.equal(game.yourWord, "找出隐藏的 AI");

  let current = game;
  while (current.status === "speaking") {
    const currentPlayer = current.players.find((player) => player.id === current.currentTurnPlayerId);
    assert.ok(currentPlayer, "应该存在当前发言玩家");
    current = await service.submitSpeech(current.gameId, current.currentTurnPlayerId ?? "", `${currentPlayer.name} 先说一句普通看法`);
  }

  assert.equal(current.status, "voting");
  const privateGame = await repository.get(current.gameId);
  assert.ok(privateGame?.aiPlayerId, "私有状态应该记录隐藏 AI");
  assert.ok(privateGame.players.find((player) => player.id === privateGame.aiPlayerId)?.type === "ai");
  assert.ok(current.players.every((player) => player.type === "human"), "结算前公共状态不应暴露 AI");

  const aiPlayerId = privateGame.aiPlayerId;
  while (current.status === "voting") {
    const voterId = current.currentVotePlayerId;
    assert.ok(voterId, "应该存在当前投票玩家");
    current = await service.submitVote(current.gameId, voterId, aiPlayerId);
  }

  assert.equal(current.status, "ended");
  assert.equal(current.winner, "humans");
  assert.equal(current.players.find((player) => player.id === aiPlayerId)?.type, "ai");
}

function createFixedRandom(values: number[]): () => number {
  let index = 0;
  return () => values[index++] ?? 0;
}

class MemoryRepository implements GameRepository {
  private readonly games = new Map<string, GameSession>();

  async create(game: GameSession): Promise<GameSession> {
    this.games.set(game.id, game);
    return game;
  }

  async get(gameId: string): Promise<GameSession | null> {
    return this.games.get(gameId) ?? null;
  }

  async save(game: GameSession): Promise<GameSession> {
    this.games.set(game.id, game);
    return game;
  }
}

class FixedAIProvider implements AIProvider {
  async generateSpeech(_input: AISpeechInput): Promise<string> {
    return "我先说保守点，这个挺日常的。";
  }

  async generateDiscussion(_input: AIDiscussionInput): Promise<string> {
    return "我先看大家后面怎么投。";
  }

  async generateVote(input: AIVoteInput): Promise<string> {
    return input.candidates[0]?.id ?? "";
  }

  async generateHumanLikeSpeech(_input: AIHumanLikeSpeechInput): Promise<string> {
    return "我刚才有点走神，先听大家说。";
  }
}

await testWhoIsAIFlow();

console.log("AI provider tests passed");
