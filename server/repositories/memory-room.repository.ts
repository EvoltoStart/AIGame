import type { Room } from "../../shared/room-types";
import type { RoomRepository } from "./room.repository";

const ROOM_TTL_MS = 30 * 60 * 1000; // 30 minutes

export class MemoryRoomRepository implements RoomRepository {
  private rooms = new Map<string, Room>();
  private cleanupTimer: ReturnType<typeof setInterval>;

  constructor() {
    // Clean up expired rooms every 5 minutes
    this.cleanupTimer = setInterval(() => this.cleanup(), 5 * 60 * 1000);
  }

  async create(room: Room): Promise<Room> {
    this.rooms.set(room.roomCode, room);
    return room;
  }

  async get(roomCode: string): Promise<Room | null> {
    const room = this.rooms.get(roomCode);
    if (!room) return null;
    // Update timestamp on access to keep active rooms alive
    room.updatedAt = new Date().toISOString();
    return room;
  }

  async save(room: Room): Promise<Room> {
    this.rooms.set(room.roomCode, room);
    return room;
  }

  async remove(roomCode: string): Promise<void> {
    this.rooms.delete(roomCode);
  }

  private cleanup(): void {
    const now = Date.now();
    for (const [code, room] of this.rooms) {
      const updated = new Date(room.updatedAt).getTime();
      if (now - updated > ROOM_TTL_MS) {
        console.log(`[Room] 清理过期房间: ${code}`);
        this.rooms.delete(code);
      }
    }
  }

  /** Stop cleanup timer (call on server shutdown) */
  destroy(): void {
    clearInterval(this.cleanupTimer);
  }
}
