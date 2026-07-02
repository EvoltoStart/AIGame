import { useCallback, useEffect, useRef, useState } from "react";

type BrowserSpeechRecognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

type SpeechRecognitionConstructor = new () => BrowserSpeechRecognition;

type SpeechRecognitionResultLike = {
  isFinal: boolean;
  0: {
    transcript: string;
  };
};

type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
};

type SpeechRecognitionErrorEventLike = {
  error: string;
};

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
}

function getSpeechRecognition(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  return window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null;
}

function getSpeechErrorMessage(error: string): string {
  if (error === "not-allowed" || error === "service-not-allowed") {
    return "麦克风权限被拒绝，请允许后重试";
  }
  if (error === "no-speech") return "没听清楚，再说一次或手动输入";
  if (error === "audio-capture") return "没有检测到可用麦克风";
  if (error === "network") return "浏览器语音服务不可用，可换 Chrome/Edge 或后续接入后端 ASR";
  return "语音识别失败，请重试或手动输入";
}

export function useSpeechRecognition(options: {
  language?: string;
  onTranscript: (text: string) => void;
}) {
  const { language = "zh-CN", onTranscript } = options;
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const onTranscriptRef = useRef(onTranscript);
  const [supported] = useState(() => {
    if (typeof window === "undefined" || typeof navigator === "undefined") return false;
    // Web Speech API requires secure context (HTTPS or localhost)
    if (!window.isSecureContext) return false;
    if (!navigator.mediaDevices?.getUserMedia) return false;
    return true;
  });
  const [listening, setListening] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
      recognitionRef.current = null;
    };
  }, []);

  const stopBrowserSpeech = useCallback(() => {
    recognitionRef.current?.stop();
    setListening(false);
  }, []);

  const stop = useCallback(() => {
    stopBrowserSpeech();
  }, [stopBrowserSpeech]);

  const reset = useCallback(() => {
    setTranscript("");
    setError(null);
  }, []);

  const startBrowserSpeech = useCallback(() => {
    const SpeechRecognition = getSpeechRecognition();
    if (!SpeechRecognition) {
      setError("当前浏览器不支持语音输入，可以继续打字");
      return;
    }

    recognitionRef.current?.abort();
    const recognition = new SpeechRecognition();
    recognition.lang = language;
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setListening(true);
      setError(null);
      setTranscript("");
    };

    recognition.onend = () => {
      setListening(false);
    };

    recognition.onerror = (event) => {
      setError(getSpeechErrorMessage(event.error));
      setListening(false);
    };

    recognition.onresult = (event) => {
      let text = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        text += event.results[index][0].transcript;
      }
      const nextText = text.trim();
      setTranscript(nextText);
      if (nextText) onTranscriptRef.current(nextText);
    };

    recognitionRef.current = recognition;

    try {
      recognition.start();
    } catch {
      setError("语音识别启动失败，请重试或手动输入");
      setListening(false);
    }
  }, [language]);

  const start = useCallback(async () => {
    // Browser speech: no server needed, works offline
    startBrowserSpeech();
  }, [startBrowserSpeech]);

  return {
    supported,
    listening,
    processing,
    transcript,
    error,
    start,
    stop,
    reset
  };
}

