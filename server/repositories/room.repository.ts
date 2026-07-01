import type { Room } from "../../shared/room-types";

export interface RoomRepository {
  create(room: Room): Promise<Room>;
  get(roomCode: string): Promise<Room | null>;
  save(room: Room): Promise<Room>;
  remove(roomCode: string): Promise<void>;
}
