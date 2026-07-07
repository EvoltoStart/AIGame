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
import type { RoomRepository } from "../repositories/room.repository";
import type { Room } from "../../shared/room-types";
import type { GameSession } from "../../shared/game-types";
import { VoiceController } from "../controllers/voice.controller";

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
assert.ok(speechSystemPrompt.includes('AI 2'));
assert.ok(speechSystemPrompt.includes('不要重复别人刚说过的话'));
assert.ok(speechSystemPrompt.includes('绝对禁止说出自己的词牌'));
assert.ok(speechSystemPrompt.includes('当前场上玩家'));
assert.ok(!speechSystemPrompt.includes('小林'));
assert.ok(!speechSystemPrompt.includes('阿北'));
const voteSys = buildVoteMessages(voteInput)[0].content;
assert.ok(voteSys.includes('targetId'));

const humanLikePrompt = buildHumanLikeSpeechMessages({
  selfPlayerId: 'p2',
  topic: '周末只剩半天',
  phase: 'speaking',
  alivePlayers: [
    { id: 'p1', name: 'player1', type: 'human', alive: true },
    { id: 'p2', name: 'player2', type: 'ai', alive: true }
  ],
  speechHistory: [],
  voteHistory: []
})[0].content;
assert.ok(humanLikePrompt.includes('藏了一个AI'));
assert.ok(humanLikePrompt.includes('话题是'));
assert.ok(humanLikePrompt.includes('我不是AI'));
assert.ok(humanLikePrompt.includes('你更像AI'));
assert.ok(humanLikePrompt.includes('绝对不提模型'));
assert.ok(!humanLikePrompt.includes('小林'));
assert.ok(!humanLikePrompt.includes('阿北'));

assert.deepEqual(
  shufflePlayers(["ai_1", "ai_2", "ai_3"], createFixedRandom([0.1, 0.8])),
  ["ai_3", "ai_2", "ai_1"]
);

const config = loadAIConfig({
  AI_PROVIDER: "openai",
  OPENAI_API_KEY: "test-key",
  OPENAI_MODEL: "base-model",
  OPENAI_AI_1_MODEL: "model-for-ai-1",
  OPENAI_AI_2_MODEL: "model-for-ai-2",
  OPENAI_AI_3_MODEL: "model-for-ai-3",
  OPENAI_VOTE_MODEL: "vote-model",
  AI_TIMEOUT_MS: "3000"
});
assert.equal(config.provider, "openai");
assert.equal(config.speechModel, "base-model");
assert.equal(config.discussionModel, "base-model");
assert.equal(config.voteModel, "vote-model");
assert.deepEqual(config.playerModels, {
  ai_1: "model-for-ai-1",
  ai_2: "model-for-ai-2",
  ai_3: "model-for-ai-3"
});
assert.equal(config.timeoutMs, 3000);

async function testVoiceControllerDisabled() {
  let statusCode = 200;
  let payload: unknown = null;
  const controller = new VoiceController({
    stt: {
      provider: "browser",
      language: "zh-CN",
      timeoutMs: 15000,
      maxAudioBytes: 1024
    }
  });

  await controller.transcribe(
    {
      body: Buffer.from("test"),
      headers: { "content-type": "audio/webm" }
    } as any,
    {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(value: unknown) {
        payload = value;
        return this;
      }
    } as any
  );

  assert.equal(statusCode, 503);
  assert.deepEqual(payload, { message: "服务器语音识别未启用，请使用手动输入或浏览器语音输入。" });
}

