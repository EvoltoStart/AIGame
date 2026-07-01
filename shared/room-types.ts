export interface RoomPlayer {
  id: string;
  name: string;
  secret: string;
  isHost: boolean;
  joinedAt: string;
}

export interface Room {
  roomCode: string;
  hostPlayerId: string;
  players: RoomPlayer[];
  gameId?: string;
  maxHumans: number;
  topic: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateRoomResponse {
  roomCode: string;
  playerId: string;
  secret: string;
  name: string;
  isHost: true;
  gameId: string;
}

export interface JoinRoomResponse {
  roomCode: string;
  playerId: string;
  secret: string;
  name: string;
  isHost: false;
  gameId?: string;
}

export interface RoomStateResponse {
  roomCode: string;
  players: Array<{ id: string; name: string; isHost: boolean }>;
  gameId?: string;
  topic: string;
}
