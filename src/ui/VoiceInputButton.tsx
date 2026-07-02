import { Mic, MicOff } from "lucide-react";
import { useSpeechRecognition } from "../hooks/useSpeechRecognition";

export function VoiceInputButton({
  disabled,
  onTranscript
}: {
  disabled?: boolean;
  onTranscript: (text: string) => void;
}) {
  const speech = useSpeechRecognition({ onTranscript });
  const isDisabled = disabled || !speech.supported || speech.processing;

  function toggleListening() {
    if (speech.listening) {
      speech.stop();
      return;
    }
    speech.reset();
    speech.start();
  }

  const statusText = speech.error
    ? speech.error
    : speech.listening
      ? "正在录音，说完点停止"
      : speech.processing
        ? "正在识别"
      : speech.transcript
        ? "已填入输入框，可编辑后发送"
        : "";

  const isSecure = typeof window !== "undefined" && window.isSecureContext;
  const label = speech.supported
    ? speech.listening
      ? "停止语音输入"
      : speech.processing
        ? "正在识别语音"
      : "开始语音输入"
    : isSecure
      ? "当前浏览器不支持语音输入"
      : "语音输入需要 HTTPS，当前为 HTTP";

  return (
    <div className="voice-input">
      <button
        className={`voice-button ${speech.listening ? "listening" : ""}`}
        type="button"
        onClick={toggleListening}
        disabled={isDisabled}
        aria-label={label}
        title={label}
      >
        {speech.listening ? <MicOff size={17} /> : <Mic size={17} />}
        <span>{speech.processing ? "识别中" : speech.listening ? "停止" : "语音"}</span>
      </button>
      {statusText && (
        <span className={`voice-status ${speech.error ? "error" : ""}`} aria-live="polite">
          {statusText}
        </span>
      )}
    </div>
  );
}
