import {
  BookmarkPlus,
  Bot,
  ExternalLink,
  FileAudio,
  Globe,
  Mic,
  MicOff,
  Send,
  Trash2,
  Volume2,
} from 'lucide-react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { useEffect, useRef, useState } from 'react';
import {
  auth,
  deleteStudyNote,
  saveStudyNote,
  signInWithGoogleFirebase,
  subscribeStudyNotes,
  syncProfileToFirestore,
  type CloudStudyNote,
} from '../lib/firebase';
import { apiFetch, getAuthToken, sanitizeExternalUrl, setAuthToken } from '../utils/api';
import { loadOfflineStudyNotes, saveOfflineStudyNotes } from '../utils/offlineCache';
import {
  getTutoringPersonality,
  TUTORING_PERSONALITIES,
  type TeachBackEvaluation,
  type TutoringPersonalityId,
} from '../lib/tutoringPersonas';
import { IsolatedCodeSandbox, StemSimulationSandbox } from './StemSandboxLab';
import type { User } from '../types/quiz';

interface StudyLabPanelProps {
  user: User | null;
  onRequireAuth: () => void;
  onUserLinked?: (user: User) => void;
  onStartQuiz?: (quizId: string) => void;
}

interface ChatTurn {
  id: string;
  role: 'user' | 'model';
  text: string;
  sources?: Array<{ title: string; uri: string }>;
}

