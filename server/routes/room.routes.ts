import { Router } from "express";
import type { RoomController } from "../controllers/room.controller";

export function createRoomRouter(controller: RoomController): Router {
  const router = Router();

  router.post("/room/create", controller.create);
  router.post("/room/join", controller.join);
  router.get("/room/topic", controller.topic);
  router.get("/room/:roomCode", controller.state);

  return router;
}
