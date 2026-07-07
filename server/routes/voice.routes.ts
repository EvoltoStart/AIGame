import express, { Router } from "express";
import type { VoiceController } from "../controllers/voice.controller";
import type { VoiceConfig } from "../config/app-config";

export function createVoiceRouter(controller: VoiceController, config: VoiceConfig): Router {
  const router = Router();

  router.post(
    "/voice/transcribe",
    express.raw({
      type: ["audio/*", "application/octet-stream"],
      limit: config.stt.maxAudioBytes
    }),
    controller.transcribe
  );

  return router;
}

