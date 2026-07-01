import { useEffect, useRef, useState } from "react";
import { Play, Copy, Users, Check } from "lucide-react";
import { roomApi, loadSession, clearSession } from "../api/room-api";
import type { PublicGameState } from "../types/game";
import { gameApi } from "../api/game-api";

interface WaitingRoomProps {
  onGameStart: (game: PublicGameState) => void;
  onBack: () => void;
}

export function WaitingRoom({ onGameStart, onBack }: WaitingRoomProps) {
  const session = loadSession();
  const [players, setPlayers] = useState<Array<{ id: string; name: string; isHost: boolean }>>([]);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const startedRef = useRef(false);

  const isHost = session?.isHost ?? false;
  const roomCode = session?.roomCode ?? "";
  const playerId = session?.playerId ?? "";
  const secret = session?.secret ?? "";

  // Poll for room state
  useEffect(() => {
    if (!roomCode) return;

    let active = true;

    async function poll() {
      if (!active || startedRef.current) return;
      try {
        const state = await roomApi.getRoomState(roomCode);
        if (!active) return;
        setPlayers(state.players);

        // If game already started, join it (non-host only)
        if (state.gameId && !isHost && !startedRef.current) {
          startedRef.current = true;
          const game = await gameApi.getGame(state.gameId, playerId, secret);
          if (active) onGameStart(game);
        }
      } catch {
        // silent fail on poll
      }
    }

    poll();
    const interval = setInterval(poll, 2000);
    return () => { active = false; clearInterval(interval); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomCode, isHost, playerId, secret]);

  async function handleStartGame() {
    if (!isHost || startedRef.current) return;
    startedRef.current = true;
    setLoading(true);
    setError("");

    try {
      const game = await gameApi.createGame("who_is_ai", roomCode, playerId);
      onGameStart(game);
    } catch (err) {
      startedRef.current = false;
      setError(err instanceof Error ? err.message : "开始游戏失败");
      setLoading(false);
    }
  }

  function handleCopy() {
    async function doCopy() {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(roomCode);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = roomCode;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }
    }

    doCopy().then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => {
      // copy failed silently
    });
  }

  function handleLeave() {
    clearSession();
    onBack();
  }

  if (!session) {
    return (
      <main className="arcade-shell start-shell">
        <section className="start-panel">
          <p>会话已过期，请返回重新创建或加入房间。</p>
          <button className="primary-button" type="button" onClick={onBack}>返回</button>
        </section>
      </main>
    );
  }

  return (
    <main className="arcade-shell start-shell">
      <section className="start-panel waiting-panel">
        <div className="start-table" aria-hidden="true">
          <div className="orbit-card orbit-one">卧</div>
          <div className="orbit-card orbit-two">人</div>
          <div className="orbit-card orbit-three">AI</div>
          <div className="neon-table-core" />
        </div>
        <div className="start-copy">
          <p className="eyebrow">PIXEL TABLE</p>
          <h1>谁是 AI</h1>
          <p>{isHost ? "将房间码分享给其他玩家" : "等待房主开始游戏"}</p>

          <div className="room-display">
            <span className="room-code-label">房间码</span>
            <div className="room-code-big">
              <strong>{roomCode}</strong>
              <button className="ghost-button compact" type="button" onClick={handleCopy}>
                {copied ? <Check size={16} /> : <Copy size={16} />}
                {copied ? "已复制" : "复制"}
              </button>
            </div>
          </div>

          <div className="player-list">
            <div className="player-list-title">
              <Users size={18} />
              <span>玩家列表 ({players.length}/3)</span>
            </div>
            {players.map((p) => (
              <div className={`player-list-item ${p.isHost ? "is-host" : ""}`} key={p.id}>
                <span>{p.name}</span>
                {p.isHost && <span className="host-badge">房主</span>}
              </div>
            ))}
            {players.length < 3 && (
              <div className="player-list-item empty-slot">
                <span>等待玩家加入...</span>
              </div>
            )}
          </div>

          {isHost ? (
            <button className="primary-button" type="button" onClick={handleStartGame} disabled={loading || players.length < 3}>
              <Play size={19} />
              {loading ? "正在开局" : players.length < 3 ? `还需 ${3 - players.length} 名玩家` : "开始游戏"}
            </button>
          ) : (
            <p className="waiting-hint">等待房主开始游戏...</p>
          )}

          <button className="ghost-button compact" type="button" onClick={handleLeave}>
            离开房间
          </button>

          {error && <p className="room-error">{error}</p>}
        </div>
      </section>
    </main>
  );
}
