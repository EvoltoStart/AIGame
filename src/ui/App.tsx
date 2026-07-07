import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CircleAlert,
  Copy,
  Crown,
  EyeOff,
  MessageCircle,
  Play,
  Radar,
  RotateCcw,
  Send,
  Skull,
  Users,
  Vote
} from "lucide-react";
import { gameApi } from "../api/game-api";
import { loadSession, clearSession, saveSession, roomApi } from "../api/room-api";
import { ABSTAIN_TARGET_ID, type ChatMessage, type ClientPlayer, type GameMode, type GameResult, type GameStatus, type PublicGameState } from "../types/game";
import { LobbyScreen } from "./LobbyScreen";
import { VoiceInputButton } from "./VoiceInputButton";

type Screen = "lobby" | "playing";

export function App() {
  const [screen, setScreen] = useState<Screen>(() => {
    const session = loadSession();
    if (session?.roomCode) return "playing";
    return "lobby";
  });
  const [game, setGame] = useState<PublicGameState | null>(null);
  const [result, setResult] = useState<GameResult | null>(null);
  const [input, setInput] = useState("");
  const [selectedTarget, setSelectedTarget] = useState("");
  const [loading, setLoading] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const [visibleMessages, setVisibleMessages] = useState<ChatMessage[]>([]);
  const [activeTableMessage, setActiveTableMessage] = useState<ChatMessage | null>(null);
  const [error, setError] = useState("");
  const [selectedMode, setSelectedMode] = useState<GameMode>("undercover");

  // Get auth credentials from session
  const auth = useMemo(() => {
    const session = loadSession();
    return session ? { playerId: session.playerId, secret: session.secret } : null;
  }, [screen]);

  const human = game?.players.find((player) => player.id === game.playerId);
  const actingPlayerId = game?.mode === "who_is_ai" ? game.currentTurnPlayerId : game?.playerId;
  const votingPlayerId = game?.mode === "who_is_ai" ? game.currentVotePlayerId : game?.playerId;
  const actingPlayer = game?.players.find((player) => player.id === actingPlayerId);
  const votingPlayer = game?.players.find((player) => player.id === votingPlayerId);
  const tableMessageByPlayer = useMemo(() => buildTableMessageByPlayer(activeTableMessage), [activeTableMessage]);

  // ── 30 second turn timer ─────────────────────────────
  const TURN_SECONDS = 60;
  const isMyTurn = actingPlayerId != null && actingPlayerId === game?.playerId;
  const isMyVote = votingPlayerId != null && votingPlayerId === game?.playerId;
  const [turnExpiresAt, setTurnExpiresAt] = useState(0);
  const [timeLeft, setTimeLeft] = useState(TURN_SECONDS);

  // Reset timer when turn changes
  useEffect(() => {
    if ((isMyTurn || isMyVote) && !loading && !revealing) {
      const expires = Date.now() + TURN_SECONDS * 1000;
      setTurnExpiresAt(expires);
      setTimeLeft(TURN_SECONDS);
    } else {
      setTurnExpiresAt(0);
      setTimeLeft(TURN_SECONDS);
    }
  }, [isMyTurn, isMyVote, loading, revealing, actingPlayerId, votingPlayerId]);

  // Countdown
  useEffect(() => {
    if (!turnExpiresAt) return;
    const tick = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((turnExpiresAt - Date.now()) / 1000));
      setTimeLeft(remaining);
      if (remaining <= 0) clearInterval(tick);
    }, 200);
    return () => clearInterval(tick);
  }, [turnExpiresAt]);

  // Auto-timeout when timer hits 0
  const timeoutRef = useRef(false);
  useEffect(() => {
    if (timeLeft > 0 || !turnExpiresAt || loading || revealing || timeoutRef.current) return;
    timeoutRef.current = true;

    if (isMyVote && game) {
      voteFor(ABSTAIN_TARGET_ID);
    } else if (isMyTurn && game) {
      // Auto-submit placeholder speech
      const placeholder = "时间不够了，先过了。";
      setInput(placeholder);
      const formEvent = { preventDefault: () => {} } as FormEvent;
      submitText(formEvent);
    }
    // Reset after handling
    setTimeout(() => { timeoutRef.current = false; }, 1000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeLeft]);

  useEffect(() => {
    if (!game || game.status !== "ended" || result || revealing) return;
    gameApi.getResult(game.gameId, auth?.playerId, auth?.secret).then(setResult).catch((err: Error) => setError(err.message));
  }, [game, result, revealing, auth]);

  // Track visible message IDs in a ref to avoid poll interval restarts
  const visibleMsgIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    visibleMsgIdsRef.current = new Set(visibleMessages.map((m) => m.id));
  }, [visibleMessages]);

  // Resume game on page refresh for who_is_ai mode
  useEffect(() => {
    if (screen !== "playing" || game) return;
    const session = loadSession();
    if (!session?.roomCode) {
      setScreen("lobby");
      return;
    }

    // Try to find the game by reading room state
    roomApi.getRoomState(session.roomCode)
      .then((state) => {
        if (state.gameId) {
          return gameApi.getGame(state.gameId, session.playerId, session.secret);
        }
        return null;
      })
      .then((resumed) => {
        if (resumed) {
          setGame(resumed);
          setVisibleMessages(resumed.messages);
        } else {
          setScreen("lobby");
        }
      })
      .catch(() => setScreen("lobby"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Poll for room restart: when game ends, check if host started a new game in the same room
  useEffect(() => {
    if (!game || game.mode !== "who_is_ai" || game.status !== "ended") return;
    const session = loadSession();
    if (!session?.roomCode || session.isHost) return;

    const interval = setInterval(async () => {
      try {
        const state = await roomApi.getRoomState(session.roomCode);
        if (state.gameId && state.gameId !== game.gameId) {
          const newGame = await gameApi.getGame(state.gameId, session.playerId, session.secret);
          setResult(null);
          setInput("");
          setSelectedTarget("");
          setActiveTableMessage(null);
          setVisibleMessages(newGame.messages);
          setGame(newGame);
        }
      } catch { /* host hasn't restarted */ }
    }, 1500);

    return () => clearInterval(interval);
  }, [game?.gameId, game?.status, auth]);

  // Poll for game updates, including background AI replies.
  useEffect(() => {
    if (!game || game.status === "ended") return;
    const isPreparing = game.mode === "who_is_ai" && game.status === "preparing";

    const playerId = auth?.playerId;
    const secret = auth?.secret;
    let active = true;

    const interval = setInterval(async () => {
      if (!active || loading || revealing) return;
      try {
        const fresh = await gameApi.getGame(game.gameId, playerId, secret);
        if (!active) return;
        const hasNewMessages = fresh.messages.some((m) => !visibleMsgIdsRef.current.has(m.id));
        const statusChanged = fresh.status !== game.status
          || fresh.currentTurnPlayerId !== game.currentTurnPlayerId
          || fresh.currentVotePlayerId !== game.currentVotePlayerId;
        // During preparing, always update to show new players joining
        const playerNamesChanged = isPreparing
          && fresh.players.some(p => p.name !== game.players.find(gp => gp.id === p.id)?.name);
        if (hasNewMessages || statusChanged || playerNamesChanged) {
          await revealGameUpdate(fresh);
        } else if (isPreparing) {
          // Update game state silently during preparing (no animation needed)
          setGame(fresh);
        }
      } catch (err) {
        console.warn("[poll] getGame failed", err instanceof Error ? err.message : err);
      }
    }, isPreparing ? 1000 : game.mode === "undercover" ? 700 : 2000);

    return () => { active = false; clearInterval(interval); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.gameId, game?.mode, game?.status, game?.currentTurnPlayerId, game?.currentVotePlayerId, loading, revealing, auth]);

  async function startSinglePlayerGame() {
    await run(async () => {
      const nextGame = await gameApi.createGame(selectedMode);
      setResult(null);
      setInput("");
      setSelectedTarget("");
      setActiveTableMessage(null);
      setVisibleMessages(nextGame.messages);
      setGame(nextGame);
      setScreen("playing");
    });
  }

  const handleGameReady = useCallback((nextGame: PublicGameState) => {
    setResult(null);
    setInput("");
    setSelectedTarget("");
    setActiveTableMessage(null);
    setVisibleMessages(nextGame.messages);
    setGame(nextGame);
    setScreen("playing");
  }, []);

  async function handleAssist() {
    if (!game || loading || revealing) return;
    const session = loadSession();
    const playerId = session?.playerId ?? game.playerId;
    const secret = session?.secret;
    await run(async () => {
      const res = await gameApi.generateAssist(game.gameId, playerId, secret);
      setInput(res.text);
    });
  }

  async function handleStartGame() {
    if (!game || game.mode !== "who_is_ai" || game.status !== "preparing") return;
    const session = loadSession();
    if (!session?.isHost) return;

    await run(async () => {
      const nextGame = await gameApi.startGame(game.gameId, auth?.playerId, auth?.secret);
      await revealGameUpdate(nextGame);
    });
  }

  async function handleRestart() {
    const session = loadSession();
    // Who-is-AI: restart within the same room
    if (game?.mode === "who_is_ai") {
      if (game.status !== "ended") {
        setError("游戏尚未结束，无法重开。");
        return;
      }
      if (!session?.isHost) {
        setError("只有房主可以重开游戏。");
        return;
      }
      await run(async () => {
        const newGame = await gameApi.restartGame(game.gameId, auth?.playerId, auth?.secret);
        setResult(null);
        setInput("");
        setSelectedTarget("");
        setActiveTableMessage(null);
        setVisibleMessages(newGame.messages);
        setGame(newGame);
      });
      return;
    }

    // Undercover: go to lobby
    clearSession();
    setGame(null);
    setResult(null);
    setInput("");
    setSelectedTarget("");
    setActiveTableMessage(null);
    setVisibleMessages([]);
    setScreen("lobby");
  }

  function handleBackToLobby() {
    clearSession();
    setGame(null);
    setResult(null);
    setScreen("lobby");
  }

  async function submitText(event: FormEvent) {
    event.preventDefault();
    if (!game || !input.trim()) return;

    await run(async () => {
      const content = input.trim();
      const submitterId = game.mode === "who_is_ai" && game.status !== "freechat" ? actingPlayerId : game.playerId;
      if (!submitterId) {
        setError("尚未轮到你操作，请等待。");
        return;
      }
      const nextGame =
        game.mode === "who_is_ai"
          ? await gameApi.submitSpeech(game.gameId, submitterId, content, auth?.playerId, auth?.secret)
          : game.status === "speaking"
            ? await gameApi.submitSpeech(game.gameId, submitterId, content, auth?.playerId, auth?.secret)
            : await gameApi.submitDiscussion(game.gameId, submitterId, content, auth?.playerId, auth?.secret);
      setInput("");
      await revealGameUpdate(nextGame);
    });
  }

  async function voteFor(targetId: string) {
    setSelectedTarget(targetId);
    if (!game) return;

    const voterId = game.mode === "who_is_ai" ? votingPlayerId : game.playerId;
    if (!voterId) {
      setError("尚未轮到你投票，请等待。");
      return;
    }

    await run(async () => {
      const nextGame = await gameApi.submitVote(game.gameId, voterId, targetId, auth?.playerId, auth?.secret);
      await revealGameUpdate(nextGame);
    });
  }

  async function run(action: () => Promise<void>) {
    setLoading(true);
    setError("");
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败");
    } finally {
      setLoading(false);
    }
  }

  async function revealGameUpdate(nextGame: PublicGameState) {
    const visibleIds = new Set(visibleMessages.map((message) => message.id));
    const newMessages = nextGame.messages.filter((message) => !visibleIds.has(message.id));

    setRevealing(newMessages.length > 0);
    setGame(nextGame);

    let typingNeeded = true;  // first non-user message gets typing sim
    for (const message of newMessages) {
      const isMyMessage = message.playerId === nextGame.playerId;
      const isSpeech = message.type === "speech" || message.type === "discussion";

      try {
        // Typing simulation: only for first non-user message after a gap
        if (isSpeech && !isMyMessage && typingNeeded) {
          await wait(Math.min(300 + message.content.length * 25, 1000));
          typingNeeded = false;
        }

        setVisibleMessages((current) => [...current, message]);

        if (message.playerId && message.type !== "vote") {
          setActiveTableMessage(message);
        }

        if (isSpeech) {
          await wait(isMyMessage ? 1200 : 1500);
        } else if (message.type === "system") {
          await wait(800);
        }
      } catch {
        setVisibleMessages((current) => [...current, message]);
      }

    }

    setActiveTableMessage(null);
    setRevealing(false);

    if (nextGame.status === "ended") {
      const finalResult = await gameApi.getResult(nextGame.gameId, auth?.playerId, auth?.secret);
      setResult(finalResult);
    }
  }

  if (screen === "lobby") {
    return (
      <>
        <LobbyScreen
          mode={selectedMode}
          setMode={setSelectedMode}
          loading={loading}
          onStartSinglePlayer={startSinglePlayerGame}
          onGameReady={handleGameReady}
        />
        {error && <ErrorToast message={error} />}
      </>
    );
  }

  if (!game) return null;

  return (
    <main className="arcade-shell">
      <section className="game-screen">
        <header className="hud-bar">
          <div>
            <p className="eyebrow">PIXEL TABLE</p>
            <h1>{game.mode === "who_is_ai" ? "谁是 AI" : "谁是卧底"}</h1>
            {game.status === "freechat" && game.chatEndsAt && (
              <FreechatCountdown endTime={game.chatEndsAt} />
            )}
          </div>
          {game.status === "preparing" ? (
            <PreparingHUD game={game} onStart={handleStartGame} loading={loading} />
          ) : (
            <PhasePanel game={game} />
          )}
          <WordCard mode={game.mode} word={game.yourWord} topic={game.topic} />
          <button className="ghost-button compact" type="button" onClick={handleRestart} disabled={loading}>
            <RotateCcw size={17} />
            重开
          </button>
        </header>

        <section className="playfield shell-grid">
          <section className="table-zone">
            <GameStage
              game={game}
              tableMessageByPlayer={tableMessageByPlayer}
              selectedTarget={selectedTarget}
              onVote={voteFor}
              votingPlayerId={votingPlayerId}
              loading={loading || revealing}
            />

            {game.status === "ended" && result ? (
              <ResultPanel result={result} onRestart={handleRestart} loading={loading} />
            ) : game.status === "freechat" ? (
              <TextInput
                game={game}
                actingPlayerName={actingPlayer?.name}
                value={input}
                setValue={setInput}
                onSubmit={submitText}
                loading={loading || revealing}
                disabled={false}
                timeLeft={timeLeft}
                isMyTurn={true}
                onAssist={handleAssist}
              />
            ) : game.status === "preparing" ? (
              <PreparingPanel game={game} onStart={handleStartGame} loading={loading} onRefreshGame={() => {
                const session = loadSession();
                if (session?.roomCode) {
                  roomApi.getRoomState(session.roomCode).then(state => {
                    if (state.gameId) {
                      gameApi.getGame(state.gameId, session.playerId, session.secret).then(g => {
                        setGame(g);
                        setVisibleMessages(g.messages);
                      }).catch(() => {});
                    }
                  }).catch(() => {});
                }
              }} />
            ) : game.status === "voting" ? (
              <VoteHint game={game} votingPlayerName={votingPlayer?.name} loading={loading || revealing} timeLeft={timeLeft} isMyVote={isMyVote} />
            ) : (
              <TextInput
                game={game}
                actingPlayerName={actingPlayer?.name}
                value={input}
                setValue={setInput}
                onSubmit={submitText}
                loading={loading || revealing}
                disabled={game.mode === "undercover" ? !human?.alive : !actingPlayerId}
                timeLeft={timeLeft}
                isMyTurn={isMyTurn}
                onAssist={handleAssist}
              />
            )}
          </section>

          <Timeline messages={visibleMessages} players={game.players} />
        </section>
      </section>
      {error && <ErrorToast message={error} />}
    </main>
  );
}

function GameStage({
  game,
  tableMessageByPlayer,
  selectedTarget,
  onVote,
  votingPlayerId,
  loading
}: {
  game: PublicGameState;
  tableMessageByPlayer: Map<string, ChatMessage>;
  selectedTarget: string;
  onVote: (id: string) => void;
  votingPlayerId?: string;
  loading: boolean;
}) {
  return (
    <section className="stage-panel" aria-label="游戏圆桌">
      <div className="table-aura" aria-hidden="true" />
      <div className="table-layout">
        <div className="round-table">
          <div className="table-ring" />
          <div className="table-status">
            <span>{statusLabel(game.status)}</span>
            <strong>{game.phase.title}</strong>
          </div>
        </div>

        {game.players.map((player, index) => {
          const total = game.players.length;
          const angle = (360 / total) * index - 90;
          const seatStyle = getSeatPosition(angle, total);
          return (
            <PlayerSeat
              key={player.id}
              player={player}
              isHuman={player.id === game.playerId}
              isYou={player.id === game.playerId && (
              player.id === game.currentTurnPlayerId || player.id === game.currentVotePlayerId
            )}
            message={tableMessageByPlayer.get(player.id)}
            isSpeaking={tableMessageByPlayer.has(player.id)}
            canVote={canVoteFor(game, player, votingPlayerId)}
            selected={selectedTarget === player.id}
            onVote={() => onVote(player.id)}
            loading={loading}
            seatStyle={seatStyle}
          />
        );
      })}
      </div>
    </section>
  );
}

function canVoteFor(game: PublicGameState, player: ClientPlayer, votingPlayerId?: string): boolean {
  if (game.status !== "voting" || !player.alive) return false;
  if (game.mode === "who_is_ai") {
    if (!votingPlayerId || player.id === votingPlayerId) return false;
    // Tiebreak: only tied candidates can be voted for
    if ((game as any)._tiebreakCandidates && !(game as any)._tiebreakCandidates.includes(player.id)) return false;
    return true;
  }
  return player.id !== game.playerId;
}

function PlayerSeat({
  player,
  isHuman,
  isYou,
  message,
  isSpeaking,
  canVote,
  selected,
  onVote,
  loading,
  seatStyle
}: {
  player: ClientPlayer;
  isHuman: boolean;
  isYou?: boolean;
  message?: ChatMessage;
  isSpeaking: boolean;
  canVote: boolean;
  selected: boolean;
  onVote: () => void;
  loading: boolean;
  seatStyle: React.CSSProperties;
}) {
  const style = { "--accent": player.avatar.accent, ...seatStyle } as React.CSSProperties;
  const content = (
    <>
      {canVote && (
        <span className={`vote-overhead ${selected ? "selected" : ""}`}>
          <Vote size={14} />
          投 TA
        </span>
      )}
      <Avatar player={player} isHuman={isHuman} />
      <div className="seat-nameplate">
        <b>{player.name}</b>
        <span>{player.alive ? player.avatar.title : "已出局"}</span>
      </div>
      {message && <SpeechBubble message={message} />}
      {!player.alive && (
        <div className="eliminated-mark">
          <Skull size={18} />
          出局
        </div>
      )}
    </>
  );

  if (canVote) {
    return (
      <button
        className={`player-seat ${selected ? "selected" : ""} ${isSpeaking ? "is-speaking" : ""} ${isYou ? "is-you" : ""}`}
        style={style}
        type="button"
        onClick={onVote}
        disabled={loading}
        aria-pressed={selected}
        aria-label={`投票给 ${player.name}`}
      >
        {content}
      </button>
    );
  }

  return (
    <div className={`player-seat ${isHuman ? "is-human" : ""} ${isSpeaking ? "is-speaking" : ""} ${isYou ? "is-you" : ""}`} style={style}>
      {content}
    </div>
  );
}

function Avatar({ player, isHuman }: { player: ClientPlayer; isHuman: boolean }) {
  const seed = player.id.replace(/[^a-zA-Z0-9]/g, "");
  const dicebearUrl = `https://api.dicebear.com/9.x/pixel-art/svg?seed=${seed}&backgroundColor=171026,21163a,2a2143,19152f,342652`;
  const [imgFailed, setImgFailed] = useState(false);

  if (imgFailed) {
    // Fallback: colored circle with initials
    const colors = ["#ff66c4", "#5be7ff", "#ffe66d", "#8dff7a", "#ff9f43", "#c084fc", "#fb923c", "#34d399"];
    const colorIndex = seed.split("").reduce((sum, c) => sum + c.charCodeAt(0), 0) % colors.length;
    return (
      <div className={`avatar-frame ${player.alive ? "" : "is-out"}`} style={{ background: "transparent", border: "none", boxShadow: "none" }}>
        <div style={{
          width: 80, height: 80, borderRadius: "50%", background: colors[colorIndex],
          display: "grid", placeItems: "center", fontSize: 28, fontWeight: 900,
          color: "var(--ink)", boxShadow: "4px 4px 0 #0a0613"
        }}>
          {player.name.slice(0, 2)}
        </div>
      </div>
    );
  }

  return (
    <div className={`avatar-frame avatar-dicebear ${player.alive ? "" : "is-out"}`}>
      <img
        src={dicebearUrl}
        alt={player.name}
        style={{ width: 80, height: 80, borderRadius: "50%", background: "var(--panel-2)" }}
        onError={() => setImgFailed(true)}
      />
    </div>
  );
}

function SpeechBubble({ message }: { message: ChatMessage }) {
  return (
    <div className={`speech-bubble bubble-${message.type}`}>
      <span>{message.type === "vote" ? "投票" : message.type === "discussion" ? "讨论" : "发言"}</span>
      <p>{message.content}</p>
    </div>
  );
}

function countJoinedPlayers(game: PublicGameState): number {
  const placeholders = new Set(["玩家 2", "玩家 3", "玩家 4", "???", "神秘玩家"]);
  return game.players.filter((p) => p.alive && !placeholders.has(p.name)).length;
}

function getPreparingHumanSlots(game: PublicGameState): ClientPlayer[] {
  return game.players.filter((p) => !p.id.endsWith("_ai") && p.name !== "神秘玩家");
}

function isJoinedHumanSlot(player: ClientPlayer): boolean {
  return !player.name.startsWith("玩家") && player.name !== "神秘玩家";
}

function countAISlots(game: PublicGameState): number {
  return game.players.filter(p => p.id.includes("_ai")).length;
}

function PreparingHUD({ game, onStart, loading }: { game: PublicGameState; onStart: () => void; loading: boolean }) {
  const session = loadSession();
  const isHost = session?.isHost ?? false;
  const roomCode = session?.roomCode ?? "";
  const humanCount = countJoinedPlayers(game);
  const maxHumans = getPreparingHumanSlots(game).length;
  const aiSlots = countAISlots(game);

  return (
    <section className="phase-panel">
      <div className="phase-title">
        <Users size={19} />
        <div>
          <p className="eyebrow">房间 {roomCode}</p>
          <h2>等待玩家（{maxHumans}+{aiSlots}人局）</h2>
        </div>
      </div>
      <p>
        {isHost
          ? `已加入 ${humanCount}/${maxHumans} 人，全部到齐后开始游戏。`
          : `等待房主开始游戏... (${humanCount}/${maxHumans})`}
      </p>
      <div className="phase-steps">
        {getPreparingHumanSlots(game).map((p) => (
          <span className={`phase-step ${isJoinedHumanSlot(p) ? "active" : ""}`} key={p.id}>
            {isJoinedHumanSlot(p) ? p.name : "等待中"}
          </span>
        ))}
        <span className="phase-step done">AI×{aiSlots}</span>
      </div>
    </section>
  );
}

function PreparingPanel({ game, onStart, loading, onRefreshGame }: { game: PublicGameState; onStart: () => void; loading: boolean; onRefreshGame: () => void }) {
  const session = loadSession();
  const isHost = session?.isHost ?? false;
  const roomCode = session?.roomCode ?? "";
  const humanCount = countJoinedPlayers(game);
  const maxHumans = getPreparingHumanSlots(game).length;
  const [copied, setCopied] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const roomUrl = `${window.location.protocol}//${window.location.host}?room=${roomCode}`;

  function handleCopy() {
    async function doCopy() {
      const textToCopy = `${roomUrl}`;
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(textToCopy);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = textToCopy;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }
    }
    doCopy().then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => {});
  }

  return (
    <section className="action-panel" style={{ gridTemplateColumns: "1fr", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <Copy size={18} color="var(--coin)" />
        <span style={{ color: "var(--paper)", fontWeight: 950, fontSize: 15 }}>
          房间码 <strong style={{ color: "var(--coin)", fontSize: 24, letterSpacing: 4, marginLeft: 8 }}>{roomCode}</strong>
        </span>
        <button className="ghost-button compact" type="button" onClick={handleCopy} style={{ marginLeft: "auto" }}>
          {copied ? "已复制" : "复制链接"}
        </button>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", background: "rgba(255,230,109,0.06)", border: "1px solid rgba(255,230,109,0.15)" }}>
        <span style={{ color: "var(--coin)", fontSize: 12, fontWeight: 700, flexShrink: 0 }}>话题</span>
        <span style={{ color: "var(--paper)", fontSize: 13, flex: 1 }}>{game.topic ?? "敬请期待"}</span>
        {isHost && (
          <button
            className="ghost-button compact"
            type="button"
            onClick={async () => {
              setRefreshing(true);
              try {
                await fetch(`/api/room/topic?roomCode=${roomCode}`);
                onRefreshGame();
              } catch { /* */ }
              setRefreshing(false);
            }}
            style={{ fontSize: 11, minHeight: 28, padding: "0 8px", flexShrink: 0 }}
            disabled={loading || refreshing}
          >{refreshing ? "..." : "换一个"}</button>
        )}
      </div>
      <p style={{ margin: 0, color: "var(--muted)", fontSize: 11, wordBreak: "break-all" }}>
        其他玩家打开 <strong style={{ color: "var(--cyan)" }}>{roomUrl}</strong>
      </p>
      {isHost ? (
        <button className="primary-button" type="button" onClick={onStart} disabled={loading || humanCount < maxHumans}>
          <Play size={18} />
          {loading ? "正在开局" : humanCount < maxHumans ? `还需 ${maxHumans - humanCount} 名玩家` : "开始游戏"}
        </button>
      ) : (
        <p className="waiting-hint" style={{ textAlign: "center" }}>等待房主开始游戏（{humanCount}/{maxHumans}）</p>
      )}
    </section>
  );
}

function FreechatCountdown({ endTime }: { endTime: string }) {
  const [left, setLeft] = useState(() => Math.max(0, Math.ceil((new Date(endTime).getTime() - Date.now()) / 1000)));
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, Math.ceil((new Date(endTime).getTime() - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [endTime]);
  const min = Math.floor(left / 60);
  const sec = (left % 60).toString().padStart(2, "0");
  return (
    <div className={`freechat-timer ${left <= 15 ? "urgent" : ""}`}>
      <span className="freechat-timer-label">自由讨论</span>
      <span className="freechat-timer-value">{min}:{sec}</span>
    </div>
  );
}

function PhasePanel({ game }: { game: PublicGameState }) {
  return (
    <section className="phase-panel">
      <div className="phase-title">
        <Radar size={19} />
        <div>
          <p className="eyebrow">第 {game.round} 轮</p>
          <h2>{game.phase.title}</h2>
        </div>
      </div>
      <p>{game.phase.helperText}</p>
      <div className="phase-steps" aria-label="流程进度">
        {game.mode === "who_is_ai" ? (
          <PhaseStep active={game.status === "freechat"} done={hasReached(game.status, "voting")} label="自由讨论" />
        ) : (
          <>
            <PhaseStep active={game.status === "speaking"} done={hasReached(game.status, "discussion")} label="发言" />
            <PhaseStep active={game.status === "discussion"} done={hasReached(game.status, "voting")} label="讨论" />
          </>
        )}
        <PhaseStep active={game.status === "voting"} done={game.status === "ended"} label="投票" />
        <PhaseStep active={game.status === "ended"} done={game.status === "ended"} label="结算" />
      </div>
    </section>
  );
}

function PhaseStep({ active, done, label }: { active: boolean; done: boolean; label: string }) {
  return <span className={`phase-step ${active ? "active" : ""} ${done ? "done" : ""}`}>{label}</span>;
}

function WordCard({ mode, word, topic }: { mode: GameMode; word: string; topic?: string }) {
  return (
    <section className="word-card">
      <div className="word-card-top">
        <EyeOff size={18} />
        <span>{mode === "who_is_ai" ? "本局话题" : "你的词牌"}</span>
      </div>
      <strong>{mode === "who_is_ai" ? topic ?? word : word}</strong>
    </section>
  );
}

function TextInput({
  game,
  actingPlayerName,
  value,
  setValue,
  onSubmit,
  loading,
  disabled,
  timeLeft,
  isMyTurn,
  onAssist
}: {
  game: PublicGameState;
  actingPlayerName?: string;
  value: string;
  setValue: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
  loading: boolean;
  disabled?: boolean;
  timeLeft: number;
  isMyTurn: boolean;
  onAssist: () => void;
}) {
  const isWhoIsAI = game.mode === "who_is_ai";
  const isFreechat = game.status === "freechat";
  const isWaitingForOthers = isWhoIsAI && !isFreechat && disabled && !loading;
  const isQuestioning = game.status === "questioning";
  const showTurnTimer = !isFreechat && (isMyTurn || (!isWhoIsAI && !disabled)) && !loading;
  const inputDisabled = isFreechat ? loading : (loading || disabled);
  const handleVoiceTranscript = useCallback((text: string) => {
    setValue(text.slice(0, 90));
  }, [setValue]);

  return (
    <form className="action-panel" onSubmit={onSubmit}>
      <label htmlFor="player-message">
        <span>
          {isFreechat
            ? "发言"
            : isWhoIsAI
              ? isWaitingForOthers
                ? "等待其他玩家发言"
                : isQuestioning
                  ? `轮到 ${actingPlayerName ?? "玩家"} 追问复盘`
                  : `轮到 ${actingPlayerName ?? "玩家"} 发言`
              : game.status === "speaking"
                ? "你的发言"
                : "你的讨论"}
        </span>
        {showTurnTimer && (
          <span className={`turn-timer ${timeLeft <= 5 ? "urgent" : ""}`}>
            {timeLeft}s
          </span>
        )}
      </label>
      <textarea
        id="player-message"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !loading && !inputDisabled && value.trim()) {
            event.preventDefault();
            onSubmit(event as unknown as FormEvent);
          }
        }}
        placeholder={
          isFreechat
            ? "自由发言，10秒冷却（Enter 发送）"
            : isWaitingForOthers
              ? "其他玩家正在发言，请耐心等待..."
              : isWhoIsAI
                ? isQuestioning
                  ? "补充、质疑或澄清一句（Enter 发送 · Shift+Enter 换行）"
                  : "围绕话题自然回答一句（Enter 发送 · Shift+Enter 换行）"
                : game.status === "speaking"
                  ? "输入一句不露词的描述（Enter 发送 · Shift+Enter 换行）"
                  : "输入你的质疑或辩解（Enter 发送 · Shift+Enter 换行）"
        }
        maxLength={90}
        disabled={inputDisabled}
      />
      <div className="input-footer">
        <VoiceInputButton disabled={inputDisabled} onTranscript={handleVoiceTranscript} />
        <div className="input-meta">
          <span className="keyboard-hint">Enter 发送 · Shift+Enter 换行</span>
          <span className={`char-count ${value.length > 80 ? "near-limit" : ""} ${value.length > 88 ? "at-limit" : ""}`}>
            {value.length}/90
          </span>
        </div>
        <button className="primary-button input-submit-button" type="submit" disabled={inputDisabled || !value.trim()}>
          <Send size={18} />
          {loading ? getLoadingText(game) : game.phase.actionLabel}
        </button>
        <button
          className="ghost-button compact assist-button"
          type="button"
          onClick={onAssist}
          disabled={inputDisabled || loading}
          title="AI帮你拟一条发言"
        >
          嘴替
        </button>
      </div>
    </form>
  );
}

function VoteHint({ game, votingPlayerName, loading, timeLeft, isMyVote }: { game: PublicGameState; votingPlayerName?: string; loading: boolean; timeLeft: number; isMyVote: boolean }) {
  return (
    <section className="vote-hint">
      <div className="vote-title">
        <Vote size={19} />
        <span>
          {loading
            ? "正在结算"
            : game.mode === "who_is_ai"
              ? isMyVote
                ? "点击玩家头顶的投票按钮"
                : `轮到 ${votingPlayerName ?? "玩家"} 投票`
              : "点击玩家头顶的投票按钮"}
        </span>
        {isMyVote && !loading && (
          <span className={`turn-timer ${timeLeft <= 5 ? "urgent" : ""}`}>
            {timeLeft}s
          </span>
        )}
      </div>
    </section>
  );
}

function Timeline({ messages, players }: { messages: ChatMessage[]; players: ClientPlayer[] }) {
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const nameById = useMemo(() => new Map(players.map((player) => [player.id, player.name])), [players]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length]);

  // Group messages by round for visual separators
  const grouped = useMemo(() => {
    const groups: Array<{ round: number; items: ChatMessage[] }> = [];
    for (const msg of messages) {
      const last = groups.at(-1);
      if (last && last.round === msg.round) {
        last.items.push(msg);
      } else {
        groups.push({ round: msg.round, items: [msg] });
      }
    }
    return groups;
  }, [messages]);

  return (
    <section className="timeline-panel" aria-live="polite">
      <div className="timeline-title">
        <MessageCircle size={18} />
        <span>对局记录</span>
      </div>
      <div className="timeline-scroll">
        {messages.length === 0 ? (
          <div className="empty-timeline">圆桌已就位，轮到当前玩家开口。</div>
        ) : (
          grouped.map((group, gi) => (
            <div key={group.round} style={{ display: "contents" }}>
              {gi > 0 && <div className="timeline-round-sep">第 {group.round} 轮</div>}
              {group.items.map((message) => (
                <article className={`timeline-message message-${message.type}`} key={message.id}>
                  <span>{message.type === "system" ? "系统" : message.playerName ?? (message.playerId ? nameById.get(message.playerId) : "")}</span>
                  <p>{message.content}</p>
                </article>
              ))}
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>
    </section>
  );
}

function ResultPanel({ result, onRestart, loading }: { result: GameResult; onRestart: () => void; loading: boolean }) {
  return (
    <section className="result-panel">
      <div className="result-heading">
        <Crown size={24} />
        <div>
          <p className="eyebrow">游戏结束</p>
          <h2>{getWinnerText(result)}</h2>
        </div>
      </div>
      <div className="reveal-grid">
        {result.players.map((player) => (
          <div className={`reveal-card ${result.mode === "who_is_ai" && player.type === "ai" ? "is-ai" : ""}`} key={player.id}>
            <span>{player.name}</span>
            {result.mode === "who_is_ai" ? (
              <>
                <b>{player.type === "ai" ? "隐藏 AI" : "真人玩家"}</b>
                <small>{player.type === "ai" ? "AI 伪装者" : "真人"}</small>
              </>
            ) : (
              <>
                <b>{player.role === "civilian" ? "平民" : "卧底"}</b>
                <small>{player.word}</small>
              </>
            )}
          </div>
        ))}
      </div>
      {result.mode === "who_is_ai" && !loadSession()?.isHost ? (
        <p className="waiting-hint" style={{ textAlign: "center" }}>等待房主重开新一轮...</p>
      ) : (
        <button className="primary-button" type="button" onClick={onRestart} disabled={loading}>
          <RotateCcw size={18} />
          再来一局
        </button>
      )}
    </section>
  );
}

function ErrorToast({ message }: { message: string }) {
  return (
    <div className="error-toast" role="alert">
      <CircleAlert size={18} />
      {message}
    </div>
  );
}

function getWinnerText(result: GameResult): string {
  if (result.mode === "who_is_ai") {
    return result.winner === "humans" ? "真人玩家胜利" : "隐藏 AI 胜利";
  }
  return result.winner === "civilian" ? "平民阵营胜利" : "卧底阵营胜利";
}

function buildTableMessageByPlayer(message: ChatMessage | null): Map<string, ChatMessage> {
  if (!message?.playerId || message.type === "vote") return new Map();
  return new Map([[message.playerId, message]]);
}

function hasReached(status: GameStatus, target: GameStatus): boolean {
  const order: GameStatus[] = ["preparing", "freechat", "speaking", "questioning", "discussion", "voting", "ended"];
  return order.indexOf(status) >= order.indexOf(target);
}

function statusLabel(status: GameStatus): string {
  if (status === "freechat") return "自由讨论";
  if (status === "speaking") return "发言";
  if (status === "questioning") return "追问";
  if (status === "discussion") return "讨论";
  if (status === "voting") return "投票";
  return "结算";
}

function getLoadingText(game: PublicGameState): string {
  if (game.status === "voting") return "正在结算";
  if (game.status === "preparing") return "正在准备";
  return "正在输入...";
}

function getSeatPosition(angleDeg: number, total: number): React.CSSProperties {
  const angleRad = (angleDeg * Math.PI) / 180;
  // Radius adapts to player count: more players = slightly larger ring
  const baseRadius = total <= 4 ? 48 : total <= 6 ? 50 : 52;
  const left = 50 + baseRadius * Math.cos(angleRad);
  const top = 50 + baseRadius * Math.sin(angleRad);
  return {
    left: `${left}%`,
    top: `${top}%`,
    transform: "translate(-50%, -50%)"
  };
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
