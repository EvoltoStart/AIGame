import cors from "cors";
import express from "express";
import { createServer as createHttpsServer } from "node:https";
import { existsSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadAIConfig } from "./ai/ai-config";
import { AIOrchestrator } from "./ai/ai-orchestrator.service";
import { MockAIProvider } from "./ai/mock-ai-provider";
import { OpenAICompatibleProvider } from "./ai/openai-ai-provider";
import { appConfig } from "./config/app-config";
import { GameController, handleError } from "./controllers/game.controller";
import { RoomController } from "./controllers/room.controller";
import { VoiceController } from "./controllers/voice.controller";
import { createAuthMiddleware } from "./middleware/auth.middleware";
import { MemoryGameRepository } from "./repositories/memory-game.repository";
import { MemoryRoomRepository } from "./repositories/memory-room.repository";
import { createGameRouter } from "./routes/game.routes";
import { createRoomRouter } from "./routes/room.routes";
import { createVoiceRouter } from "./routes/voice.routes";
import { GameService } from "./services/game.service";
import { OpenAICompatibleASRProvider } from "./voice/openai-asr-provider";

const app = express();
const port = appConfig.port;
const aiConfig = loadAIConfig();

const repository = new MemoryGameRepository();
const roomRepository = new MemoryRoomRepository();
const provider = aiConfig.provider === "openai" ? new OpenAICompatibleProvider(aiConfig) : new MockAIProvider();
const ai = new AIOrchestrator(provider);
const gameService = new GameService(repository, ai, roomRepository);
const gameController = new GameController(gameService);
const roomController = new RoomController(roomRepository, gameService);
const asrProvider = appConfig.voice.stt.provider === "openai" ? new OpenAICompatibleASRProvider(appConfig.voice.stt) : undefined;
const voiceController = new VoiceController(appConfig.voice, asrProvider);

app.use(cors());
app.use(express.json());
const authMiddleware = createAuthMiddleware(repository, roomRepository);
app.use("/api", createVoiceRouter(voiceController, appConfig.voice));
app.use("/api", createGameRouter(gameController, authMiddleware));
app.use("/api", createRoomRouter(roomController));

// Serve built frontend in production
const distPath = resolve(dirname(fileURLToPath(import.meta.url)), "../dist");
if (existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get(/^\/(?!api\/).*/, (_req, res) => {
    res.sendFile(resolve(distPath, "index.html"));
  });
}

app.use(handleError);

app.listen(port, "0.0.0.0", () => {
  console.log(`HTTP server listening at http://0.0.0.0:${port}`);
  console.log(`AI provider: ${aiConfig.provider}`);
});

// Optional HTTPS on port 8443 if TLS cert mounted at /certs
const certDir = "/certs";
const certPath = resolve(certDir, "tls.crt");
const keyPath = resolve(certDir, "tls.key");
if (existsSync(certPath) && existsSync(keyPath)) {
  const httpsServer = createHttpsServer(
    { cert: readFileSync(certPath), key: readFileSync(keyPath) },
    app
  );
  httpsServer.listen(8443, "0.0.0.0", () => {
    console.log("HTTPS server listening at https://0.0.0.0:8443");
  });
}
