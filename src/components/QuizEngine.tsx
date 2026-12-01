import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bookmark,
  BookOpen,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Flag,
  Mic,
  MicOff,
  Shuffle,
  SlidersHorizontal,
  StickyNote,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NexusVisionPanel } from './NexusVisionPanel';
import { apiFetch, sanitizeExternalUrl } from '../utils/api';
import { matchGlobalShortcut } from '../utils/globalShortcuts';
import { parseScenarioBrief } from '../lib/assessmentComposer';
import { isTimeWarningActive } from '../lib/quizSettings';
import {
  formatSpeechErrorMessage,
  getSpeechRecognitionConstructor,
  isVoiceDictationEligible,
  mergeDictatedTranscript,
  type SpeechRecognitionInstanceLike,
} from '../utils/speechDictation';
import type {
  ConfidenceLevel,
  ConfidenceMap,
  DifficultyLevel,
  QuestionRecord,
  QuizRecord,
  SubmittedResponseMap,
} from '../types/quiz';

interface QuizEngineProps {
  attemptId: string;
  quiz: QuizRecord;
  questions: QuestionRecord[];
  initialAnswers: SubmittedResponseMap;
  initialConfidenceMap?: ConfidenceMap;
  expiresAt: string;
  recovered: boolean;
  initialExpertMode?: boolean;
  onRestartWithMode?: (options: { shuffleQuestions?: boolean; expertMode?: boolean }) => void;
  onSubmitted: (attemptId: string) => void;
  onExit: () => void;
}

