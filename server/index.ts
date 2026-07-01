import cors from "cors";
import express from "express";
import { existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadAIConfig } from "./ai/ai-config";
import { AIOrchestrator } from "./ai/ai-orchestrator.service";
import { MockAIProvider } from "./ai/mock-ai-provider";
import { OpenAICompatibleProvider } from "./ai/openai-ai-provider";
import { loadLocalEnv } from "./config/load-env";
import { GameController, handleError } from "./controllers/game.controller";
import { RoomController } from "./controllers/room.controller";
import { createAuthMiddleware } from "./middleware/auth.middleware";
import { MemoryGameRepository } from "./repositories/memory-game.repository";
import { MemoryRoomRepository } from "./repositories/memory-room.repository";
import { createGameRouter } from "./routes/game.routes";
import { createRoomRouter } from "./routes/room.routes";
import { GameService } from "./services/game.service";

loadLocalEnv(".env");
loadLocalEnv(".env.local");

const app = express();
const port = Number(process.env.PORT ?? 8787);
const aiConfig = loadAIConfig();

const repository = new MemoryGameRepository();
const roomRepository = new MemoryRoomRepository();
const provider = aiConfig.provider === "openai" ? new OpenAICompatibleProvider(aiConfig) : new MockAIProvider();
const ai = new AIOrchestrator(provider);
const gameService = new GameService(repository, ai, roomRepository);
const gameController = new GameController(gameService);
const roomController = new RoomController(roomRepository, gameService);

app.use(cors());
app.use(express.json());
const authMiddleware = createAuthMiddleware(repository, roomRepository);
app.use("/api", createGameRouter(gameController, authMiddleware));
app.use("/api", createRoomRouter(roomController));

// Serve built frontend in production
const distPath = resolve(dirname(fileURLToPath(import.meta.url)), "../../dist");
if (existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get(/^\/(?!api\/).*/, (_req, res) => {
    res.sendFile(resolve(distPath, "index.html"));
  });
}

app.use(handleError);

app.listen(port, "0.0.0.0", () => {
  console.log(`Server listening at http://0.0.0.0:${port}`);
  console.log(`AI provider: ${aiConfig.provider}`);
});
