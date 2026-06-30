import cors from "cors";
import express from "express";
import { loadAIConfig } from "./ai/ai-config";
import { AIOrchestrator } from "./ai/ai-orchestrator.service";
import { MockAIProvider } from "./ai/mock-ai-provider";
import { OpenAICompatibleProvider } from "./ai/openai-ai-provider";
import { loadLocalEnv } from "./config/load-env";
import { GameController, handleError } from "./controllers/game.controller";
import { MemoryGameRepository } from "./repositories/memory-game.repository";
import { createGameRouter } from "./routes/game.routes";
import { GameService } from "./services/game.service";

loadLocalEnv();

const app = express();
const port = Number(process.env.PORT ?? 8787);
const aiConfig = loadAIConfig();

const repository = new MemoryGameRepository();
const provider = aiConfig.provider === "openai" ? new OpenAICompatibleProvider(aiConfig) : new MockAIProvider();
const ai = new AIOrchestrator(provider);
const gameService = new GameService(repository, ai);
const gameController = new GameController(gameService);

app.use(cors());
app.use(express.json());
app.use("/api", createGameRouter(gameController));
app.use(handleError);

app.listen(port, () => {
  console.log(`API server listening at http://localhost:${port}`);
  console.log(`AI provider: ${aiConfig.provider}`);
});