export function QuizEngine({
  attemptId,
  quiz,
  questions,
  initialAnswers,
  initialConfidenceMap,
  expiresAt,
  recovered,
  initialExpertMode = false,
  onRestartWithMode,
  onSubmitted,
  onExit,
}: QuizEngineProps) {
  const [answers, setAnswers] = useState<SubmittedResponseMap>(initialAnswers || {});
  const [confidenceMap, setConfidenceMap] = useState<ConfidenceMap>(initialConfidenceMap || {});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [viewMode, setViewMode] = useState<'single' | 'all'>('single');
  const [flagged, setFlagged] = useState<Record<string, boolean>>({});
  const [bookmarked, setBookmarked] = useState<Record<string, boolean>>({});
  const [showResources, setShowResources] = useState(false);
  const [visionOpen, setVisionOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [expertMode, setExpertMode] = useState(initialExpertMode);
  const [shuffleActive, setShuffleActive] = useState(Boolean(quiz.randomizeQuestions));
  const [quickNotesOpen, setQuickNotesOpen] = useState(false);
  const [quickNotes, setQuickNotes] = useState(() => {
    try {
      return sessionStorage.getItem(`qvn_quick_notes_${attemptId}`) || '';
    } catch {
      return '';
    }
  });
  const [audioMuted, setAudioMuted] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [errorMsg, setErrorMsg] = useState('');
  const [adaptiveEnabled, setAdaptiveEnabled] = useState(!initialExpertMode);
  const [adaptiveLoading, setAdaptiveLoading] = useState(false);
  const [adaptiveState, setAdaptiveState] = useState<{
    baselineAccuracy: number;
    completedAttempts: number;
    estimatedTheta: number;
    targetDifficulty: DifficultyLevel;
    rationale: string;
    weakTopics: string[];
  } | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(() =>
    Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000)),
  );
  const [dictatingQuestionId, setDictatingQuestionId] = useState<string | null>(null);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [speechNotice, setSpeechNotice] = useState<{ questionId: string; message: string } | null>(null);

  const answersRef = useRef(answers);
  answersRef.current = answers;
  const confidenceRef = useRef(confidenceMap);
  confidenceRef.current = confidenceMap;
  const submittedOnceRef = useRef(false);
  const initialAdaptiveJumpRef = useRef(false);
  const warningPlayedRef = useRef(false);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const dictatingQuestionIdRef = useRef<string | null>(null);

  useEffect(() => {
    setExpertMode(initialExpertMode);
    if (initialExpertMode) {
      setAdaptiveEnabled(false);
      setShowResources(false);
      setVisionOpen(false);
    }
  }, [initialExpertMode]);

  useEffect(() => {
    try {
      sessionStorage.setItem(`qvn_quick_notes_${attemptId}`, quickNotes);
    } catch {
      // Ignore storage errors in restricted environments
    }
  }, [attemptId, quickNotes]);

  const timeWarning = isTimeWarningActive(secondsLeft);

  useEffect(() => {
    if (!timeWarning || warningPlayedRef.current || audioMuted) return;
    warningPlayedRef.current = true;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.36);
      window.setTimeout(() => {
        void ctx.close().catch(() => {});
      }, 500);
    } catch {
      // Ignore browser autoplay block
    }
  }, [timeWarning, audioMuted]);

  const persistAnswers = useCallback(
    async (nextAnswers: SubmittedResponseMap, nextConfidence?: ConfidenceMap) => {
      setSaveState('saving');
      try {
        await apiFetch(`/api/attempts/${attemptId}/save`, {
          method: 'PUT',
          body: JSON.stringify({
            answers: nextAnswers,
            confidenceMap: nextConfidence ?? confidenceRef.current,
          }),
        });
        setSaveState('saved');
      } catch {
        setSaveState('error');
      }
    },
    [attemptId],
  );

  const handleFinalSubmit = useCallback(async () => {
    if (submittedOnceRef.current) return;
    submittedOnceRef.current = true;
    setSubmitting(true);
    setErrorMsg('');
    try {
      await apiFetch(`/api/attempts/${attemptId}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          answers: answersRef.current,
          confidenceMap: confidenceRef.current,
        }),
      });
      onSubmitted(attemptId);
    } catch (err) {
      submittedOnceRef.current = false;
      setSubmitting(false);
      setErrorMsg(err instanceof Error ? err.message : 'Submission failed.');
    }
  }, [attemptId, onSubmitted]);

  // Countdown synced to server expiresAt
  useEffect(() => {
    const id = window.setInterval(() => {
      const rem = Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(rem);
      if (rem <= 0 && !submittedOnceRef.current) {
        clearInterval(id);
        handleFinalSubmit();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [expiresAt, handleFinalSubmit]);

  const fetchAdaptiveCalibration = useCallback(
    async (currentQuestionId: string | null, jumpToNext: boolean) => {
      setAdaptiveLoading(true);
      try {
        const res = await apiFetch<{
          nextQuestionId: string | null;
          adaptiveState: {
            baselineAccuracy: number;
            completedAttempts: number;
            estimatedTheta: number;
            targetDifficulty: DifficultyLevel;
            rationale: string;
            weakTopics: string[];
          };
        }>(`/api/attempts/${attemptId}/adaptive-next`, {
          method: 'POST',
          body: JSON.stringify({
            answers: answersRef.current,
            currentQuestionId,
          }),
        });
        setAdaptiveState(res.adaptiveState);
        if (jumpToNext && res.nextQuestionId) {
          const targetIdx = questions.findIndex((q) => q.id === res.nextQuestionId);
          if (targetIdx >= 0) {
            setCurrentIndex(targetIdx);
            return true;
          }
        }
        return false;
      } catch {
        return false;
      } finally {
        setAdaptiveLoading(false);
      }
    },
    [attemptId, questions],
  );

  useEffect(() => {
    if (initialAdaptiveJumpRef.current) return;
    initialAdaptiveJumpRef.current = true;
    void fetchAdaptiveCalibration(null, !recovered && Object.keys(initialAnswers || {}).length === 0);
  }, [fetchAdaptiveCalibration, initialAnswers, recovered]);

  const handleNextStep = useCallback(async () => {
    const currentQ = questions[currentIndex];
    if (adaptiveEnabled && currentQ) {
      const jumped = await fetchAdaptiveCalibration(currentQ.id, true);
      if (jumped) return;
    }
    setCurrentIndex((i) => Math.min(questions.length - 1, i + 1));
  }, [adaptiveEnabled, currentIndex, fetchAdaptiveCalibration, questions]);

  // Keyboard navigation in single-question mode + Escape + Cmd/Ctrl+Enter submission shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const action = matchGlobalShortcut(e);
      if (action === 'submit-active') {
        e.preventDefault();
        if (confirmOpen && !submitting) {
          void handleFinalSubmit();
        } else if (!confirmOpen) {
          setConfirmOpen(true);
        }
        return;
      }
      if (e.key === 'Escape' && confirmOpen && !submitting) {
        setConfirmOpen(false);
        return;
      }
      if (confirmOpen) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (viewMode === 'single') {
        if (e.key === 'ArrowRight') void handleNextStep();
        if (e.key === 'ArrowLeft') setCurrentIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewMode, confirmOpen, submitting, handleNextStep, handleFinalSubmit]);

  const updateAnswer = useCallback(
    (questionId: string, val: unknown) => {
      setAnswers((prev) => {
        const next = { ...prev, [questionId]: val };
        void persistAnswers(next, confidenceRef.current);
        return next;
      });
    },
    [persistAnswers],
  );

  const updateConfidence = useCallback(
    (questionId: string, level: ConfidenceLevel) => {
      setConfidenceMap((prev) => {
        const next: ConfidenceMap = { ...prev, [questionId]: level };
        void persistAnswers(answersRef.current, next);
        return next;
      });
    },
    [persistAnswers],
  );

  const stopSpeechDictation = useCallback(() => {
    const active = recognitionRef.current;
    recognitionRef.current = null;
    dictatingQuestionIdRef.current = null;
    if (active) {
      active.onresult = null;
      active.onerror = null;
      active.onend = null;
      try {
        active.stop();
      } catch {
        try {
          active.abort();
        } catch {
          // ignore cleanup failure
        }
      }
    }
    setDictatingQuestionId(null);
    setInterimTranscript('');
  }, []);

  useEffect(() => {
    stopSpeechDictation();
  }, [currentIndex, viewMode, stopSpeechDictation]);

  useEffect(() => () => stopSpeechDictation(), [stopSpeechDictation]);

  const handleToggleDictation = useCallback(
    (questionId: string) => {
      if (dictatingQuestionIdRef.current === questionId) {
        stopSpeechDictation();
        return;
      }

      stopSpeechDictation();
      setSpeechNotice(null);

      const SpeechRecognitionCtor = getSpeechRecognitionConstructor();
      if (!SpeechRecognitionCtor) {
        setSpeechNotice({
          questionId,
          message:
            'Voice dictation uses the browser Web Speech API (supported in Chrome, Edge, and Safari). You can type your answer directly below.',
        });
        return;
      }

      try {
        const recognition = new SpeechRecognitionCtor();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang =
          (typeof document !== 'undefined' && document.documentElement.lang) || 'en-US';

        recognition.onresult = (event) => {
          let finalizedChunk = '';
          let interimChunk = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const segment = event.results[i];
            const transcriptText = segment?.[0]?.transcript ?? '';
            if (!transcriptText) continue;
            if (segment.isFinal) {
              finalizedChunk += `${transcriptText} `;
            } else {
              interimChunk += `${transcriptText} `;
            }
          }

          if (finalizedChunk.trim()) {
            const currentVal = String(answersRef.current[questionId] ?? '');
            updateAnswer(questionId, mergeDictatedTranscript(currentVal, finalizedChunk));
          }
          setInterimTranscript(interimChunk.trim());
        };

        recognition.onerror = (event) => {
          const msg = formatSpeechErrorMessage(event.error);
          if (msg) {
            setSpeechNotice({ questionId, message: msg });
          }
          stopSpeechDictation();
        };

        recognition.onend = () => {
          if (dictatingQuestionIdRef.current === questionId) {
            recognitionRef.current = null;
            dictatingQuestionIdRef.current = null;
            setDictatingQuestionId(null);
            setInterimTranscript('');
          }
        };

        recognitionRef.current = recognition;
        dictatingQuestionIdRef.current = questionId;
        setDictatingQuestionId(questionId);
        recognition.start();
      } catch {
        stopSpeechDictation();
        setSpeechNotice({
          questionId,
          message: 'Unable to start voice dictation in this browser context. Please type your response.',
        });
      }
    },
    [stopSpeechDictation, updateAnswer],
  );

  const answeredCount = useMemo(
    () =>
      questions.filter((q) => {
        const v = answers[q.id];
        if (v === undefined || v === null || v === '') return false;
        if (Array.isArray(v)) return v.length > 0;
        if (typeof v === 'object') return Object.keys(v as object).length > 0;
        return true;
      }).length,
    [questions, answers],
  );

  const hasOtherUnansweredQuestion = useMemo(() => {
    const currentId = questions[currentIndex]?.id;
    return questions.some((q) => {
      if (q.id === currentId) return false;
      const v = answers[q.id];
      if (v === undefined || v === null || v === '') return true;
      if (Array.isArray(v)) return v.length === 0;
      if (typeof v === 'object') return Object.keys(v as object).length === 0;
      return false;
    });
  }, [questions, currentIndex, answers]);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const renderQuestionCard = (q: QuestionRecord, idx: number) => {
    const val = answers[q.id];
    const safeMedia = sanitizeExternalUrl(q.mediaUrl);

    return (
      <section
        key={q.id}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800/80 pb-4">
          <div className="space-y-1">
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
              Question {idx + 1} of {questions.length} · {q.topic} · <span className="capitalize">{q.difficulty}</span> · {q.marks} pts
              {quiz.negativeMarking && q.negativeMarks > 0 ? ` · -${q.negativeMarks} penalty` : ''}
            </p>
            <h2 className="font-display text-lg sm:text-xl font-semibold text-slate-900 dark:text-slate-100 whitespace-pre-line">
              {q.title}
            </h2>
            {q.description && q.type !== 'scenario' && (
              <p className="text-sm text-slate-600 dark:text-slate-400">{q.description}</p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setBookmarked((b) => ({ ...b, [q.id]: !b[q.id] }))}
              aria-pressed={Boolean(bookmarked[q.id])}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                bookmarked[q.id]
                  ? 'border-blue-500 bg-blue-500/10 text-blue-600 dark:text-sky-400'
                  : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" />
              Bookmark
            </button>
            <button
              type="button"
              onClick={() => setFlagged((f) => ({ ...f, [q.id]: !f[q.id] }))}
              aria-pressed={Boolean(flagged[q.id])}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                flagged[q.id]
                  ? 'border-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                  : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
              }`}
            >
              <Flag className="w-3.5 h-3.5" />
              Review
            </button>
          </div>
        </div>

        {/* Structured Scenario Decision Brief */}
        {q.type === 'scenario' && q.description && (() => {
          const brief = parseScenarioBrief(q.description);
          if (!brief.context && brief.constraints.length === 0 && !brief.objective) return null;
          return (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-2.5 text-xs">
              <p className="font-mono-tabular text-[11px] font-semibold uppercase tracking-wider text-blue-600 dark:text-sky-400">
                Scenario Decision Brief
              </p>
              {brief.context && (
                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">{brief.context}</p>
              )}
              {brief.constraints.length > 0 && (
                <div>
                  <p className="font-semibold text-slate-600 dark:text-slate-400 mb-1">Operational Constraints</p>
                  <ul className="list-disc pl-4 space-y-0.5 text-slate-700 dark:text-slate-300">
                    {brief.constraints.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                </div>
              )}
              {brief.objective && (
                <p className="text-slate-700 dark:text-slate-200">
                  <span className="font-semibold">Decision Objective:</span> {brief.objective}
                </p>
              )}
            </div>
          );
        })()}

        {/* Attached Question Media */}
        {safeMedia && q.mediaType === 'image' && (
          <img
            src={safeMedia}
            alt="Question reference visual"
            referrerPolicy="no-referrer"
            className="max-h-72 rounded-lg border border-slate-200 dark:border-slate-800 object-contain"
          />
        )}
        {safeMedia && q.mediaType === 'audio' && (
          <audio controls src={safeMedia} className="w-full" />
        )}
        {safeMedia && q.mediaType === 'video' && (
          <video controls src={safeMedia} className="max-h-72 w-full rounded-lg border border-slate-200 dark:border-slate-800" />
        )}

        {/* Answer Input by Question Type */}
        {(q.type === 'multiple_choice' ||
          q.type === 'true_false' ||
          q.type === 'image_based' ||
          q.type === 'audio_based' ||
          q.type === 'video_based' ||
          q.type === 'scenario') && (
          <fieldset className="space-y-2.5">
            <legend className="sr-only">Select one answer</legend>
            {q.options.map((opt, optIdx) => {
              const selected = String(val ?? '') === opt.id;
              return (
                <label
                  key={opt.id}
                  className={`flex items-center gap-3 rounded-lg border p-3.5 cursor-pointer transition-colors ${
                    selected
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-slate-900 dark:text-white'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <input
                    type="radio"
                    name={`q-${q.id}`}
                    value={opt.id}
                    checked={selected}
                    onChange={() => updateAnswer(q.id, opt.id)}
                    className="h-4 w-4 accent-blue-600"
                  />
                  <span className="font-mono-tabular text-xs text-slate-400 uppercase">{String.fromCharCode(65 + optIdx)}.</span>
                  <span className="text-sm">{opt.text}</span>
                </label>
              );
            })}
          </fieldset>
        )}

        {q.type === 'multiple_select' && (
          <fieldset className="space-y-2.5">
            <legend className="text-xs text-slate-500 dark:text-slate-400 mb-1">Select all matching options</legend>
            {q.options.map((opt) => {
              const selectedList = Array.isArray(val) ? (val as string[]) : [];
              const checked = selectedList.includes(opt.id);
              return (
                <label
                  key={opt.id}
                  className={`flex items-center gap-3 rounded-lg border p-3.5 cursor-pointer transition-colors ${
                    checked
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-slate-900 dark:text-white'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      const next = checked
                        ? selectedList.filter((x) => x !== opt.id)
                        : [...selectedList, opt.id];
                      updateAnswer(q.id, next);
                    }}
                    className="h-4 w-4 accent-blue-600"
                  />
                  <span className="text-sm">{opt.text}</span>
                </label>
              );
            })}
          </fieldset>
        )}

        {(q.type === 'fill_blank' || q.type === 'short_answer' || q.type === 'formula' || q.type === 'code_output') && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor={`input-${q.id}`} className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                {q.type === 'formula' ? 'Enter mathematical expression' : q.type === 'code_output' ? 'Enter exact output' : 'Your answer'}
              </label>
              {isVoiceDictationEligible(q.type) && (
                <button
                  type="button"
                  aria-pressed={dictatingQuestionId === q.id}
                  onClick={() => handleToggleDictation(q.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                    dictatingQuestionId === q.id
                      ? 'border-red-500/60 bg-red-500/10 text-red-600 dark:text-red-400'
                      : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {dictatingQuestionId === q.id ? (
                    <>
                      <MicOff className="w-3.5 h-3.5" />
                      Stop Dictation
                    </>
                  ) : (
                    <>
                      <Mic className="w-3.5 h-3.5" />
                      Dictate Answer
                    </>
                  )}
                </button>
              )}
            </div>
            <input
              id={`input-${q.id}`}
              type="text"
              value={String(val ?? '')}
              onChange={(e) => updateAnswer(q.id, e.target.value)}
              placeholder={
                isVoiceDictationEligible(q.type)
                  ? 'Type your response or click Dictate Answer...'
                  : 'Type your response...'
              }
              className={`w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm ${
                q.type === 'formula' || q.type === 'code_output' ? 'font-mono' : ''
              }`}
            />
            {isVoiceDictationEligible(q.type) && dictatingQuestionId === q.id && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-lg border border-blue-500/30 bg-blue-500/5 px-3 py-2 text-xs text-blue-700 dark:text-sky-300"
              >
                Listening via Web Speech API...{' '}
                {interimTranscript ? (
                  <span className="italic text-slate-600 dark:text-slate-300">“{interimTranscript}”</span>
                ) : (
                  'Speak clearly into your microphone.'
                )}
              </div>
            )}
            {isVoiceDictationEligible(q.type) && speechNotice?.questionId === q.id && (
              <div
                role="status"
                className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300"
              >
                {speechNotice.message}
              </div>
            )}
          </div>
        )}

        {q.type === 'long_answer' && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor={`textarea-${q.id}`} className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Detailed response
              </label>
              <button
                type="button"
                aria-pressed={dictatingQuestionId === q.id}
                onClick={() => handleToggleDictation(q.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                  dictatingQuestionId === q.id
                    ? 'border-red-500/60 bg-red-500/10 text-red-600 dark:text-red-400'
                    : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {dictatingQuestionId === q.id ? (
                  <>
                    <MicOff className="w-3.5 h-3.5" />
                    Stop Dictation
                  </>
                ) : (
                  <>
                    <Mic className="w-3.5 h-3.5" />
                    Dictate Answer
                  </>
                )}
              </button>
            </div>
            <textarea
              id={`textarea-${q.id}`}
              rows={5}
              value={String(val ?? '')}
              onChange={(e) => updateAnswer(q.id, e.target.value)}
              placeholder="Write a thorough explanation or click Dictate Answer..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm"
            />
            {dictatingQuestionId === q.id && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-lg border border-blue-500/30 bg-blue-500/5 px-3 py-2 text-xs text-blue-700 dark:text-sky-300"
              >
                Listening via Web Speech API...{' '}
                {interimTranscript ? (
                  <span className="italic text-slate-600 dark:text-slate-300">“{interimTranscript}”</span>
                ) : (
                  'Speak clearly into your microphone.'
                )}
              </div>
            )}
            {speechNotice?.questionId === q.id && (
              <div
                role="status"
                className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300"
              >
                {speechNotice.message}
              </div>
            )}
          </div>
        )}

        {q.type === 'numeric' && (
          <div>
            <label htmlFor={`num-${q.id}`} className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Numeric Value
            </label>
            <input
              id={`num-${q.id}`}
              type="number"
              step="any"
              value={val !== undefined && val !== null ? String(val) : ''}
              onChange={(e) => updateAnswer(q.id, e.target.value)}
              placeholder="0.00"
              className="w-full max-w-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm font-mono-tabular"
            />
          </div>
        )}

        {q.type === 'ordering' && (
          <div className="space-y-2">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Arrange items in the correct top-to-bottom sequence.
            </p>
            {(() => {
              const items: string[] = Array.isArray(val) && val.length > 0
                ? (val as string[])
                : q.options.map((o) => o.text);
              return items.map((text, itemIdx) => (
                <div
                  key={`${q.id}-${text}`}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5"
                >
                  <div className="flex items-center gap-3 text-sm">
                    <span className="font-mono-tabular text-xs text-slate-400">{itemIdx + 1}.</span>
                    <span>{text}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Move "${text}" up`}
                      disabled={itemIdx === 0}
                      onClick={() => {
                        const copy = [...items];
                        [copy[itemIdx - 1], copy[itemIdx]] = [copy[itemIdx], copy[itemIdx - 1]];
                        updateAnswer(q.id, copy);
                      }}
                      className="p-1.5 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move "${text}" down`}
                      disabled={itemIdx === items.length - 1}
                      onClick={() => {
                        const copy = [...items];
                        [copy[itemIdx + 1], copy[itemIdx]] = [copy[itemIdx], copy[itemIdx + 1]];
                        updateAnswer(q.id, copy);
                      }}
                      className="p-1.5 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ));
            })()}
          </div>
        )}

        {q.type === 'matching' && (
          <div className="space-y-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Pair each prompt on the left with its corresponding match.
            </p>
            {(() => {
              const pairs = q.matchingPairs ?? [];
              const allMatches = pairs.map((p) => p.match);
              const currentMap =
                typeof val === 'object' && val !== null ? (val as Record<string, string>) : {};
              return pairs.map((pair) => (
                <div key={pair.prompt} className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm font-medium">
                    {pair.prompt}
                  </div>
                  <select
                    aria-label={`Match for ${pair.prompt}`}
                    value={currentMap[pair.prompt] || ''}
                    onChange={(e) => {
                      updateAnswer(q.id, { ...currentMap, [pair.prompt]: e.target.value });
                    }}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                  >
                    <option value="">Select match...</option>
                    {allMatches.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
              ));
            })()}
          </div>
        )}

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Response Confidence (Calibration Analytics)
          </span>
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 p-0.5 bg-slate-100 dark:bg-slate-900" role="group" aria-label={`Confidence rating for question ${idx + 1}`}>
            {(
              [
                { id: 'low', label: 'Uncertain' },
                { id: 'medium', label: 'Moderate' },
                { id: 'high', label: 'Confident' },
              ] as const
            ).map((opt) => {
              const selected = confidenceMap[q.id] === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => updateConfidence(q.id, opt.id)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${
                    selected
                      ? opt.id === 'high'
                        ? 'bg-emerald-600 text-white'
                        : opt.id === 'medium'
                          ? 'bg-blue-600 text-white'
                          : 'bg-amber-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>
    );
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-6">
      <AnimatePresence>
        {focusMode && (
          <motion.div
            key="focus-mode-dimmer"
            data-testid="focus-mode-dimmer"
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.88 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            className="fixed inset-0 z-[45] bg-slate-950 backdrop-blur-[2px]"
          />
        )}
      </AnimatePresence>

      <div className={focusMode ? 'mx-auto max-w-5xl space-y-5' : 'space-y-6'}>
      {/* Examination Header Bar (elevated above focus-mode dimmer) */}
      <motion.div
        animate={{
          boxShadow: focusMode ? '0 20px 50px -18px rgba(2, 6, 23, 0.75)' : '0 0 0 0 rgba(0, 0, 0, 0)',
        }}
        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        className={`rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-4 space-y-3 ${
          focusMode ? 'relative z-[46]' : ''
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {quiz.category} · Pass {quiz.passingScore}% ·{' '}
              {quiz.negativeMarking ? 'Negative marking active' : 'No negative penalty'}
              {quiz.extendedTime ? ' · Extended Time (1.5x)' : ''}
              {expertMode ? ' · Expert Mode (1.5x XP · No Hints)' : ''}
              {recovered ? ' · Attempt recovered' : ''}
            </p>
            <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              {quiz.title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {saveState === 'saving' ? 'Saving...' : saveState === 'error' ? 'Save warning' : 'Auto-saved'}
            </span>

            <div
              aria-label="Remaining time"
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-mono-tabular font-semibold ${
                secondsLeft <= 60
                  ? 'border-red-500 bg-red-500/15 text-red-600 dark:text-red-400 animate-pulse'
                  : 'border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100'
              }`}
            >
              <Clock className="w-4 h-4" />
              {formatTimer(secondsLeft)}
            </div>

            <button
              type="button"
              onClick={() => setAudioMuted((m) => !m)}
              aria-label={audioMuted ? 'Unmute timer warning sound' : 'Mute timer warning sound'}
              className="rounded-lg border border-slate-200 dark:border-slate-800 p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            >
              {audioMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            <button
              type="button"
              aria-pressed={focusMode}
              onClick={() => setFocusMode((f) => !f)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                focusMode
                  ? 'border-blue-500 bg-blue-600 text-white'
                  : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              {focusMode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {focusMode ? 'Exit Focus Mode' : 'Focus Mode'}
            </button>

            <button
              type="button"
              aria-pressed={expertMode}
              onClick={() => {
                const nextExpert = !expertMode;
                setExpertMode(nextExpert);
                if (nextExpert) {
                  setAdaptiveEnabled(false);
                  setShowResources(false);
                  setVisionOpen(false);
                }
                if (onRestartWithMode && Object.keys(answers).length === 0) {
                  onRestartWithMode({ expertMode: nextExpert, shuffleQuestions: shuffleActive });
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                expertMode
                  ? 'border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                  : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              Expert Mode {expertMode ? 'On (1.5x)' : 'Off'}
            </button>

            <button
              type="button"
              aria-pressed={shuffleActive}
              onClick={() => {
                const nextShuffle = !shuffleActive;
                setShuffleActive(nextShuffle);
                if (onRestartWithMode && Object.keys(answers).length === 0) {
                  onRestartWithMode({ shuffleQuestions: nextShuffle, expertMode });
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                shuffleActive
                  ? 'border-blue-500/60 bg-blue-500/10 text-blue-700 dark:text-sky-300'
                  : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Shuffle className="w-3.5 h-3.5" />
              Shuffle Questions
            </button>

            <motion.div
              animate={{ opacity: focusMode ? 0.22 : 1 }}
              transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              style={{ pointerEvents: focusMode ? 'none' : 'auto' }}
              className="flex flex-wrap items-center gap-2.5"
            >
              <div className="flex rounded-lg border border-slate-200 dark:border-slate-800 p-0.5 bg-slate-100 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setViewMode('single')}
                  className={`px-2.5 py-1 text-xs font-medium rounded ${
                    viewMode === 'single' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white' : 'text-slate-500'
                  }`}
                >
                  One by One
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('all')}
                  className={`px-2.5 py-1 text-xs font-medium rounded ${
                    viewMode === 'all' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white' : 'text-slate-500'
                  }`}
                >
                  All Questions
                </button>
              </div>

              {!expertMode && (
                <button
                  type="button"
                  onClick={() => setVisionOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-500/10 px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-sky-300 hover:bg-blue-500/20 whitespace-nowrap"
                >
                  <Eye className="w-3.5 h-3.5" />
                  Nexus Vision
                </button>
              )}

              {!expertMode && quiz.resources.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowResources((r) => !r)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-xs font-medium whitespace-nowrap"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  Study Aids ({quiz.resources.length})
                </button>
              )}
            </motion.div>
          </div>
        </div>

        {/* Time Warning Alert Banner & Pulsing Bar (< 60s) */}
        {timeWarning && (
          <div
            role="alert"
            className="rounded-lg border border-red-500/60 bg-red-500/10 px-4 py-2.5 space-y-2 animate-pulse"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-red-700 dark:text-red-300">
              <span className="inline-flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" />
                Time Warning: Less than 60 seconds remaining ({formatTimer(secondsLeft)})!
              </span>
              <span className="font-mono-tabular">Auto-submit at 00:00</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-red-200 dark:bg-red-950 overflow-hidden">
              <div
                className="h-full bg-red-600 transition-all"
                style={{ width: `${Math.min(100, Math.max(2, (secondsLeft / 60) * 100))}%` }}
              />
            </div>
          </div>
        )}
      </motion.div>

      {!expertMode && quiz.instructions && (
        <motion.div
          animate={{ opacity: focusMode ? 0.14 : 1, scale: focusMode ? 0.992 : 1 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          aria-hidden={focusMode}
          style={{ pointerEvents: focusMode ? 'none' : 'auto' }}
          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-4 py-3 text-xs text-slate-700 dark:text-slate-300"
        >
          <strong>Instructions:</strong> {quiz.instructions}
        </motion.div>
      )}

      {/* Adaptive Difficulty Engine Telemetry Strip */}
      {!expertMode && (
      <motion.section
        aria-label="Adaptive difficulty engine"
        aria-hidden={focusMode}
        animate={{ opacity: focusMode ? 0.14 : 1, scale: focusMode ? 0.992 : 1 }}
        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        style={{ pointerEvents: focusMode ? 'none' : 'auto' }}
        className="rounded-xl border border-blue-500/30 bg-blue-500/5 dark:bg-[#0D162B] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-blue-700 dark:text-sky-400">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Adaptive Difficulty Engine
            </span>
            {adaptiveState && (
              <span className="font-mono-tabular text-slate-600 dark:text-slate-300">
                · Target Tier:{' '}
                <strong className="capitalize text-slate-900 dark:text-white">
                  {adaptiveState.targetDifficulty}
                </strong>{' '}
                (θ={adaptiveState.estimatedTheta.toFixed(2)}) · Intelligence Hub:{' '}
                {adaptiveState.completedAttempts > 0
                  ? `${adaptiveState.baselineAccuracy}% prior mastery`
                  : 'Baseline'}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {adaptiveState
              ? adaptiveState.rationale
              : 'Analyzing your Intelligence Hub history to calibrate item complexity...'}
          </p>
        </div>

        <button
          type="button"
          aria-pressed={adaptiveEnabled}
          onClick={() => setAdaptiveEnabled((v) => !v)}
          className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
            adaptiveEnabled
              ? 'border-blue-600 bg-blue-600 text-white'
              : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
          }`}
        >
          {adaptiveEnabled ? 'Adaptive Sequencing: On' : 'Linear Sequencing: On'}
        </button>
      </motion.section>
      )}

      {!expertMode && showResources && quiz.resources.length > 0 && (
        <motion.div
          animate={{ opacity: focusMode ? 0.14 : 1 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          aria-hidden={focusMode}
          style={{ pointerEvents: focusMode ? 'none' : 'auto' }}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-4 space-y-2"
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Attached Study References</h2>
          {quiz.resources.map((res, i) => (
            <div key={i} className="text-xs text-slate-600 dark:text-slate-300 border-t border-slate-200 dark:border-slate-800 pt-2">
              <p className="font-semibold">{res.title} ({res.type.replace('_', ' ')})</p>
              {res.notes && <p className="mt-1">{res.notes}</p>}
            </div>
          ))}
        </motion.div>
      )}

      {errorMsg && (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300 relative z-[46]">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main Question Area (spotlighted above Focus Mode dimmer) */}
        <motion.div
          animate={{
            boxShadow: focusMode ? '0 24px 60px -20px rgba(2, 6, 23, 0.85)' : '0 0 0 0 rgba(0, 0, 0, 0)',
          }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          className={`lg:col-span-9 space-y-5 rounded-xl ${focusMode ? 'relative z-[46]' : ''}`}
        >
          {viewMode === 'single' ? (
            <>
              {questions[currentIndex] && renderQuestionCard(questions[currentIndex], currentIndex)}

              <div className="flex items-center justify-between gap-4">
                <button
                  type="button"
                  disabled={currentIndex === 0}
                  onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium disabled:opacity-40"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Previous
                </button>

                {(adaptiveEnabled ? hasOtherUnansweredQuestion : currentIndex < questions.length - 1) ? (
                  <button
                    type="button"
                    disabled={adaptiveLoading}
                    onClick={() => void handleNextStep()}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 px-4 py-2 text-sm font-semibold text-white"
                  >
                    {adaptiveLoading
                      ? 'Calibrating Next...'
                      : adaptiveEnabled
                        ? 'Next Adaptive Question'
                        : 'Next Question'}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmOpen(true)}
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-5 py-2 text-sm font-semibold text-white"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Review & Submit
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="space-y-5">
              {questions.map((q, idx) => renderQuestionCard(q, idx))}
            </div>
          )}
        </motion.div>

        {/* Question Navigator Sidebar (gradually dims in Focus Mode, brightens on hover/focus) */}
        <motion.aside
          animate={{ opacity: focusMode ? 0.24 : 1 }}
          whileHover={focusMode ? { opacity: 0.96 } : undefined}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          className={`lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4 ${
            focusMode ? 'relative z-[46]' : ''
          }`}
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-900 dark:text-slate-100">Question Navigator</span>
            <span className="font-mono-tabular text-slate-500">{answeredCount}/{questions.length}</span>
          </div>

          <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-blue-600 transition-all"
              style={{ width: `${questions.length ? (answeredCount / questions.length) * 100 : 0}%` }}
            />
          </div>

          <div className="grid grid-cols-5 gap-2">
            {questions.map((q, idx) => {
              const isAnswered = answers[q.id] !== undefined && answers[q.id] !== '' && !(Array.isArray(answers[q.id]) && (answers[q.id] as unknown[]).length === 0);
              const isCurrent = viewMode === 'single' && idx === currentIndex;
              const isFlagged = Boolean(flagged[q.id]);
              return (
                <button
                  key={q.id}
                  type="button"
                  aria-label={`Jump to question ${idx + 1}${isAnswered ? ', answered' : ''}${isFlagged ? ', marked for review' : ''}`}
                  onClick={() => {
                    setViewMode('single');
                    setCurrentIndex(idx);
                  }}
                  className={`h-9 rounded-lg text-xs font-mono-tabular font-semibold border transition-colors ${
                    isCurrent
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : isFlagged
                        ? 'border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                        : isAnswered
                          ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              className="w-full rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white"
            >
              Submit Assessment
            </button>
            <button
              type="button"
              onClick={onExit}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              Save & Exit for Later
            </button>
          </div>
        </motion.aside>
      </div>

      {/* Floating Quick Notes Scratchpad */}
      <div className="fixed bottom-5 right-5 z-30 flex flex-col items-end gap-2">
        {quickNotesOpen && (
          <div className="w-80 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1424] shadow-2xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                <StickyNote className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400" />
                Session Scratchpad (Local)
              </span>
              <button
                type="button"
                aria-label="Close Quick Notes"
                onClick={() => setQuickNotesOpen(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              aria-label="Quick Notes scratchpad"
              rows={5}
              value={quickNotes}
              onChange={(e) => setQuickNotes(e.target.value)}
              placeholder="Jot down formulas, intermediate steps, or questions to double-check..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-2.5 text-xs text-slate-900 dark:text-slate-100"
            />
            <p className="text-[11px] text-slate-500">
              Saved automatically in this browser session.
            </p>
          </div>
        )}
        <button
          type="button"
          onClick={() => setQuickNotesOpen((o) => !o)}
          className="inline-flex items-center gap-2 rounded-lg border border-blue-500/40 bg-blue-600 hover:bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white shadow-lg"
        >
          <StickyNote className="w-4 h-4" />
          Quick Notes
        </button>
      </div>

      {/* Submission Confirmation Modal */}
      {confirmOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1424] p-6 space-y-4">
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Confirm Final Submission
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              You have answered <strong className="font-mono-tabular">{answeredCount}</strong> of{' '}
              <strong className="font-mono-tabular">{questions.length}</strong> questions. Once submitted, answers are scored by the server and locked.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Continue Editing
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleFinalSubmit}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                {submitting ? 'Scoring...' : 'Submit Answers'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Nexus Vision Multimodal Diagram & Schematic Interpreter */}
      <NexusVisionPanel
        isOpen={!expertMode && visionOpen}
        topicHint={questions[currentIndex]?.topic || quiz.category}
        onClose={() => setVisionOpen(false)}
        onInsertToNotes={(snippet) => {
          setQuickNotes((prev) => (prev.trim() ? `${prev.trim()}\n\n${snippet}` : snippet));
          setQuickNotesOpen(true);
        }}
      />
      </div>
    </div>
  );
}
