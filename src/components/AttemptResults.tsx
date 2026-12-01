import { Award, CheckCircle2, Download, FileSpreadsheet, FileText, Gauge, Printer, Share2, Sparkles, XCircle } from 'lucide-react';
import { useState } from 'react';
import { buildVerificationMatrix } from '../lib/qrMatrix';
import { apiFetch } from '../utils/api';
import { downloadCertificatePdf } from '../utils/certificatePdf';
import { buildResultsCsv, buildStudyNotesMarkdown } from '../utils/resultExports';
import { ShareMasteryModal } from './ShareMasteryModal';
import type { AttemptAnalysis, QuestionRecord, QuizRecord, SubmittedResponseMap } from '../types/quiz';

interface AttemptResultsProps {
  attempt: {
    id: string;
    quizTitle: string;
    category: string;
    timeTakenSec: number;
    totalMarks: number;
    earnedMarks: number;
    percentage: number;
    passed: boolean;
    correctCount: number;
    incorrectCount: number;
    unansweredCount: number;
    expertMode?: boolean;
    answers: SubmittedResponseMap;
    analysis: AttemptAnalysis;
    certificateCode: string | null;
    submittedAt: string | null;
  };
  quiz: QuizRecord;
  questions: QuestionRecord[];
  showAnswers: boolean;
  recipientName: string;
  onRetake: (quizId: string) => void;
  onBackExplore: () => void;
  onPreviewSharedPage?: (shareToken: string) => void;
  preferredExplanationStyle?: 'beginner' | 'simple' | 'detailed' | 'exam_prep' | 'technical' | 'example_based';
}

function formatAnswerDisplay(q: QuestionRecord, val: unknown, isOfficialKey: boolean): string {
  if (val === undefined || val === null || val === '') {
    return isOfficialKey ? '—' : 'No response';
  }
  if (q.type === 'numeric') {
    if (typeof val === 'object' && val !== null && 'value' in val) {
      const obj = val as { value: unknown; tolerance?: unknown };
      const tol = Number(obj.tolerance ?? 0);
      return tol > 0 ? `${obj.value} (±${tol})` : String(obj.value);
    }
    return String(val);
  }
  if (q.type === 'true_false') {
    const s = String(val).toLowerCase();
    return s === 'true' ? 'True' : s === 'false' ? 'False' : String(val);
  }
  if (Array.isArray(val)) {
    return val
      .map((item) => {
        const opt = q.options.find((o) => o.id === String(item));
        return opt ? `${opt.id.toUpperCase()}. ${opt.text}` : String(item);
      })
      .join(', ');
  }
  if (typeof val === 'object') {
    return Object.entries(val as Record<string, unknown>)
      .map(([k, v]) => `${k} → ${v}`)
      .join('; ');
  }
  const opt = q.options.find((o) => o.id === String(val));
  if (opt) {
    return `${opt.id.toUpperCase()}. ${opt.text}`;
  }
  return String(val);
}

