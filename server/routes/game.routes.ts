import { Router, type RequestHandler } from "express";
import type { GameController } from "../controllers/game.controller";

export function createGameRouter(
  controller: GameController,
  authMiddleware?: RequestHandler
): Router {
  const router = Router();

  router.post("/game/create", controller.create);

  const auth = authMiddleware ?? passThrough;
  router.get("/game/:gameId", auth, controller.get);
  router.post("/game/:gameId/speech", auth, controller.speech);
  router.post("/game/:gameId/discussion", auth, controller.discussion);
  router.post("/game/:gameId/vote", auth, controller.vote);
  router.post("/game/:gameId/start", auth, controller.start);
  router.post("/game/:gameId/assist", auth, controller.assist);
  router.post("/game/:gameId/restart", auth, controller.restart);
  router.get("/game/:gameId/result", auth, controller.result);

  return router;
}

const passThrough: RequestHandler = (_req, _res, next) => next();

