import { useCallback, useEffect, useRef, useState } from 'react';
import { getRuntimeEnv, startNativeVoiceInput } from '@/services/nativeBridge';

interface SpeechRecognitionAlternativeLike {
  transcript?: string;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results?: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

export interface UseVoiceInputOptions {
  onFinalText: (text: string) => void;
  prompt?: string;
}

export function useVoiceInput({ onFinalText, prompt }: UseVoiceInputOptions) {
  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const onFinalRef = useRef(onFinalText);

  useEffect(() => {
    onFinalRef.current = onFinalText;
  }, [onFinalText]);

  const stopVoice = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
    setInterimText('');
  }, []);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore unmount cleanup error
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  const startVoice = useCallback(async () => {
    setVoiceError('');
    if (isListening) {
      stopVoice();
      return;
    }

    const env = getRuntimeEnv();
    if (env === 'capacitor-android') {
      setIsListening(true);
      try {
        const res = await startNativeVoiceInput(prompt || '请说出你的备忘需求');
        if (res.ok && res.text) {
          onFinalRef.current(res.text);
        } else if (!res.canceled && res.error) {
          setVoiceError(res.error);
        }
      } finally {
        setIsListening(false);
      }
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const RecogCtor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!RecogCtor) {
      setVoiceError(
        env === 'electron'
          ? '当前桌面端内置内核未开启在线语音服务，可直接按 Win + H 启用系统语音听写后输入，或改用手机端体验原生语音。'
          : '当前浏览器不支持语音识别 API，请使用 Chrome/Edge 或直接在输入框输入。'
      );
      return;
    }

    try {
      const recog = new RecogCtor();
      recog.lang = 'zh-CN';
      recog.continuous = true;
      recog.interimResults = true;

      recog.onresult = (ev) => {
        const results = ev.results;
        if (!results) return;
        let finalChunk = '';
        let interimChunk = '';
        const startIdx = ev.resultIndex ?? 0;
        for (let i = startIdx; i < results.length; i++) {
          const r = results[i];
          const txt = r?.[0]?.transcript || '';
          if (!txt) continue;
          if (r.isFinal) {
            finalChunk += txt;
          } else {
            interimChunk += txt;
          }
        }
        setInterimText(interimChunk);
        if (finalChunk.trim()) {
          onFinalRef.current(finalChunk.trim());
        }
      };

      recog.onerror = (ev) => {
        const code = ev?.error || '';
        if (code === 'not-allowed') {
          setVoiceError('麦克风权限被拒绝，请在系统/浏览器设置中允许麦克风访问。');
        } else if (code === 'no-speech') {
          setVoiceError('未检测到说话声音，请靠近麦克风后再试一次。');
        } else if (code === 'network' || code === 'service-not-allowed') {
          setVoiceError(
            env === 'electron'
              ? '桌面端内置语音引擎被系统/网络服务拦截，建议直接按 Windows 快捷键 Win + H 进行系统听写。'
              : '在线语音识别服务不可用，请检查网络连接或改用输入法语音听写。'
          );
        } else if (code && code !== 'aborted') {
          setVoiceError(`语音识别中断（${code}），可改用文本或系统听写输入。`);
        }
        setIsListening(false);
        setInterimText('');
        recognitionRef.current = null;
      };

      recog.onend = () => {
        setIsListening(false);
        setInterimText('');
        recognitionRef.current = null;
      };

      recognitionRef.current = recog;
      setIsListening(true);
      recog.start();
    } catch {
      setVoiceError(
        env === 'electron'
          ? '无法启动桌面端网页语音识别，可直接按 Windows 快捷键 Win + H 进行系统语音听写。'
          : '当前环境无法启动语音识别，请直接输入文本。'
      );
      setIsListening(false);
      recognitionRef.current = null;
    }
  }, [isListening, prompt, stopVoice]);

  return {
    isListening,
    interimText,
    voiceError,
    clearVoiceError: () => setVoiceError(''),
    startVoice,
    stopVoice,
  };
}
