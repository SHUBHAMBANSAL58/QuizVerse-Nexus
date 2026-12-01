import { AlertTriangle, BarChart3, Dna, Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiFetch, getAuthToken } from '../utils/api';
import type { QuizQualityReport } from '../lib/psychometrics';
import type { AssessmentGenomeReport } from '../lib/questionGenome';

interface PsychometricQualityPanelProps {
  quizId: string;
}

export function PsychometricQualityPanel({ quizId }: PsychometricQualityPanelProps) {
  const [report, setReport] = useState<QuizQualityReport | null>(null);
  const [genomeReport, setGenomeReport] = useState<AssessmentGenomeReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!quizId) return;
    setLoading(true);
    setError('');
    apiFetch<{ report: QuizQualityReport; genomeReport?: AssessmentGenomeReport }>(
      `/api/quizzes/${quizId}/quality`,
    )
      .then((res) => {
        setReport(res.report);
        setGenomeReport(res.genomeReport ?? null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load psychometric report.'))
      .finally(() => setLoading(false));
  }, [quizId]);

  const handleExportQti = async () => {
    try {
      const token = getAuthToken();
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`/api/quizzes/${quizId}/export-qti`, {
        headers,
        credentials: 'include',
      });
      if (!res.ok) {
        throw new Error(`Export failed (${res.status})`);
      }
      const xmlText = await res.text();
      const blob = new Blob([xmlText], { type: 'application/xml' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `quiz-${quizId}-qti.xml`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export QTI XML.');
    }
  };

  if (loading) {
    return <p className="text-xs text-slate-500 py-4">Computing Classical Test Theory diagnostics...</p>;
  }
  if (error) {
    return <p className="text-xs text-red-600 dark:text-red-400 py-4">{error}</p>;
  }
  if (!report) return null;

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-blue-500" />
            Examination Quality &amp; Classical Test Theory
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            {report.statisticalNotice}
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportQti}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <Download className="w-3.5 h-3.5" />
          Export QTI XML
        </button>
      </div>

      {!report.sufficientForCalibration && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Exploratory sample (<span className="font-mono-tabular">N = {report.sampleSize}</span>). At least{' '}
            <span className="font-mono-tabular">{report.minimumRecommendedSample}</span> submissions are needed before treating item calibration as statistically stable.
          </span>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-y border-slate-200 dark:border-slate-800 py-4">
        <div>
          <p className="text-xs text-slate-500">Submissions (N)</p>
          <p className="font-display text-xl font-bold font-mono-tabular">{report.sampleSize}</p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Mean Score</p>
          <p className="font-display text-xl font-bold font-mono-tabular">{report.meanScorePct}%</p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Std. Deviation</p>
          <p className="font-display text-xl font-bold font-mono-tabular">{report.stdDevPct}%</p>
        </div>
        <div>
          <p className="text-xs text-slate-500">KR-20 Reliability</p>
          <p className="font-display text-xl font-bold font-mono-tabular">
            {report.kr20Reliability !== null ? report.kr20Reliability : 'N < 5'}
          </p>
        </div>
      </div>

      {genomeReport && genomeReport.totalQuestions > 0 && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <Dna className="w-4 h-4 text-blue-500" />
              Question Genome Coverage Report
            </span>
            <span className="font-mono-tabular text-[11px] text-slate-500">
              Objective alignment: {genomeReport.objectiveAlignedCount}/{genomeReport.totalQuestions} (
              {genomeReport.objectiveAlignmentPct}%)
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {Object.entries(genomeReport.bloomDistribution)
              .filter(([, count]) => count > 0)
              .map(([level, count]) => (
                <span
                  key={level}
                  className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1 text-[11px] font-mono-tabular capitalize"
                >
                  {level}: {count}
                </span>
              ))}
            {Object.entries(genomeReport.sourceOrigins).map(([origin, count]) => (
              <span
                key={origin}
                className="rounded border border-blue-500/30 bg-blue-500/10 px-2.5 py-1 text-[11px] font-mono-tabular text-blue-700 dark:text-sky-300"
              >
                {origin.replace(/_/g, ' ')}: {count}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
            <tr>
              <th className="py-2 pr-3 font-medium">Item</th>
              <th className="py-2 pr-3 font-medium">Difficulty (p)</th>
              <th className="py-2 pr-3 font-medium">Discrimination (D)</th>
              <th className="py-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {report.items.map((item, idx) => (
              <tr key={item.questionId}>
                <td className="py-2 pr-3 max-w-md truncate font-medium text-slate-900 dark:text-slate-100">
                  {idx + 1}. {item.title}
                </td>
                <td className="py-2 pr-3 font-mono-tabular">{item.pValueDifficulty}</td>
                <td className="py-2 pr-3 font-mono-tabular">{item.discriminationIndex}</td>
                <td className="py-2 capitalize text-slate-600 dark:text-slate-300">
                  {item.qualityFlag.replace(/_/g, ' ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

