import { Mic, MicOff, RefreshCw, Square, Upload, Volume2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { VisualCoreState } from '../../lib/nexusPrimeCore';
import { apiFetch, getAuthToken } from '../../utils/api';

interface NexusVoiceDockProps {
  mode: string;
  voiceName: string;
  speakingRate: number;
  voiceAllowed: boolean;
  aiConfigured: boolean;
  onAudioLevelChange?: (level: number) => void;
  onVisualStateHint?: (hint: VisualCoreState | null) => void;
  onTranscriptMessage?: (transcript: string, direction: 'input' | 'output') => void;
  onUpdateVoicePrefs?: (patch: { voiceName?: string; speakingRate?: number }) => void;
}

const VOICES = ['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir'] as const;

export function NexusVoiceDock({
  mode,
  voiceName,
  speakingRate,
  voiceAllowed,
  aiConfigured,
  onAudioLevelChange,
  onVisualStateHint,
  onTranscriptMessage,
  onUpdateVoicePrefs,
}: NexusVoiceDockProps) {
  const [status, setStatus] = useState<'idle' | 'connecting' | 'listening' | 'speaking' | 'error'>('idle');
  const [notice, setNotice] = useState('');
  const [speechTextInput, setSpeechTextInput] = useState('');
  const [liveCaptions, setLiveCaptions] = useState<Array<{ dir: 'you' | 'nexus'; text: string }>>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const nextPlayTimeRef = useRef<number>(0);

  const stopMicAndSocket = useCallback(() => {
    try {
      processorRef.current?.disconnect();
      processorRef.current = null;
    } catch {
      // ignore
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    onAudioLevelChange?.(0);
    onVisualStateHint?.(null);
    setStatus('idle');
  }, [onAudioLevelChange, onVisualStateHint]);

  useEffect(() => {
    return () => {
      stopMicAndSocket();
      if (playbackCtxRef.current && playbackCtxRef.current.state !== 'closed') {
        void playbackCtxRef.current.close().catch(() => {});
      }
    };
  }, [stopMicAndSocket]);

  const enqueuePcm24k = useCallback((base64Pcm: string) => {
    try {
      const binary = window.atob(base64Pcm);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const int16 = new Int16Array(bytes.buffer);
      const float32 = new Float32Array(int16.length);
      for (let i = 0; i < int16.length; i++) float32[i] = int16[i] / 32768;

      if (!playbackCtxRef.current || playbackCtxRef.current.state === 'closed') {
        playbackCtxRef.current = new AudioContext({ sampleRate: 24000 });
        nextPlayTimeRef.current = playbackCtxRef.current.currentTime;
      }
      const ctx = playbackCtxRef.current;
      const buffer = ctx.createBuffer(1, float32.length, 24000);
      buffer.getChannelData(0).set(float32);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = speakingRate;
      src.connect(ctx.destination);
      const startAt = Math.max(ctx.currentTime + 0.02, nextPlayTimeRef.current);
      src.start(startAt);
      nextPlayTimeRef.current = startAt + buffer.duration / speakingRate;
      setStatus('speaking');
      onVisualStateHint?.('SPEAKING');
      onAudioLevelChange?.(0.65);
      src.onended = () => {
        if (ctx.currentTime >= nextPlayTimeRef.current - 0.05) {
          onAudioLevelChange?.(0.15);
        }
      };
    } catch {
      // ignore malformed chunk
    }
  }, [speakingRate, onAudioLevelChange, onVisualStateHint]);

  const handleActivateMic = async () => {
    if (!voiceAllowed) {
      setNotice('Enable "Real-Time Voice & Audio" permission scope in Memory & Permissions first.');
      setStatus('error');
      return;
    }
    setNotice('');
    setStatus('connecting');

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setNotice('Microphone capture is unavailable in this browser environment.');
      setStatus('error');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const token = getAuthToken();
      const qs = new URLSearchParams({
        voice: voiceName,
        mode,
        ...(token ? { token } : {}),
      });
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/nexus-voice?${qs.toString()}`);
      wsRef.current = ws;

      ws.onmessage = (ev) => {
        try {
          const data = JSON.parse(String(ev.data)) as {
            type?: string;
            state?: string;
            message?: string;
            inputTranscript?: string;
            outputTranscript?: string;
            audio?: string;
            interrupted?: boolean;
          };
          if (data.type === 'status' && data.state === 'ready') {
            setStatus('listening');
            onVisualStateHint?.('LISTENING');
          } else if (data.type === 'error') {
            setNotice(data.message || 'Voice gateway error.');
            setStatus('error');
          } else if (data.inputTranscript) {
            setLiveCaptions((prev) => [...prev.slice(-8), { dir: 'you', text: data.inputTranscript! }]);
            onTranscriptMessage?.(data.inputTranscript, 'input');
          } else if (data.outputTranscript) {
            setLiveCaptions((prev) => [...prev.slice(-8), { dir: 'nexus', text: data.outputTranscript! }]);
            onTranscriptMessage?.(data.outputTranscript, 'output');
          } else if (data.audio) {
            enqueuePcm24k(data.audio);
          } else if (data.interrupted) {
            onVisualStateHint?.('LISTENING');
            setStatus('listening');
          }
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        if (micStreamRef.current) {
          setNotice('Voice WebSocket disconnected. Click Activate Mic or Reconnect to resume.');
          onVisualStateHint?.(null);
          setStatus('idle');
        }
      };

      const ctx = new AudioContext({ sampleRate: 16000 });
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      processor.onaudioprocess = (e) => {
        const input = e.inputBuffer.getChannelData(0);
        let rms = 0;
        const pcm16 = new Int16Array(input.length);
        for (let i = 0; i < input.length; i++) {
          const s = Math.max(-1, Math.min(1, input[i]));
          pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
          rms += s * s;
        }
        const level = Math.min(1, Math.sqrt(rms / input.length) * 4.5);
        onAudioLevelChange?.(level);

        if (ws.readyState === WebSocket.OPEN) {
          const bytes = new Uint8Array(pcm16.buffer);
          let bin = '';
          for (let i = 0; i < bytes.byteLength; i++) bin += String.fromCharCode(bytes[i]);
          ws.send(JSON.stringify({ audio: window.btoa(bin) }));
        }
      };

      source.connect(processor);
      processor.connect(ctx.destination);
    } catch (err) {
      stopMicAndSocket();
      setNotice(err instanceof Error ? err.message : 'Microphone access denied or unavailable.');
      setStatus('error');
    }
  };

  const handleInterruptSpeaking = () => {
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
    }
    if (playbackCtxRef.current && playbackCtxRef.current.state !== 'closed') {
      void playbackCtxRef.current.close().catch(() => {});
      playbackCtxRef.current = null;
      nextPlayTimeRef.current = 0;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'interrupt' }));
    }
    onAudioLevelChange?.(0);
    onVisualStateHint?.(micStreamRef.current ? 'LISTENING' : null);
    setStatus(micStreamRef.current ? 'listening' : 'idle');
    setNotice('Voice output interrupted cleanly.');
  };

  const handleSynthesizeText = async (textOverride?: string) => {
    const text = (textOverride ?? speechTextInput).trim();
    if (!text) return;
    if (!voiceAllowed) {
      setNotice('Voice permission is revoked.');
      return;
    }
    setNotice('');
    setStatus('speaking');
    onVisualStateHint?.('SPEAKING');
    onAudioLevelChange?.(0.55);

    try {
      const res = await apiFetch<{ audioBase64: string; mimeType: string }>('/api/nexus-prime/tts', {
        method: 'POST',
        body: JSON.stringify({ text, voiceName }),
      });
      const audio = new Audio(`data:${res.mimeType || 'audio/wav'};base64,${res.audioBase64}`);
      audio.playbackRate = speakingRate;
      audioElRef.current = audio;
      audio.onended = () => {
        onAudioLevelChange?.(0);
        onVisualStateHint?.(null);
        setStatus('idle');
      };
      await audio.play();
    } catch (err) {
      // Explicit, honest fallback to Web Speech API when server neural TTS key is absent
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utt = new SpeechSynthesisUtterance(text);
        utt.rate = speakingRate;
        utt.onend = () => {
          onAudioLevelChange?.(0);
          onVisualStateHint?.(null);
          setStatus('idle');
        };
        window.speechSynthesis.speak(utt);
        setNotice(
          aiConfigured
            ? 'Neural TTS failed; playing local browser SpeechSynthesis fallback.'
            : 'GEMINI_API_KEY not configured on server; playing local browser SpeechSynthesis fallback.',
        );
      } else {
        setStatus('error');
        onAudioLevelChange?.(0);
        onVisualStateHint?.(null);
        setNotice(err instanceof Error ? err.message : 'Unable to speak text.');
      }
    }
  };

  const handleAudioFileUpload = async (file: File | null) => {
    if (!file) return;
    setNotice('');
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
      if (!base64) return;
      try {
        const res = await apiFetch<{ transcript: string; model: string }>('/api/nexus-prime/transcribe', {
          method: 'POST',
          body: JSON.stringify({
            audioBase64: base64,
            mimeType: file.type || 'audio/webm',
          }),
        });
        setLiveCaptions((prev) => [...prev.slice(-8), { dir: 'you', text: res.transcript }]);
        onTranscriptMessage?.(res.transcript, 'input');
      } catch (err) {
        setNotice(err instanceof Error ? err.message : 'Audio transcription unavailable.');
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div>
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
            Voice &amp; Audio Intelligence
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Opt-in Gemini Live WebSocket (`/ws/nexus-voice`), neural TTS, speed control &amp; explicit barge-in interruption.
          </p>
        </div>
        <span className="font-mono-tabular text-xs font-semibold text-blue-600 dark:text-sky-400 uppercase">
          {status}
        </span>
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300"
        >
          {notice}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {status === 'listening' || status === 'connecting' ? (
          <button
            type="button"
            onClick={stopMicAndSocket}
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-700 px-3.5 py-2 text-xs font-semibold text-white"
          >
            <MicOff className="w-3.5 h-3.5" />
            Stop Microphone
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void handleActivateMic()}
            disabled={!voiceAllowed}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-white"
          >
            <Mic className="w-3.5 h-3.5" />
            Activate Mic (Opt-In)
          </button>
        )}

        <button
          type="button"
          onClick={handleInterruptSpeaking}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <Square className="w-3.5 h-3.5" />
          Interrupt Speaking
        </button>

        <button
          type="button"
          onClick={() => {
            stopMicAndSocket();
            void handleActivateMic();
          }}
          disabled={!voiceAllowed}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Reconnect
        </button>

        <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
          <Upload className="w-3.5 h-3.5" />
          Transcribe Audio
          <input
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => void handleAudioFileUpload(e.target.files?.[0] ?? null)}
          />
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <label className="space-y-1">
          <span className="font-semibold text-slate-600 dark:text-slate-300">Voice Persona</span>
          <select
            value={voiceName}
            onChange={(e) => onUpdateVoicePrefs?.({ voiceName: e.target.value })}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
          >
            {VOICES.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1">
          <span className="font-semibold text-slate-600 dark:text-slate-300">
            Speaking Rate: <span className="font-mono-tabular">{speakingRate.toFixed(2)}x</span>
          </span>
          <input
            type="range"
            min="0.75"
            max="1.4"
            step="0.05"
            value={speakingRate}
            onChange={(e) => onUpdateVoicePrefs?.({ speakingRate: Number(e.target.value) })}
            className="w-full accent-blue-600"
          />
        </label>
      </div>

      <div className="flex gap-2">
        <input
          type="text"
          value={speechTextInput}
          onChange={(e) => setSpeechTextInput(e.target.value)}
          placeholder="Test spoken synthesis or type a spoken prompt..."
          className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
        />
        <button
          type="button"
          onClick={() => void handleSynthesizeText()}
          disabled={!speechTextInput.trim()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-sky-600 hover:opacity-90 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-white"
        >
          <Volume2 className="w-3.5 h-3.5" />
          Speak
        </button>
      </div>

      {liveCaptions.length > 0 && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-1.5 max-h-40 overflow-y-auto text-xs">
          {liveCaptions.map((cap, idx) => (
            <p key={idx} className={cap.dir === 'you' ? 'text-slate-700 dark:text-slate-300' : 'text-blue-700 dark:text-sky-300'}>
              <strong className="uppercase text-[10px] mr-1.5">{cap.dir}:</strong>
              {cap.text}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
