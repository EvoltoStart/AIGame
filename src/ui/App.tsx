import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  Bot,
  CircleAlert,
  Crown,
  EyeOff,
  MessageCircle,
  Play,
  Radar,
  RotateCcw,
  Send,
  Skull,
  User,
  Vote
} from "lucide-react";
import { gameApi } from "../api/game-api";
import type { ChatMessage, ClientPlayer, GameMode, GameResult, GameStatus, PublicGameState } from "../types/game";

export function App() {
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

  const human = game?.players.find((player) => player.id === game.playerId);
  const actingPlayerId = game?.mode === "who_is_ai" ? game.currentTurnPlayerId : game?.playerId;
  const votingPlayerId = game?.mode === "who_is_ai" ? game.currentVotePlayerId : game?.playerId;
  const actingPlayer = game?.players.find((player) => player.id === actingPlayerId);
  const votingPlayer = game?.players.find((player) => player.id === votingPlayerId);
  const tableMessageByPlayer = useMemo(() => buildTableMessageByPlayer(activeTableMessage), [activeTableMessage]);

  useEffect(() => {
    if (!game || game.status !== "ended" || result || revealing) return;
    gameApi.getResult(game.gameId).then(setResult).catch((err: Error) => setError(err.message));
  }, [game, result, revealing]);

  async function startGame() {
    await run(async () => {
      const nextGame = await gameApi.createGame(selectedMode);
      setResult(null);
      setInput("");
      setSelectedTarget("");
      setActiveTableMessage(null);
      setVisibleMessages(nextGame.messages);
      setGame(nextGame);
    });
  }

  async function submitText(event: FormEvent) {
    event.preventDefault();
    if (!game || !input.trim()) return;

    await run(async () => {
      const content = input.trim();
      const submitterId = game.mode === "who_is_ai" ? actingPlayerId : game.playerId;
      if (!submitterId) {
        setError("尚未轮到你操作，请等待。");
        return;
      }
      const nextGame =
        game.mode === "who_is_ai"
          ? await gameApi.submitSpeech(game.gameId, submitterId, content)
          : game.status === "speaking"
            ? await gameApi.submitSpeech(game.gameId, submitterId, content)
            : await gameApi.submitDiscussion(game.gameId, submitterId, content);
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
      const nextGame = await gameApi.submitVote(game.gameId, voterId, targetId);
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
    const alreadyVisible = nextGame.messages.filter((message) => visibleIds.has(message.id));
    const queuedMessages = nextGame.messages.filter((message) => !visibleIds.has(message.id));

    setRevealing(queuedMessages.length > 0);
    setActiveTableMessage(null);
    setVisibleMessages(alreadyVisible);
    setGame(nextGame);

    for (const message of queuedMessages) {
      await wait(message.type === "system" ? 520 : 760);
      setVisibleMessages((current) => [...current, message]);
      setActiveTableMessage(message.playerId && message.type !== "vote" ? message : null);
    }

    await wait(520);
    setActiveTableMessage(null);
    setRevealing(false);
  }

  if (!game) {
    return (
      <main className="arcade-shell start-shell">
        <StartPanel loading={loading} mode={selectedMode} setMode={setSelectedMode} onStart={startGame} />
        {error && <ErrorToast message={error} />}
      </main>
    );
  }

  return (
    <main className="arcade-shell">
      <section className="game-screen">
        <header className="hud-bar">
          <div>
            <p className="eyebrow">PIXEL TABLE</p>
            <h1>{game.mode === "who_is_ai" ? "谁是 AI" : "谁是卧底"}</h1>
          </div>
          <PhasePanel game={game} />
          <WordCard mode={game.mode} word={game.yourWord} />
          <button className="ghost-button compact" type="button" onClick={startGame} disabled={loading}>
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
              <ResultPanel result={result} onRestart={startGame} loading={loading} />
            ) : game.status === "voting" ? (
              <VoteHint game={game} votingPlayerName={votingPlayer?.name} loading={loading || revealing} />
            ) : (
              <TextInput
                game={game}
                actingPlayerName={actingPlayer?.name}
                value={input}
                setValue={setInput}
                onSubmit={submitText}
                loading={loading || revealing}
                disabled={game.mode === "undercover" ? !human?.alive : !actingPlayerId}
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

function StartPanel({
  loading,
  mode,
  setMode,
  onStart
}: {
  loading: boolean;
  mode: GameMode;
  setMode: (mode: GameMode) => void;
  onStart: () => void;
}) {
  return (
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
            ? "3 个真人和 1 个隐藏 AI 轮流发言，最后投出你觉得最像 AI 的玩家。"
            : "坐上霓虹圆桌，和 3 个 AI 玩家轮流发言、互相质疑、投票淘汰。"}
        </p>
        <div className="mode-switch" role="group" aria-label="游戏模式">
          <button type="button" className={mode === "undercover" ? "active" : ""} onClick={() => setMode("undercover")}>
            谁是卧底
          </button>
          <button type="button" className={mode === "who_is_ai" ? "active" : ""} onClick={() => setMode("who_is_ai")}>
            谁是 AI
          </button>
        </div>
        <button className="primary-button" type="button" onClick={onStart} disabled={loading}>
          <Play size={19} />
          {loading ? "正在开局" : "开始游戏"}
        </button>
      </div>
    </section>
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
      <div className="round-table">
        <div className="table-ring" />
        <div className="table-status">
          <span>{statusLabel(game.status)}</span>
          <strong>{game.phase.title}</strong>
        </div>
      </div>

      {game.players.map((player) => (
        <PlayerSeat
          key={player.id}
          player={player}
          isHuman={game.mode === "who_is_ai" ? player.type === "human" : player.id === game.playerId}
          message={tableMessageByPlayer.get(player.id)}
          isSpeaking={tableMessageByPlayer.has(player.id)}
          canVote={canVoteFor(game, player, votingPlayerId)}
          selected={selectedTarget === player.id}
          onVote={() => onVote(player.id)}
          loading={loading}
        />
      ))}
    </section>
  );
}

function canVoteFor(game: PublicGameState, player: ClientPlayer, votingPlayerId?: string): boolean {
  if (game.status !== "voting" || !player.alive) return false;
  if (game.mode === "who_is_ai") return Boolean(votingPlayerId) && player.id !== votingPlayerId;
  return player.id !== game.playerId;
}

function PlayerSeat({
  player,
  isHuman,
  message,
  isSpeaking,
  canVote,
  selected,
  onVote,
  loading
}: {
  player: ClientPlayer;
  isHuman: boolean;
  message?: ChatMessage;
  isSpeaking: boolean;
  canVote: boolean;
  selected: boolean;
  onVote: () => void;
  loading: boolean;
}) {
  const style = { "--accent": player.avatar.accent } as React.CSSProperties;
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
        className={`player-seat seat-${player.seat} ${selected ? "selected" : ""} ${isSpeaking ? "is-speaking" : ""}`}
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
    <div className={`player-seat seat-${player.seat} ${isHuman ? "is-human" : ""} ${isSpeaking ? "is-speaking" : ""}`} style={style}>
      {content}
    </div>
  );
}

function Avatar({ player, isHuman }: { player: ClientPlayer; isHuman: boolean }) {
  return (
    <div className={`avatar-frame face-${player.avatar.face} ${player.alive ? "" : "is-out"}`}>
      <div className="avatar-head">
        <span className="eye left-eye" />
        <span className="eye right-eye" />
        <span className="mouth" />
        {player.avatar.face === "cat" && (
          <>
            <span className="ear left-ear" />
            <span className="ear right-ear" />
          </>
        )}
        {player.avatar.face === "bot" && <span className="antenna" />}
        {player.avatar.face === "mask" && <span className="mask-line" />}
      </div>
      <div className="avatar-body">{isHuman ? <User size={20} /> : <Bot size={20} />}</div>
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
        <PhaseStep active={game.status === "speaking"} done={hasReached(game.status, "voting")} label="发言" />
        {game.mode === "undercover" && <PhaseStep active={game.status === "discussion"} done={hasReached(game.status, "voting")} label="讨论" />}
        <PhaseStep active={game.status === "voting"} done={game.status === "ended"} label="投票" />
        <PhaseStep active={game.status === "ended"} done={game.status === "ended"} label="结算" />
      </div>
    </section>
  );
}

function PhaseStep({ active, done, label }: { active: boolean; done: boolean; label: string }) {
  return <span className={`phase-step ${active ? "active" : ""} ${done ? "done" : ""}`}>{label}</span>;
}

function WordCard({ mode, word }: { mode: GameMode; word: string }) {
  return (
    <section className="word-card">
      <div className="word-card-top">
        <EyeOff size={18} />
        <span>{mode === "who_is_ai" ? "任务" : "你的词牌"}</span>
      </div>
      <strong>{word}</strong>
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
  disabled
}: {
  game: PublicGameState;
  actingPlayerName?: string;
  value: string;
  setValue: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
  loading: boolean;
  disabled?: boolean;
}) {
  const isWhoIsAI = game.mode === "who_is_ai";
  const isWaitingForOthers = isWhoIsAI && disabled && !loading;
  return (
    <form className="action-panel" onSubmit={onSubmit}>
      <label htmlFor="player-message">
        {isWhoIsAI
          ? isWaitingForOthers
            ? "等待其他玩家发言"
            : `轮到 ${actingPlayerName ?? "玩家"} 发言`
          : game.status === "speaking"
            ? "你的发言"
            : "你的讨论"}
      </label>
      <textarea
        id="player-message"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder={
          isWaitingForOthers
            ? "其他玩家正在发言，请耐心等待..."
            : isWhoIsAI
              ? "输入这一位真人玩家的自然发言"
              : game.status === "speaking"
                ? "输入一句不露词的描述"
                : "输入你的质疑或辩解"
        }
        maxLength={90}
        disabled={loading || disabled}
      />
      <button className="primary-button" type="submit" disabled={loading || disabled || !value.trim()}>
        <Send size={18} />
        {loading ? "AI 思考中" : game.phase.actionLabel}
      </button>
    </form>
  );
}

function VoteHint({ game, votingPlayerName, loading }: { game: PublicGameState; votingPlayerName?: string; loading: boolean }) {
  return (
    <section className="vote-hint">
      <div className="vote-title">
        <Vote size={19} />
        <span>
          {loading
            ? "投票结算中"
            : game.mode === "who_is_ai"
              ? `轮到 ${votingPlayerName ?? "玩家"} 投票`
              : "点击玩家头顶的投票按钮"}
        </span>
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
          messages.map((message) => (
            <article className={`timeline-message message-${message.type}`} key={message.id}>
              <span>{message.type === "system" ? "系统" : message.playerName ?? (message.playerId ? nameById.get(message.playerId) : "")}</span>
              <p>{message.content}</p>
            </article>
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
          <div className="reveal-card" key={player.id}>
            <span>{player.name}</span>
            {result.mode === "who_is_ai" ? (
              <>
                <b>{player.id === result.aiPlayerId ? "隐藏 AI" : "真人玩家"}</b>
                <small>{player.id === result.aiPlayerId ? "成功伪装" : "成功识破"}</small>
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
      <button className="primary-button" type="button" onClick={onRestart} disabled={loading}>
        <RotateCcw size={18} />
        再来一局
      </button>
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
  const order: GameStatus[] = ["speaking", "discussion", "voting", "ended"];
  return order.indexOf(status) >= order.indexOf(target);
}

function statusLabel(status: GameStatus): string {
  if (status === "speaking") return "发言";
  if (status === "discussion") return "讨论";
  if (status === "voting") return "投票";
  return "结算";
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