async function testWhoIsAIFlow() {
  const repository = new MemoryRepository();
  const roomRepository = new MemoryRoomRepository();
  const roomCode = "9999";
  const hostPlayerId = `room_${roomCode}_host`;

  const room: Room = {
    roomCode,
    hostPlayerId,
    maxHumans: 3,
    topic: "测试话题",
    players: [
      { id: hostPlayerId, name: "房主", secret: "secret1", isHost: true, joinedAt: new Date().toISOString() },
      { id: `room_${roomCode}_p2`, name: "玩家2", secret: "secret2", isHost: false, joinedAt: new Date().toISOString() },
      { id: `room_${roomCode}_p3`, name: "玩家3", secret: "secret3", isHost: false, joinedAt: new Date().toISOString() }
    ],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  await roomRepository.create(room);

  const service = new GameService(repository, new AIOrchestrator(new FixedAIProvider()), roomRepository);
  const initialGame = await service.createGame("who_is_ai", roomCode, hostPlayerId);

  assert.equal(initialGame.mode, "who_is_ai");
  assert.ok(initialGame.players.length >= 3 && initialGame.players.length <= 5);
  assert.ok(initialGame.players.every((player) => player.type === "human"));
  assert.equal(initialGame.yourWord, "找出隐藏的 AI");
  assert.equal(initialGame.status, "preparing");

  let current = await service.startGame(initialGame.gameId, hostPlayerId);
  assert.equal(current.status, "speaking");
  const hiddenAI = current.players.find((player) => player.id === `room_${roomCode}_ai`);
  assert.ok(hiddenAI, "应该保留服务端隐藏 AI 席位");
  assert.equal(hiddenAI.type, "human", "结算前隐藏 AI 对前端仍伪装成真人");

  while (current.status === "speaking") {
    const currentPlayer = current.players.find((player) => player.id === current.currentTurnPlayerId);
    assert.ok(currentPlayer, "应该存在当前发言玩家");
    current = await service.submitSpeech(
      current.gameId,
      current.currentTurnPlayerId ?? "",
      `${currentPlayer.name} 先说一句普通看法`,
      current.currentTurnPlayerId
    );
  }

  assert.equal(current.status, "questioning");
  assert.ok(current.topic, "谁是 AI 模式应该有本局话题");

  while (current.status === "questioning") {
    const currentPlayer = current.players.find((player) => player.id === current.currentTurnPlayerId);
    assert.ok(currentPlayer, "应该存在当前追问玩家");
    current = await service.submitSpeech(
      current.gameId,
      current.currentTurnPlayerId ?? "",
      `${currentPlayer.name} 补充一句追问看法`,
      current.currentTurnPlayerId
    );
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
    current = await service.submitVote(current.gameId, voterId, aiPlayerId, voterId);
  }

  assert.equal(current.status, "ended");
  assert.equal(current.winner, "humans");
  assert.equal(current.players.find((player) => player.id === aiPlayerId)?.type, "ai");
}

async function testUndercoverSpeechReturnsBeforeAIReplies() {
  const repository = new MemoryRepository();
  const service = new GameService(repository, new AIOrchestrator(new SlowAIProvider()), new MemoryRoomRepository());
  const current = await service.createGame("undercover");

  const startedAt = Date.now();
  const afterHumanSpeech = await service.submitSpeech(current.gameId, current.playerId, "先说一个比较日常的描述");
  const durationMs = Date.now() - startedAt;

  assert.ok(durationMs < 200, `真人发言接口不应等待 AI 全部回复，实际耗时 ${durationMs}ms`);
  assert.equal(afterHumanSpeech.messages.filter((message) => message.type === "speech").length, 1);

  await waitFor(async () => {
    const updated = await service.getGame(current.gameId, current.playerId);
    return updated.messages.filter((message) => message.type === "speech").length > 1;
  });
}

function createFixedRandom(values: number[]): () => number {
  let index = 0;
  return () => values[index++] ?? 0;
}

class MemoryRoomRepository implements RoomRepository {
  private readonly rooms = new Map<string, Room>();

  async create(room: Room): Promise<Room> {
    this.rooms.set(room.roomCode, room);
    return room;
  }

  async get(roomCode: string): Promise<Room | null> {
    return this.rooms.get(roomCode) ?? null;
  }

  async save(room: Room): Promise<Room> {
    this.rooms.set(room.roomCode, room);
    return room;
  }

  async remove(roomCode: string): Promise<void> {
    this.rooms.delete(roomCode);
  }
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

class SlowAIProvider extends FixedAIProvider {
  async generateSpeech(input: AISpeechInput): Promise<string> {
    await new Promise((resolve) => setTimeout(resolve, 450));
    return super.generateSpeech(input);
  }
}

async function waitFor(predicate: () => Promise<boolean>, timeoutMs = 3000): Promise<void> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail("等待条件超时");
}

await testWhoIsAIFlow();
await testUndercoverSpeechReturnsBeforeAIReplies();
await testVoiceControllerDisabled();

console.log("AI provider tests passed");