function encodeFloat32ToBase64Pcm16(samples: Float32Array): string {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function decodeBase64Pcm16ToFloat32(base64: string): Float32Array<ArrayBuffer> {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const out = new Float32Array(new ArrayBuffer(sampleCount * 4));
  for (let i = 0; i < sampleCount; i++) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

export function StudyLabPanel({ user, onRequireAuth, onUserLinked, onStartQuiz }: StudyLabPanelProps) {
  const [activeTab, setActiveTab] = useState<'chat' | 'teachback' | 'notes' | 'audio' | 'stem' | 'code'>('chat');
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(auth.currentUser);

  // Chatbot state
  const [personality, setPersonality] = useState<TutoringPersonalityId>('professor');
  const [chatHistory, setChatHistory] = useState<ChatTurn[]>([
    {
      id: 'welcome',
      role: 'model',
      text: 'Ask me to break down a tough quiz concept, compare architectures, or toggle Google Search Grounding for live references.',
    },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [useWebSearch, setUseWebSearch] = useState(false);
  const [chatLoading, setChatLoading] = useState(false);

  // Teach-Back Mode state
  const [tbTopic, setTbTopic] = useState('Raft Leader Election');
  const [tbConcepts, setTbConcepts] = useState('term, quorum, split vote');
  const [tbExplanation, setTbExplanation] = useState('');
  const [tbSaveToMemory, setTbSaveToMemory] = useState(true);
  const [tbLoading, setTbLoading] = useState(false);
  const [tbResult, setTbResult] = useState<{
    evaluation: TeachBackEvaluation;
    savedMemoryId: string | null;
  } | null>(null);

  // Firestore Study Notes state (with offline cache fallback)
  const [notes, setNotes] = useState<CloudStudyNote[]>(() =>
    user ? loadOfflineStudyNotes(user.id).notes : [],
  );
  const [noteTopic, setNoteTopic] = useState('General Study');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  // Audio Transcriber state
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [transcript, setTranscript] = useState('');
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  // Live Voice Tutor refs (strictly refs inside audio callbacks to prevent stale closures)
  const [liveActive, setLiveActive] = useState(false);
  const [liveTopic, setLiveTopic] = useState('Algorithms & Systems');
  const [liveStatus, setLiveStatus] = useState('');
  const [liveInputTranscript, setLiveInputTranscript] = useState('');
  const [liveOutputTranscript, setLiveOutputTranscript] = useState('');

  const liveWsRef = useRef<WebSocket | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());

  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFbUser(u);
      if (!u && user) {
        const cached = loadOfflineStudyNotes(user.id);
        setNotes(cached.notes);
      } else if (!u) {
        setNotes([]);
      }
    });
    return () => unsub();
  }, [user]);

  useEffect(() => {
    if (!fbUser) {
      if (user) {
        setNotes(loadOfflineStudyNotes(user.id).notes);
      }
      return;
    }
    const unsub = subscribeStudyNotes(fbUser.uid, (items) => {
      setNotes(items);
      if (user) {
        saveOfflineStudyNotes(user.id, items);
      }
      saveOfflineStudyNotes(fbUser.uid, items);
    });
    return () => unsub();
  }, [fbUser, user]);

  const stopLiveTutor = () => {
    liveWsRef.current?.close();
    liveWsRef.current = null;
    processorRef.current?.disconnect();
    processorRef.current = null;
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {
        // ignore
      }
    });
    activeSourcesRef.current.clear();
    void inputAudioCtxRef.current?.close();
    inputAudioCtxRef.current = null;
    void outputAudioCtxRef.current?.close();
    outputAudioCtxRef.current = null;
    nextStartTimeRef.current = 0;
    setLiveActive(false);
    setLiveStatus('');
  };

  useEffect(() => {
    return () => {
      stopLiveTutor();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const handleLinkGoogleAccount = async () => {
    setErrorMsg('');
    setStatusMsg('');
    try {
      const { idToken } = await signInWithGoogleFirebase();
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      const locale = navigator.language || 'en-US';
      const res = await apiFetch<{ user: User; token: string }>('/api/auth/firebase', {
        method: 'POST',
        body: JSON.stringify({ idToken, timezone, locale }),
      });
      setAuthToken(res.token);
      await syncProfileToFirestore(res.user);
      onUserLinked?.(res.user);
      setStatusMsg('Google account linked for Firestore Study Notes & Cloud SQL sync.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to link Google account.');
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return onRequireAuth();
    const prompt = chatInput.trim();
    if (!prompt || chatLoading) return;

    setErrorMsg('');
    setStatusMsg('');
    const nextUserTurn: ChatTurn = { id: `u-${Date.now()}`, role: 'user', text: prompt };
    const updated = [...chatHistory, nextUserTurn];
    setChatHistory(updated);
    setChatInput('');
    setChatLoading(true);

    try {
      const payloadMessages = updated
        .filter((m) => m.id !== 'welcome')
        .map((m) => ({ role: m.role, text: m.text }));

      const res = await apiFetch<{
        reply: string;
        model: string;
        sources: Array<{ title: string; uri: string }>;
      }>('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({ messages: payloadMessages, useWebSearch, personality }),
      });

      setChatHistory((prev) => [
        ...prev,
        {
          id: `m-${Date.now()}`,
          role: 'model',
          text: res.reply,
          sources: res.sources,
        },
      ]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Nexus Study Chatbot failed.');
    } finally {
      setChatLoading(false);
    }
  };

  const handleEvaluateTeachBack = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return onRequireAuth();
    setErrorMsg('');
    setStatusMsg('');
    setTbLoading(true);
    try {
      const expectedConcepts = tbConcepts
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      const res = await apiFetch<{ evaluation: TeachBackEvaluation; savedMemoryId: string | null }>(
        '/api/ai/teach-back',
        {
          method: 'POST',
          body: JSON.stringify({
            topic: tbTopic,
            expectedConcepts,
            explanation: tbExplanation,
            saveToMemory: tbSaveToMemory,
          }),
        },
      );
      setTbResult(res);
      if (res.savedMemoryId) {
        setStatusMsg('Teach-Back diagnostic completed and saved to your Nexus Memory Engine.');
      } else {
        setStatusMsg('Teach-Back diagnostic completed.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Teach-Back evaluation failed.');
    } finally {
      setTbLoading(false);
    }
  };

  const handleSaveToFirestore = async (params: {
    topic: string;
    title: string;
    content: string;
    sourceType: 'manual' | 'transcript' | 'nexus_mind';
  }) => {
    setErrorMsg('');
    setStatusMsg('');
    if (!fbUser) {
      setErrorMsg('Link your Google account in the Cloud Study Notes tab to persist notes to Firestore.');
      setActiveTab('notes');
      return;
    }
    setSavingNote(true);
    try {
      await saveStudyNote(params);
      setStatusMsg('Saved note to Cloud Study Notes (Firestore).');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save note to Firestore.');
    } finally {
      setSavingNote(false);
    }
  };

  const transcribeBlob = async (blob: Blob, mimeType: string) => {
    setTranscribing(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const arrayBuffer = await blob.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      let binary = '';
      const chunk = 8192;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      const audioBase64 = btoa(binary);

      const res = await apiFetch<{ transcript: string; model: string }>('/api/ai/transcribe', {
        method: 'POST',
        body: JSON.stringify({ audioBase64, mimeType }),
      });
      setTranscript(res.transcript || '(No speech detected in recording)');
      setStatusMsg('Audio transcribed cleanly via Gemini 3.5 Transcribe.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Audio transcription failed.');
    } finally {
      setTranscribing(false);
    }
  };

  const handleToggleRecording = async () => {
    if (!user) return onRequireAuth();
    setErrorMsg('');
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordedChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(recordedChunksRef.current, { type: mimeType });
        void transcribeBlob(blob, mimeType.split(';')[0]);
      };
      recorder.start();
      setRecording(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Microphone access denied.');
    }
  };

  const handleAudioFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!user) return onRequireAuth();
    if (file.size > 9 * 1024 * 1024) {
      setErrorMsg('Please select an audio file smaller than 9 MB.');
      return;
    }
    await transcribeBlob(file, file.type || 'audio/mp3');
  };

  const handleStartLiveTutor = async () => {
    if (!user) return onRequireAuth();
    if (liveActive) {
      stopLiveTutor();
      return;
    }
    setErrorMsg('');
    setLiveInputTranscript('');
    setLiveOutputTranscript('');
    setLiveStatus('Connecting microphone & Gemini 3.8 Live session...');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      inputAudioCtxRef.current = inputCtx;
      outputAudioCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const token = getAuthToken();
      const wsUrl = `${proto}//${window.location.host}/ws/live-tutor?topic=${encodeURIComponent(liveTopic)}${token ? `&token=${encodeURIComponent(token)}` : ''}`;
      const ws = new WebSocket(wsUrl);
      liveWsRef.current = ws;

      ws.onopen = () => {
        setLiveActive(true);
        setLiveStatus('Connected — speak naturally to your Nexus Voice Tutor.');
        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        processor.onaudioprocess = (ev) => {
          if (liveWsRef.current?.readyState !== WebSocket.OPEN) return;
          const base64 = encodeFloat32ToBase64Pcm16(ev.inputBuffer.getChannelData(0));
          liveWsRef.current.send(JSON.stringify({ audio: base64 }));
        };

        source.connect(processor);
        processor.connect(inputCtx.destination);
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as {
            type?: string;
            state?: string;
            message?: string;
            audio?: string;
            interrupted?: boolean;
            inputTranscript?: string;
            outputTranscript?: string;
          };

          if (msg.type === 'error') {
            setErrorMsg(msg.message || 'Live Tutor error.');
            stopLiveTutor();
            return;
          }
          if (msg.type === 'status' && msg.state === 'ready') {
            setLiveStatus('Gemini 3.8 Live Tutor active (16kHz in / 24kHz out)');
          }
          if (msg.inputTranscript) {
            setLiveInputTranscript((prev) => `${prev} ${msg.inputTranscript}`.trim());
          }
          if (msg.outputTranscript) {
            setLiveOutputTranscript((prev) => `${prev} ${msg.outputTranscript}`.trim());
          }
          if (msg.interrupted) {
            activeSourcesRef.current.forEach((src) => {
              try {
                src.stop();
              } catch {
                // ignore
              }
            });
            activeSourcesRef.current.clear();
            if (outputAudioCtxRef.current) {
              nextStartTimeRef.current = outputAudioCtxRef.current.currentTime;
            }
          }
          if (msg.audio && outputAudioCtxRef.current) {
            const ctx = outputAudioCtxRef.current;
            const pcm = decodeBase64Pcm16ToFloat32(msg.audio);
            const buffer = ctx.createBuffer(1, pcm.length, 24000);
            buffer.copyToChannel(pcm, 0);
            const source = ctx.createBufferSource();
            source.buffer = buffer;
            source.connect(ctx.destination);
            const startAt = Math.max(ctx.currentTime, nextStartTimeRef.current);
            source.start(startAt);
            nextStartTimeRef.current = startAt + buffer.duration;
            activeSourcesRef.current.add(source);
            source.onended = () => {
              activeSourcesRef.current.delete(source);
            };
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        stopLiveTutor();
      };
    } catch (err) {
      stopLiveTutor();
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start Live Voice Tutor.');
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            Nexus AI Study Lab & Cloud Notes
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Multi-turn Gemini 4 Hydrogen tutoring with Search Grounding, Firestore Cloud Study Notes, Audio Transcription, and Live Voice Tutoring.
          </p>
        </div>

        <div className="flex flex-wrap gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          {[
            { id: 'chat', label: 'Study Chat' },
            { id: 'teachback', label: 'Teach-Back Mode' },
            { id: 'notes', label: `Cloud Notes (${notes.length})` },
            { id: 'audio', label: 'Audio & Voice Tutor' },
            { id: 'stem', label: 'STEM Simulator' },
            { id: 'code', label: 'Code Sandbox' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id as typeof activeTab)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeTab === t.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-700 dark:text-emerald-300">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {activeTab === 'chat' && (
        <div className="space-y-4">
          <div className="max-h-80 overflow-y-auto space-y-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4">
            {chatHistory.map((turn) => (
              <div
                key={turn.id}
                className={`rounded-lg p-3.5 text-xs space-y-2 ${
                  turn.role === 'user'
                    ? 'ml-auto max-w-[85%] bg-blue-600 text-white'
                    : 'mr-auto max-w-[92%] border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1424] text-slate-800 dark:text-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="font-semibold flex items-center gap-1.5">
                    {turn.role === 'model' && <Bot className="w-3.5 h-3.5 text-blue-500" />}
                    {turn.role === 'user' ? 'You' : 'Nexus Mind'}
                  </span>
                  {turn.role === 'model' && turn.id !== 'welcome' && (
                    <button
                      type="button"
                      disabled={savingNote}
                      onClick={() =>
                        void handleSaveToFirestore({
                          topic: 'Nexus Mind Chat',
                          title: turn.text.slice(0, 72) + (turn.text.length > 72 ? '...' : ''),
                          content: turn.text,
                          sourceType: 'nexus_mind',
                        })
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-sky-400 hover:underline"
                    >
                      <BookmarkPlus className="w-3 h-3" />
                      Save Note
                    </button>
                  )}
                </div>

                <p className="whitespace-pre-wrap leading-relaxed">{turn.text}</p>

                {turn.sources && turn.sources.length > 0 && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1">
                    <p className="text-[11px] font-semibold text-slate-500">Grounded Web Sources</p>
                    <div className="flex flex-wrap gap-2">
                      {turn.sources.map((src) => {
                        const safe = sanitizeExternalUrl(src.uri);
                        if (!safe) return null;
                        return (
                          <a
                            key={safe}
                            href={safe}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-blue-600 dark:text-sky-400 hover:underline"
                          >
                            {src.title}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          <form onSubmit={handleSendChat} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label htmlFor="tutor-persona-select" className="font-medium text-slate-600 dark:text-slate-300">
                  Tutoring Personality
                </label>
                <select
                  id="tutor-persona-select"
                  value={personality}
                  onChange={(e) => setPersonality(e.target.value as TutoringPersonalityId)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                >
                  {TUTORING_PERSONALITIES.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <span className="text-[11px] text-slate-500">
                  {getTutoringPersonality(personality).responseFocus}
                </span>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useWebSearch}
                  onChange={(e) => setUseWebSearch(e.target.checked)}
                />
                <Globe className="w-3.5 h-3.5 text-blue-500" />
                Use Live Google Search Grounding
              </label>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                aria-label="Ask Nexus Mind Study Chatbot"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Ask a study question, request worked examples, or check recent facts..."
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-xs"
              />
              <button
                type="submit"
                disabled={chatLoading || !chatInput.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2.5 text-xs font-semibold text-white whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                {chatLoading ? 'Thinking...' : 'Ask'}
              </button>
            </div>
          </form>
        </div>
      )}

      {activeTab === 'teachback' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={handleEvaluateTeachBack}
            className="lg:col-span-6 rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs"
          >
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Feynman Teach-Back Evaluator
              </h3>
              <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                Explain a concept in your own words to surface causal gaps, missing links, or unverified assumptions.
              </p>
            </div>

            <div>
              <label htmlFor="tb-topic" className="block font-medium mb-1">
                Concept / Topic
              </label>
              <input
                id="tb-topic"
                type="text"
                required
                minLength={2}
                value={tbTopic}
                onChange={(e) => setTbTopic(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
              />
            </div>

            <div>
              <label htmlFor="tb-concepts" className="block font-medium mb-1">
                Expected Key Concepts (optional, comma-separated)
              </label>
              <input
                id="tb-concepts"
                type="text"
                value={tbConcepts}
                onChange={(e) => setTbConcepts(e.target.value)}
                placeholder="e.g. term, quorum, heartbeat"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
              />
            </div>

            <div>
              <label htmlFor="tb-explanation" className="block font-medium mb-1">
                Your Explanation (at least 15 characters)
              </label>
              <textarea
                id="tb-explanation"
                required
                minLength={15}
                rows={5}
                value={tbExplanation}
                onChange={(e) => setTbExplanation(e.target.value)}
                placeholder="Teach this concept step by step as if explaining to a classmate..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
              />
            </div>

            <label className="flex items-center gap-2 text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={tbSaveToMemory}
                onChange={(e) => setTbSaveToMemory(e.target.checked)}
                className="accent-blue-600"
              />
              Save detected gaps to Memory Engine (respects Privacy opt-out)
            </label>

            <button
              type="submit"
              disabled={tbLoading || tbExplanation.trim().length < 15}
              className="w-full rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2.5 text-xs font-semibold text-white"
            >
              {tbLoading ? 'Evaluating Explanation...' : 'Evaluate Teach-Back'}
            </button>
          </form>

          <div className="lg:col-span-6 rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-4 text-xs">
            {!tbResult ? (
              <p className="text-slate-500 py-10 text-center">
                Submit your explanation on the left to inspect clarity, conceptual accuracy, missing causal links, and a targeted follow-up probe.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      Diagnostic Report · {tbResult.evaluation.topic}
                    </p>
                    <p className="text-[11px] text-slate-500">{tbResult.evaluation.notice}</p>
                  </div>
                  <span className="font-mono-tabular text-[11px] text-blue-600 dark:text-sky-400">
                    Source: {tbResult.evaluation.evaluationSource === 'gemini_live' ? 'Gemini Live' : 'Local Rubric'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                    <p className="text-slate-500">Clarity Score</p>
                    <p className="mt-1 font-mono-tabular text-lg font-bold text-slate-900 dark:text-slate-100">
                      {tbResult.evaluation.clarityScore}%
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                    <p className="text-slate-500">Conceptual Accuracy</p>
                    <p className="mt-1 font-mono-tabular text-lg font-bold text-emerald-600 dark:text-emerald-400">
                      {tbResult.evaluation.conceptualAccuracyScore}%
                    </p>
                  </div>
                </div>

                {tbResult.evaluation.strengths.length > 0 && (
                  <div className="space-y-1">
                    <p className="font-semibold text-slate-800 dark:text-slate-200">Strengths</p>
                    <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-slate-300">
                      {tbResult.evaluation.strengths.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {tbResult.evaluation.missingLinks.length > 0 && (
                  <div className="space-y-1">
                    <p className="font-semibold text-amber-700 dark:text-amber-300">Missing Links</p>
                    <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-slate-300">
                      {tbResult.evaluation.missingLinks.map((m) => (
                        <li key={m}>{m}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {tbResult.evaluation.detectedMisconceptions.length > 0 && (
                  <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 space-y-1">
                    <p className="font-semibold text-red-700 dark:text-red-300">Detected Misconceptions</p>
                    <ul className="list-disc pl-4 space-y-0.5 text-red-700 dark:text-red-300">
                      {tbResult.evaluation.detectedMisconceptions.map((d) => (
                        <li key={d}>{d}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 p-3 space-y-1.5">
                  <p className="font-semibold text-slate-800 dark:text-slate-200">Coaching Feedback</p>
                  <p className="text-slate-600 dark:text-slate-300">{tbResult.evaluation.coachingFeedback}</p>
                  <p className="pt-1 font-medium text-blue-600 dark:text-sky-400">
                    Follow-Up Probe: {tbResult.evaluation.followUpQuestion}
                  </p>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {activeTab === 'notes' && (
        <div className="space-y-5">
          {!fbUser ? (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-6 text-center space-y-3">
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Link your Google account via Firebase Authentication to sync personal Cloud Study Notes in real time with Firestore.
              </p>
              <button
                type="button"
                onClick={handleLinkGoogleAccount}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
              >
                Sign in with Google for Cloud Sync
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await handleSaveToFirestore({
                    topic: noteTopic,
                    title: noteTitle,
                    content: noteContent,
                    sourceType: 'manual',
                  });
                  setNoteTitle('');
                  setNoteContent('');
                }}
                className="lg:col-span-5 space-y-3 rounded-lg border border-slate-200 dark:border-slate-800 p-4"
              >
                <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Add Study Note ({fbUser.email})
                </h3>
                <input
                  type="text"
                  maxLength={120}
                  value={noteTopic}
                  onChange={(e) => setNoteTopic(e.target.value)}
                  placeholder="Topic (e.g. Distributed Consensus)"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="Note Title"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                />
                <textarea
                  required
                  rows={4}
                  maxLength={8000}
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  placeholder="Key formulas, definitions, or misconceptions..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={savingNote}
                  className="w-full rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
                >
                  {savingNote ? 'Syncing...' : 'Save to Firestore'}
                </button>
              </form>

              <div className="lg:col-span-7 space-y-2.5 max-h-80 overflow-y-auto">
                {notes.length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">
                    No Cloud Study Notes saved yet. Create one manually or save replies from Study Chat or Audio Transcriber.
                  </p>
                ) : (
                  notes.map((n) => (
                    <div key={n.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-[11px] font-mono-tabular text-blue-600 dark:text-sky-400">
                            {n.topic} · {n.sourceType.replace('_', ' ')}
                          </p>
                          <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {n.title}
                          </h4>
                        </div>
                        <button
                          type="button"
                          aria-label={`Delete note ${n.title}`}
                          onClick={() => void deleteStudyNote(n.id)}
                          className="text-slate-400 hover:text-red-500 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-wrap">{n.content}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'audio' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Audio Transcriber */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <FileAudio className="w-4 h-4 text-blue-500" />
                Audio Lecture Transcriber
              </h3>
              <span className="text-[11px] font-mono-tabular text-slate-500">gemini-3.5-transcribe</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Record voice notes directly or upload an audio file (<span className="font-mono-tabular">.mp3, .wav, .webm</span>) to generate clean study transcripts.
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={transcribing}
                onClick={handleToggleRecording}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white ${
                  recording ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {recording ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                {recording ? 'Stop & Transcribe' : 'Record Voice Note'}
              </button>

              <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
                Upload Audio File
                <input
                  type="file"
                  accept="audio/*"
                  onChange={handleAudioFileUpload}
                  className="hidden"
                />
              </label>
            </div>

            {transcribing && (
              <p className="text-xs text-blue-600 dark:text-sky-400">Transcribing audio via Gemini 3.5...</p>
            )}

            {transcript && (
              <div className="space-y-2">
                <textarea
                  rows={5}
                  value={transcript}
                  onChange={(e) => setTranscript(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-xs"
                />
                <button
                  type="button"
                  disabled={savingNote}
                  onClick={() =>
                    void handleSaveToFirestore({
                      topic: 'Audio Transcript',
                      title: `Lecture Note (${new Date().toLocaleDateString()})`,
                      content: transcript,
                      sourceType: 'transcript',
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-600 text-blue-600 dark:text-sky-400 px-3 py-1.5 text-xs font-semibold hover:bg-blue-600 hover:text-white transition-colors"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  Save Transcript to Cloud Notes
                </button>
              </div>
            )}
          </div>

          {/* Real-Time Live Voice Tutor */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Volume2 className="w-4 h-4 text-blue-500" />
                Live Voice Study Tutor
              </h3>
              <span className="text-[11px] font-mono-tabular text-slate-500">gemini-3.8-live</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Start a low-latency two-way spoken tutoring session (<span className="font-mono-tabular">16kHz PCM in / 24kHz PCM out</span>).
            </p>

            <div className="flex gap-2">
              <input
                type="text"
                aria-label="Live Tutor Study Topic"
                disabled={liveActive}
                value={liveTopic}
                onChange={(e) => setLiveTopic(e.target.value)}
                placeholder="Topic focus..."
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
              />
              <button
                type="button"
                onClick={handleStartLiveTutor}
                className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white ${
                  liveActive ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {liveActive ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                {liveActive ? 'End Voice Session' : 'Start Live Tutor'}
              </button>
            </div>

            {liveStatus && (
              <p className="text-xs font-mono-tabular text-blue-600 dark:text-sky-400">{liveStatus}</p>
            )}

            {(liveInputTranscript || liveOutputTranscript) && (
              <div className="space-y-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 p-3 text-xs">
                {liveInputTranscript && (
                  <p><strong>You:</strong> {liveInputTranscript}</p>
                )}
                {liveOutputTranscript && (
                  <p className="text-blue-700 dark:text-sky-300"><strong>Tutor:</strong> {liveOutputTranscript}</p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'stem' && <StemSimulationSandbox onStartQuiz={onStartQuiz} />}

      {activeTab === 'code' && <IsolatedCodeSandbox />}
    </section>
  );
}
