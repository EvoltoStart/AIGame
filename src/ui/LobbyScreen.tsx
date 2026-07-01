import { useEffect, useState } from "react";
import { Play, Users, LogIn } from "lucide-react";
import type { GameMode, PublicGameState } from "../types/game";
import { roomApi, saveSession } from "../api/room-api";
import { gameApi } from "../api/game-api";

interface LobbyScreenProps {
  mode: GameMode;
  setMode: (mode: GameMode) => void;
  loading: boolean;
  onStartSinglePlayer: () => void;
  onGameReady: (game: PublicGameState) => void;
}

function getRoomFromURL(): string {
  const params = new URLSearchParams(window.location.search);
  return params.get("room") ?? "";
}

export function LobbyScreen({ mode, setMode, loading, onStartSinglePlayer, onGameReady }: LobbyScreenProps) {
  const [playerName, setPlayerName] = useState("");
  const roomFromURL = getRoomFromURL();
  const [roomView, setRoomView] = useState<"idle" | "create" | "join">(roomFromURL ? "join" : "idle");
  const [joinCode, setJoinCode] = useState(roomFromURL);
  const [humanCount, setHumanCount] = useState(3);
  const [aiCount, setAiCount] = useState(1);
  const [error, setError] = useState("");

  // When URL has room code, auto-switch to who_is_ai + join view
  useEffect(() => {
    if (roomFromURL) {
      setMode("who_is_ai");
    }
  }, [roomFromURL, setMode]);

  async function handleCreateRoom() {
    const name = playerName.trim().slice(0, 12);
    if (!name) {
      setError("请输入你的玩家名称。");
      return;
    }
    setError("");
    try {
      const roomData = await roomApi.createRoom(name, humanCount, aiCount);
      saveSession({
        playerId: roomData.playerId,
        secret: roomData.secret,
        playerName: roomData.name,
        roomCode: roomData.roomCode,
        isHost: true
      });
      // Game was created server-side; fetch it
      const game = await gameApi.getGame(roomData.gameId!, roomData.playerId, roomData.secret);
      onGameReady(game);
    } catch (err) {
      setError(err instanceof Error ? err.message : "创建房间失败");
    }
  }

  async function handleJoinRoom() {
    const name = playerName.trim().slice(0, 12);
    const code = joinCode.trim();
    if (!name) {
      setError("请输入你的玩家名称。");
      return;
    }
    if (code.length !== 4 || isNaN(Number(code))) {
      setError("请输入正确的 4 位房间码。");
      return;
    }
    setError("");
    try {
      const joinData = await roomApi.joinRoom(code, name);
      saveSession({
        playerId: joinData.playerId,
        secret: joinData.secret,
        playerName: joinData.name,
        roomCode: joinData.roomCode,
        isHost: false
      });
      if (joinData.gameId) {
        const game = await gameApi.getGame(joinData.gameId, joinData.playerId, joinData.secret);
        onGameReady(game);
      } else {
        setError("房间尚未创建游戏，请等待房主操作。");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "加入房间失败");
    }
  }

  return (
    <main className="arcade-shell start-shell">
      <section className="start-panel">
        <div className="start-table" aria-hidden="true">
          <div className="orbit-card orbit-one">卧</div>
          <div className="orbit-card orbit-two">人</div>
          <div className="orbit-card orbit-three">AI</div>
          <div className="neon-table-core" />
        </div>
        <div className="start-copy">
          <p className="eyebrow">PIXEL TABLE</p>
          <h1>{mode === "who_is_ai" ? "谁是 AI" : "谁是卧底"}</h1>
          <p>
            {mode === "who_is_ai"
              ? "3 个真人 + 1 个隐藏 AI，各自用手机/电脑加入房间，找出 AI！"
              : "坐上霓虹圆桌，和 3 个 AI 玩家轮流发言、互相质疑、投票淘汰。"}
          </p>
          <div className="mode-switch" role="group" aria-label="游戏模式">
            <button type="button" className={mode === "undercover" ? "active" : ""} onClick={() => { setMode("undercover"); setRoomView("idle"); }}>
              谁是卧底
            </button>
            <button type="button" className={mode === "who_is_ai" ? "active" : ""} onClick={() => setMode("who_is_ai")}>
              谁是 AI
            </button>
          </div>

          {mode === "undercover" ? (
            <button className="primary-button" type="button" onClick={onStartSinglePlayer} disabled={loading}>
              <Play size={19} />
              {loading ? "正在开局" : "开始游戏"}
            </button>
          ) : roomView === "idle" ? (
            <div className="room-actions">
              <input
                className="room-input"
                type="text"
                placeholder="输入你的玩家名（最多12字）"
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                maxLength={12}
              />
              <div className="human-count-row">
                <label className="human-count-label">
                  真人
                  <input
                    className="count-input"
                    type="number"
                    min={1}
                    max={8}
                    value={humanCount}
                    onChange={(e) => setHumanCount(Math.max(1, Math.min(8, Number(e.target.value) || 1)))}
                  />
                </label>
                <label className="human-count-label">
                  AI
                  <input
                    className="count-input"
                    type="number"
                    min={1}
                    max={8}
                    value={aiCount}
                    onChange={(e) => setAiCount(Math.max(1, Math.min(8, Number(e.target.value) || 1)))}
                  />
                </label>
              </div>
              <div className="room-buttons">
                <button className="primary-button" type="button" onClick={handleCreateRoom} disabled={loading}>
                  <Users size={19} />
                  创建房间（{humanCount + aiCount}人局）
                </button>
                <button className="ghost-button" type="button" onClick={() => setRoomView("join")}>
                  <LogIn size={19} />
                  加入房间
                </button>
              </div>
            </div>
          ) : roomView === "join" ? (
            <div className="room-actions">
              {roomFromURL ? (
                <p style={{ margin: 0, color: "var(--cyan)", fontSize: 13, fontWeight: 700 }}>
                  房间 <strong style={{ color: "var(--coin)", fontSize: 22, letterSpacing: 3 }}>{roomFromURL}</strong>
                </p>
              ) : (
                <input
                  className="room-input room-code-input"
                  type="text"
                  inputMode="numeric"
                  placeholder="输入 4 位房间码"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.replace(/\D/g, "").slice(0, 4))}
                  maxLength={4}
                />
              )}
              <input
                className="room-input"
                type="text"
                placeholder="输入你的玩家名（最多12字）"
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                maxLength={12}
              />
              <div className="room-buttons">
                <button className="primary-button" type="button" onClick={handleJoinRoom} disabled={loading}>
                  <LogIn size={19} />
                  加入
                </button>
                <button className="ghost-button" type="button" onClick={() => { setRoomView("idle"); setError(""); }}>
                  返回
                </button>
              </div>
            </div>
          ) : null}

          {error && <p className="room-error">{error}</p>}
        </div>
      </section>
    </main>
  );
}
