import { ArrowLeftRight, CheckCircle2, Clock, Gauge, HelpCircle, Target, X } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { buildQuizComparison } from '../lib/quizCompare';
import type { QuizRecord } from '../types/quiz';

interface QuizCompareModalProps {
  quizzes: [QuizRecord, QuizRecord] | null;
  onClose: () => void;
  onStartQuiz: (quizId: string) => void;
  onSwapOrder?: () => void;
}

export function QuizCompareModal({
  quizzes,
  onClose,
  onStartQuiz,
  onSwapOrder,
}: QuizCompareModalProps) {
  useEffect(() => {
    if (!quizzes) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [quizzes, onClose]);

  const comparison = useMemo(() => {
    if (!quizzes) return null;
    return buildQuizComparison(quizzes[0], quizzes[1]);
  }, [quizzes]);

  if (!quizzes || !comparison) return null;

  const { left, right } = comparison;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="compare-quizzes-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1424] p-5 shadow-2xl space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div className="space-y-1">
            <h2
              id="compare-quizzes-title"
              className="font-display text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2"
            >
              <ArrowLeftRight className="w-5 h-5 text-blue-500" />
              Compare Assessments Side-by-Side
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Evaluate difficulty, question count, and average mastery requirements before launching an attempt.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {onSwapOrder && (
              <button
                type="button"
                onClick={onSwapOrder}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                Swap
              </button>
            )}
            <button
              type="button"
              aria-label="Close Compare Quizzes Modal"
              onClick={onClose}
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Quiz Identity Headers */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[left, right].map((col, idx) => (
            <div
              key={col.quiz.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-1.5">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Selection {idx + 1} · {col.quiz.category}
                  {col.quiz.creatorName ? ` · By ${col.quiz.creatorName}` : ''}
                </p>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  {col.quiz.title}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                  {col.quiz.description || 'Structured verified assessment.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onStartQuiz(col.quiz.id);
                }}
                className="w-full rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-2 text-xs font-semibold text-white transition-colors"
              >
                Start {col.quiz.title}
              </button>
            </div>
          ))}
        </div>

        {/* Comparison Metrics Rows */}
        <div className="space-y-2.5">
          {/* 1. Difficulty */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <Gauge className="w-4 h-4 text-amber-500" />
                Difficulty &amp; Perceived Challenge
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {comparison.difficultyVerdict}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {[left, right].map((col) => (
                <div
                  key={col.quiz.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 p-3 flex items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      Official: {col.difficultyLabel}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Community Rating: {col.perceivedDifficultyLabel}
                    </p>
                  </div>
                  <span className="font-mono-tabular text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Tier {col.difficultyRank}/3
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* 2. Question Count */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <HelpCircle className="w-4 h-4 text-blue-500" />
                Question Count &amp; Pacing
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {comparison.questionCountVerdict}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {[left, right].map((col) => (
                <div
                  key={col.quiz.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 p-3 flex items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
                      {col.questionCount} questions
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-tabular">
                      {col.minutesPerQuestion !== null
                        ? `~${col.minutesPerQuestion} min / question`
                        : 'No questions listed'}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 font-mono-tabular text-xs text-slate-600 dark:text-slate-300">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    {col.effectiveMinutes} min{col.quiz.extendedTime ? ' (1.5x)' : ''}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* 3. Average Mastery Requirements */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <Target className="w-4 h-4 text-emerald-500" />
                Average Mastery Requirements
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {comparison.masteryVerdict}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {[left, right].map((col) => (
                <div
                  key={col.quiz.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600 dark:text-slate-400">Required Passing Mastery</span>
                    <span className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">
                      {col.passingScorePct}%
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600 dark:text-slate-400">Historical Average Mastery</span>
                    <span className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">
                      {col.avgMasteryScorePct !== null
                        ? `${col.avgMasteryScorePct}% (${col.attemptCount} ${col.attemptCount === 1 ? 'attempt' : 'attempts'})`
                        : 'No attempts yet'}
                    </span>
                  </div>
                  {col.masteryDeltaFromPass !== null && (
                    <p
                      className={`text-[11px] font-mono-tabular ${
                        col.masteryDeltaFromPass >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {col.masteryDeltaFromPass >= 0
                        ? `Learners average +${col.masteryDeltaFromPass}% above passing bar`
                        : `Learners average ${col.masteryDeltaFromPass}% below passing bar`}
                    </p>
                  )}
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Review Rating: {col.ratingLabel}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Decision Recommendation Summary */}
        <div className="rounded-xl border border-blue-500/30 bg-blue-50/60 dark:bg-blue-950/25 p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 flex-1 min-w-[240px]">
            <p className="text-xs font-semibold text-blue-700 dark:text-sky-300 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              Decision Guide
            </p>
            <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
              {comparison.recommendationSummary}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            Close Comparison
          </button>
        </div>
      </div>
    </div>
  );
}