export function AttemptResults({
  attempt,
  quiz,
  questions,
  showAnswers,
  recipientName,
  onRetake,
  onBackExplore,
  onPreviewSharedPage,
  preferredExplanationStyle,
}: AttemptResultsProps) {
  const [aiQuestionId, setAiQuestionId] = useState<string | null>(null);
  const [aiStyle, setAiStyle] = useState<'beginner' | 'simple' | 'detailed' | 'exam_prep' | 'technical' | 'example_based'>(
    preferredExplanationStyle || 'detailed',
  );
  const [aiPrompt, setAiPrompt] = useState('Explain why the official answer is correct and what misconception to avoid.');
  const [aiReply, setAiReply] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [showCertificate, setShowCertificate] = useState(false);
  const [emblemFailed, setEmblemFailed] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [pdfDownloading, setPdfDownloading] = useState(false);
  const [pdfStatus, setPdfStatus] = useState('');

  const triggerTextDownload = (content: string, filename: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setPdfStatus(`Downloaded ${filename}`);
  };

  const handleExportStudyNotes = () => {
    const md = buildStudyNotesMarkdown({
      quizTitle: attempt.quizTitle,
      category: attempt.category,
      recipientName,
      percentage: attempt.percentage,
      questions,
      answers: attempt.answers,
      analysis: attempt.analysis,
      showAnswers,
      submittedAt: attempt.submittedAt,
    });
    const safeSlug = attempt.quizTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'study-notes';
    triggerTextDownload(md, `${safeSlug}-study-notes.md`, 'text/markdown; charset=utf-8');
  };

  const handleDownloadCsv = () => {
    const csv = buildResultsCsv({
      attemptId: attempt.id,
      quizTitle: attempt.quizTitle,
      category: attempt.category,
      recipientName,
      percentage: attempt.percentage,
      earnedMarks: attempt.earnedMarks,
      totalMarks: attempt.totalMarks,
      passed: attempt.passed,
      timeTakenSec: attempt.timeTakenSec,
      submittedAt: attempt.submittedAt,
      questions,
      answers: attempt.answers,
      analysis: attempt.analysis,
      showAnswers,
    });
    const safeSlug = attempt.quizTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'quiz-results';
    triggerTextDownload(csv, `${safeSlug}-results.csv`, 'text/csv; charset=utf-8');
  };

  const handleDownloadCertificate = async () => {
    setPdfDownloading(true);
    setPdfStatus('');
    try {
      const filename = await downloadCertificatePdf({
        attemptId: attempt.id,
        recipientName,
        quizTitle: attempt.quizTitle,
        category: attempt.category,
        percentage: attempt.percentage,
        earnedMarks: attempt.earnedMarks,
        totalMarks: attempt.totalMarks,
        correctCount: attempt.correctCount,
        incorrectCount: attempt.incorrectCount,
        unansweredCount: attempt.unansweredCount,
        timeTakenSec: attempt.timeTakenSec,
        gradeLabel: attempt.analysis.gradeLabel,
        passed: attempt.passed,
        certificateCode: attempt.certificateCode,
        submittedAt: attempt.submittedAt,
        topicBreakdown: attempt.analysis.topicBreakdown,
      });
      setPdfStatus(`Saved ${filename}`);
    } catch (err) {
      setPdfStatus(err instanceof Error ? err.message : 'Unable to generate certificate PDF.');
    } finally {
      setPdfDownloading(false);
    }
  };

  const askNexusMind = async (q: QuestionRecord) => {
    setAiQuestionId(q.id);
    setAiLoading(true);
    setAiError('');
    setAiReply('');
    try {
      const res = await apiFetch<{ reply: string; model: string; style?: string }>('/api/ai/explain', {
        method: 'POST',
        body: JSON.stringify({
          questionId: q.id,
          prompt: aiPrompt,
          style: aiStyle,
          studentAnswer: JSON.stringify(attempt.answers[q.id] ?? ''),
        }),
      });
      setAiReply(res.reply);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to reach Nexus Mind.');
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-8">
      {/* Result Summary Header */}
      <section className="no-print rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {attempt.category} · Completed in <span className="font-mono-tabular">{attempt.timeTakenSec}s</span>
            </p>
            <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100">
              {attempt.quizTitle}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-semibold ${
                attempt.passed
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
              }`}
            >
              {attempt.passed ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
              {attempt.passed ? `Passed · ${attempt.analysis.gradeLabel}` : `Needs Review (Pass ${quiz.passingScore}%)`}
            </span>

            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200"
            >
              <Share2 className="w-4 h-4 text-blue-600 dark:text-sky-400" />
              Share Mastery
            </button>

            <button
              type="button"
              disabled={pdfDownloading}
              onClick={handleDownloadCertificate}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white"
            >
              <Download className="w-4 h-4" />
              {pdfDownloading ? 'Preparing PDF...' : 'Download Certificate'}
            </button>

            {attempt.certificateCode && (
              <button
                type="button"
                onClick={() => setShowCertificate((v) => !v)}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
              >
                <Award className="w-4 h-4" />
                {showCertificate ? 'Hide Certificate' : 'View Certificate'}
              </button>
            )}
          </div>
        </div>

        {pdfStatus && (
          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
            {pdfStatus}
          </p>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-slate-200 dark:border-slate-800">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Final Score</p>
            <p className="mt-1 font-display text-2xl font-bold font-mono-tabular text-slate-900 dark:text-slate-100">
              {attempt.percentage}%
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Marks Earned</p>
            <p className="mt-1 font-display text-2xl font-bold font-mono-tabular text-slate-900 dark:text-slate-100">
              {attempt.earnedMarks} / {attempt.totalMarks}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Correct / Incorrect</p>
            <p className="mt-1 font-display text-2xl font-bold font-mono-tabular text-slate-900 dark:text-slate-100">
              {attempt.correctCount} / {attempt.incorrectCount}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Unanswered</p>
            <p className="mt-1 font-display text-2xl font-bold font-mono-tabular text-slate-900 dark:text-slate-100">
              {attempt.unansweredCount}
            </p>
          </div>
        </div>

        {/* Recommendations */}
        {attempt.analysis.recommendations?.length > 0 && (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4 space-y-1.5">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">Diagnostic Guidance</p>
            {attempt.analysis.recommendations.map((rec, i) => (
              <p key={i} className="text-xs text-slate-600 dark:text-slate-300">
                • {rec}
              </p>
            ))}
          </div>
        )}

          <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={handleExportStudyNotes}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200"
          >
            <FileText className="w-4 h-4 text-blue-600 dark:text-sky-400" />
            Export Study Notes
          </button>
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            Download Results as CSV
          </button>
          <button
            type="button"
            onClick={() => onRetake(quiz.id)}
            className="rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
          >
            Retake Assessment
          </button>
          <button
            type="button"
            onClick={onBackExplore}
            className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Back to Explore
          </button>
        </div>
      </section>

      <ShareMasteryModal
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
        attemptId={attempt.id}
        onPreviewSharedPage={onPreviewSharedPage}
        cardData={{
          recipientName,
          quizTitle: attempt.quizTitle,
          category: attempt.category,
          percentage: attempt.percentage,
          earnedMarks: attempt.earnedMarks,
          totalMarks: attempt.totalMarks,
          gradeLabel: attempt.analysis.gradeLabel,
          passed: attempt.passed,
          correctCount: attempt.correctCount,
          incorrectCount: attempt.incorrectCount,
          timeTakenSec: attempt.timeTakenSec,
          certificateCode: attempt.certificateCode,
          topicBreakdown: attempt.analysis.topicBreakdown,
          submittedAt: attempt.submittedAt,
        }}
      />

      {/* Verifiable Certificate Panel (Printable + PDF Download) */}
      {showCertificate && attempt.certificateCode && (
        <section className="rounded-xl border-2 border-blue-500/40 bg-white dark:bg-[#090F1D] p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 no-print">
            <p className="text-xs font-mono-tabular text-slate-500">
              Verification ID: <strong className="text-slate-900 dark:text-slate-100">{attempt.certificateCode}</strong>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={pdfDownloading}
                onClick={handleDownloadCertificate}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 px-3 py-1.5 text-xs font-semibold text-white"
              >
                <Download className="w-4 h-4" />
                {pdfDownloading ? 'Preparing PDF...' : 'Download PDF'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold"
              >
                <Printer className="w-4 h-4" />
                Print
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-6 py-4 border-y border-slate-200 dark:border-slate-800">
            <div className="w-24 h-24 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 shrink-0 bg-slate-900">
              {!emblemFailed ? (
                <img
                  src="/src/assets/images/certificate_emblem_1795526152626.jpg"
                  alt="QuizVerse Nexus Official Verification Crest"
                  referrerPolicy="no-referrer"
                  onError={() => setEmblemFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="h-full w-full flex items-center justify-center text-blue-400">
                  <Award className="w-10 h-10" />
                </div>
              )}
            </div>
            <div className="space-y-1 text-center sm:text-left flex-1">
              <p className="text-xs font-semibold tracking-wide text-blue-600 dark:text-sky-400">
                QuizVerse Nexus Verified Credential
              </p>
              <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
                Certificate of Mastery — {recipientName}
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Successfully passed <strong>{attempt.quizTitle}</strong> with a verified server score of{' '}
                <strong className="font-mono-tabular">{attempt.percentage}%</strong> ({attempt.analysis.gradeLabel}).
              </p>
              <p className="text-xs font-mono-tabular text-slate-500">
                Certificate Code: {attempt.certificateCode} · Issued {new Date(attempt.submittedAt || Date.now()).toLocaleDateString()}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Internal QuizVerse Nexus completion credential — verifies completion on this platform and does not represent external academic or professional accreditation.
              </p>
            </div>

            {(() => {
              const matrix = buildVerificationMatrix(
                `${attempt.certificateCode}|${recipientName}|${attempt.percentage}%`,
              );
              return (
                <div className="shrink-0 flex flex-col items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white p-2.5">
                  <svg
                    role="img"
                    aria-label={`Verification matrix for ${attempt.certificateCode}`}
                    viewBox={`0 0 ${matrix.size} ${matrix.size}`}
                    className="w-20 h-20 text-slate-950"
                  >
                    {matrix.cells.map((row, rIdx) =>
                      row.map((cell, cIdx) =>
                        cell ? (
                          <rect
                            key={`${rIdx}-${cIdx}`}
                            x={cIdx}
                            y={rIdx}
                            width={1}
                            height={1}
                            fill="currentColor"
                          />
                        ) : null,
                      ),
                    )}
                  </svg>
                  <span className="text-[10px] font-mono-tabular font-semibold text-slate-600">
                    {attempt.certificateCode}
                  </span>
                </div>
              );
            })()}
          </div>
        </section>
      )}

      {/* Confidence Calibration Analytics */}
      {attempt.analysis.confidenceCalibration && attempt.analysis.confidenceCalibration.answeredWithConfidenceCount > 0 && (
        <section className="no-print rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Gauge className="w-4 h-4 text-blue-600 dark:text-sky-400" />
                Confidence Calibration Insight
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Compares your self-assessed confidence against verified accuracy across {attempt.analysis.confidenceCalibration.answeredWithConfidenceCount} rated questions.
              </p>
            </div>
            <div className="rounded-lg border border-blue-500/30 bg-blue-500/10 px-3.5 py-2 text-right">
              <p className="text-[11px] font-medium text-blue-700 dark:text-sky-300">Calibration Index</p>
              <p className="font-display text-xl font-bold font-mono-tabular text-slate-900 dark:text-slate-100">
                {attempt.analysis.confidenceCalibration.calibrationScore} / 100
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {(
              [
                {
                  label: 'High Confidence',
                  accuracy: attempt.analysis.confidenceCalibration.highConfidenceAccuracyPct,
                  count: attempt.analysis.confidenceCalibration.highConfidenceCount,
                },
                {
                  label: 'Moderate Confidence',
                  accuracy: attempt.analysis.confidenceCalibration.mediumConfidenceAccuracyPct,
                  count: attempt.analysis.confidenceCalibration.mediumConfidenceCount,
                },
                {
                  label: 'Low Confidence',
                  accuracy: attempt.analysis.confidenceCalibration.lowConfidenceAccuracyPct,
                  count: attempt.analysis.confidenceCalibration.lowConfidenceCount,
                },
              ] as const
            ).map((tier) => (
              <div
                key={tier.label}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3.5 space-y-1"
              >
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{tier.label}</p>
                <p className="font-display text-lg font-bold font-mono-tabular text-slate-900 dark:text-slate-100">
                  {tier.accuracy === null ? '—' : `${tier.accuracy}%`}
                </p>
                <p className="text-[11px] font-mono-tabular text-slate-500">
                  {tier.count} {tier.count === 1 ? 'item' : 'items'}
                </p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-300 pt-1">
            <span className="font-mono-tabular">
              Overconfident Misses: <strong className="text-amber-600 dark:text-amber-400">{attempt.analysis.confidenceCalibration.overconfidentMissCount}</strong>
              {' · '}
              Underconfident Hits: <strong className="text-emerald-600 dark:text-emerald-400">{attempt.analysis.confidenceCalibration.underconfidentHitCount}</strong>
            </span>
            <span>{attempt.analysis.confidenceCalibration.summary}</span>
          </div>
        </section>
      )}

      {/* Topic Performance Breakdown */}
      <section className="no-print rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4">
        <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
          Topic & Difficulty Breakdown
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {attempt.analysis.topicBreakdown.map((tb) => (
            <div key={tb.topic} className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">{tb.topic}</span>
                <span className="font-mono-tabular text-slate-500">
                  {tb.accuracyPct}% ({tb.correctCount}/{tb.questionCount})
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-blue-600"
                  style={{ width: `${tb.accuracyPct}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Question-by-Question Review & Nexus Mind Tutor */}
      <section className="no-print space-y-4">
        <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
          Response Review
        </h2>
        {!showAnswers ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 text-sm text-slate-600 dark:text-slate-400">
            Answer keys and explanations are hidden according to this assessment’s release policy ({quiz.resultVisibility.replace(/_/g, ' ')}).
          </div>
        ) : (
          questions.map((q, idx) => {
            const ev = attempt.analysis.evaluations.find((e) => e.questionId === q.id);
            const submittedVal = attempt.answers[q.id];
            return (
              <div
                key={q.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-mono-tabular text-slate-500">
                      Question {idx + 1} · {q.topic} · {ev?.earnedMarks ?? 0} / {ev?.maxMarks ?? q.marks} pts · Bloom: {(q.questionGenome?.cognitiveLevel || q.cognitiveLevel || 'apply').toUpperCase()} · Source: {(q.sourceOrigin || q.questionGenome?.sourceOrigin || 'manual').replace(/_/g, ' ')}
                    </p>
                    <h3 className="mt-1 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      {q.title}
                    </h3>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-semibold ${
                      ev?.isCorrect
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : ev?.isPartial
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {ev?.isCorrect ? 'Correct' : ev?.isPartial ? 'Partial Credit' : 'Incorrect / Unanswered'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-900 p-3 border border-slate-200 dark:border-slate-800">
                    <span className="text-slate-500">Your Response: </span>
                    <span className="font-mono text-slate-900 dark:text-slate-100">
                      {formatAnswerDisplay(q, submittedVal, false)}
                    </span>
                  </div>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-900 p-3 border border-slate-200 dark:border-slate-800">
                    <span className="text-slate-500">Official Answer: </span>
                    <span className="font-mono text-emerald-700 dark:text-emerald-300">
                      {formatAnswerDisplay(q, q.correctAnswer, true)}
                    </span>
                  </div>
                </div>

                {q.explanation && (
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    <strong>Explanation:</strong> {q.explanation}
                  </p>
                )}

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => askNexusMind(q)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-500/10 hover:bg-blue-500/20 px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-sky-300"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Ask Nexus Mind to Explain
                  </button>

                  {aiQuestionId === q.id && (
                    <div className="mt-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-4 space-y-3">
                      <div className="flex flex-wrap gap-2">
                        <select
                          aria-label="Explanation style"
                          value={aiStyle}
                          onChange={(e) => setAiStyle(e.target.value as typeof aiStyle)}
                          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                        >
                          <option value="beginner">Beginner</option>
                          <option value="simple">Simple</option>
                          <option value="detailed">Detailed</option>
                          <option value="exam_prep">Exam Prep</option>
                          <option value="technical">Technical</option>
                          <option value="example_based">Example-based</option>
                        </select>
                        <input
                          type="text"
                          aria-label="Follow-up question for Nexus Mind"
                          value={aiPrompt}
                          onChange={(e) => setAiPrompt(e.target.value)}
                          className="flex-1 min-w-[220px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          disabled={aiLoading}
                          onClick={() => askNexusMind(q)}
                          className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          {aiLoading ? 'Thinking...' : 'Ask'}
                        </button>
                      </div>
                      {aiError && <p className="text-xs text-red-600 dark:text-red-400">{aiError}</p>}
                      {aiReply && (
                        <div className="space-y-1">
                          <p className="text-[11px] font-semibold text-blue-600 dark:text-sky-400">
                            AI-Generated Study Aid ({aiStyle.replace('_', ' ')}) · Verify against official answer key
                          </p>
                          <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-line">{aiReply}</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
