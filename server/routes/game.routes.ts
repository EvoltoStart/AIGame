import { Router } from "express";
import type { GameController } from "../controllers/game.controller";

export function createGameRouter(controller: GameController): Router {
  const router = Router();

  router.post("/game/create", controller.create);
  router.get("/game/:gameId", controller.get);
  router.post("/game/:gameId/speech", controller.speech);
  router.post("/game/:gameId/discussion", controller.discussion);
  router.post("/game/:gameId/vote", controller.vote);
  router.get("/game/:gameId/result", controller.result);

  return router;
}
