import { Award, CheckCircle2, Clock, Compass, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiFetch } from '../utils/api';
import type { TopicBreakdown } from '../types/quiz';

interface SharedResultData {
  shareToken: string;
  recipientName: string;
  quizId: string;
  quizTitle: string;
  category: string;
  percentage: number;
  earnedMarks: number;
  totalMarks: number;
  gradeLabel: string;
  passed: boolean;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  timeTakenSec: number;
  topicBreakdown: TopicBreakdown[];
  certificateCode: string | null;
  submittedAt: string | null;
}

interface SharedResultViewProps {
  shareToken: string;
  onStartQuiz: (quizId: string) => void;
  onExplore: () => void;
}

export function SharedResultView({ shareToken, onStartQuiz, onExplore }: SharedResultViewProps) {
  const [result, setResult] = useState<SharedResultData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    apiFetch<{ sharedResult: SharedResultData }>(`/api/shared/${encodeURIComponent(shareToken)}`)
      .then((res) => {
        if (!active) return;
        setResult(res.sharedResult);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Shared mastery card could not be loaded.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [shareToken]);

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center space-y-3">
        <p className="text-sm text-slate-600 dark:text-slate-400">Loading verified mastery scorecard...</p>
      </div>
    );
  }

  if (error || !result) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
          Shared Result Unavailable
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          {error || 'This mastery share link may be invalid or no longer active.'}
        </p>
        <button
          type="button"
          onClick={onExplore}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-xs font-semibold text-white"
        >
          <Compass className="w-4 h-4" />
          Explore Assessments
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 space-y-6">
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 sm:p-8 space-y-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold tracking-wide uppercase text-blue-600 dark:text-sky-400">
              Verified Shared Mastery Card · {result.category}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100">
              {result.quizTitle}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Achieved by <strong className="text-slate-900 dark:text-slate-100">{result.recipientName}</strong>
              {result.submittedAt && ` · ${new Date(result.submittedAt).toLocaleDateString()}`}
            </p>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-semibold ${
              result.passed
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
            }`}
          >
            {result.passed ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
            {result.passed ? `Passed · ${result.gradeLabel}` : `Completed · ${result.gradeLabel}`}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-slate-200 dark:border-slate-800">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Mastery Score</p>
            <p className="mt-1 font-display text-2xl font-bold font-mono-tabular text-slate-900 dark:text-slate-100">
              {result.percentage}%
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Marks Earned</p>
            <p className="mt-1 font-display text-2xl font-bold font-mono-tabular text-slate-900 dark:text-slate-100">
              {result.earnedMarks} / {result.totalMarks}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Correct Answers</p>
            <p className="mt-1 font-display text-2xl font-bold font-mono-tabular text-slate-900 dark:text-slate-100">
              {result.correctCount}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Completion Time</p>
            <p className="mt-1 inline-flex items-center gap-1 font-display text-2xl font-bold font-mono-tabular text-slate-900 dark:text-slate-100">
              <Clock className="w-4 h-4 text-slate-400" />
              {result.timeTakenSec}s
            </p>
          </div>
        </div>

        {result.certificateCode && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-500/30 bg-blue-500/5 px-4 py-3 text-xs">
            <span className="inline-flex items-center gap-2 font-semibold text-blue-700 dark:text-sky-300">
              <Award className="w-4 h-4" />
              Verified Credential Code: <span className="font-mono-tabular">{result.certificateCode}</span>
            </span>
            <span className="text-slate-500 dark:text-slate-400">Issued by QuizVerse Nexus</span>
          </div>
        )}

        {result.topicBreakdown.length > 0 && (
          <div className="space-y-3 pt-2">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Topic Performance Breakdown
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {result.topicBreakdown.map((tb) => (
                <div key={tb.topic} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-300">{tb.topic}</span>
                    <span className="font-mono-tabular text-slate-500">
                      {tb.accuracyPct}% ({tb.correctCount}/{tb.questionCount})
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div className="h-full bg-blue-600" style={{ width: `${tb.accuracyPct}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => onStartQuiz(result.quizId)}
            className="rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
          >
            Take This Assessment
          </button>
          <button
            type="button"
            onClick={onExplore}
            className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Explore All Assessments
          </button>
        </div>
      </section>
    </div>
  );
}
