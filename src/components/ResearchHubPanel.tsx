import { AlertTriangle, ArrowLeft, BarChart3, Microscope, RefreshCw, Terminal } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../utils/api';
import type { IrtQuizSummary, QuizQualityReport } from '../lib/psychometrics';
import type { User } from '../types/quiz';
import { ScientificComputingStudio } from './ScientificComputingStudio';
import type { AppRoute } from './TopNav';
import { WorkspacePillarBar } from './ui/WorkspacePillarBar';

interface ResearchHubPanelProps {
  user: User | null;
  onRequireAuth: () => void;
  onBackCommand: () => void;
  onNavigateRoute?: (route: AppRoute) => void;
}

interface ResearchQuizOption {
  id: string;
  title: string;
  category: string;
  difficulty: string;
  isPublished: boolean;
  submittedAttempts: number;
}

export function ResearchHubPanel({ user, onRequireAuth, onBackCommand, onNavigateRoute }: ResearchHubPanelProps) {
  const [researchTab, setResearchTab] = useState<'psychometrics' | 'pyodide_studio'>('psychometrics');
  const [quizzes, setQuizzes] = useState<ResearchQuizOption[]>([]);
  const [selectedQuizId, setSelectedQuizId] = useState<string>('');
  const [ctt, setCtt] = useState<QuizQualityReport | null>(null);
  const [irt, setIrt] = useState<IrtQuizSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const loadDiagnostics = useCallback(
    async (quizId?: string) => {
      if (!user) return;
      setLoading(true);
      setErrorMsg('');
      try {
        const query = quizId ? `?quizId=${encodeURIComponent(quizId)}` : '';
        const res = await apiFetch<{
          quizzes: ResearchQuizOption[];
          selectedQuizId: string | null;
          ctt: QuizQualityReport | null;
          irt: IrtQuizSummary | null;
        }>(`/api/research/psychometrics${query}`);
        setQuizzes(res.quizzes || []);
        setSelectedQuizId(res.selectedQuizId || '');
        setCtt(res.ctt || null);
        setIrt(res.irt || null);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load psychometric research diagnostics.');
      } finally {
        setLoading(false);
      }
    },
    [user],
  );

  useEffect(() => {
    void loadDiagnostics();
  }, [loadDiagnostics]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
      {onNavigateRoute && <WorkspacePillarBar currentRoute="research" onNavigate={onNavigateRoute} />}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBackCommand}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Command Center
          </button>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2.5">
            <Microscope className="w-6 h-6 text-blue-600 dark:text-sky-400" />
            Research Hub · Psychometrics &amp; Scientific Computing
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Classical Test Theory (N &ge; 10), empirical 2PL IRT calibration (N &ge; 15), and an isolated Pyodide Python JupyterLite-style notebook.
          </p>
        </div>

        <nav aria-label="Research Hub modules" className="flex flex-wrap items-center gap-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-1 max-w-full">
          <button
            type="button"
            onClick={() => setResearchTab('psychometrics')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              researchTab === 'psychometrics'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            Psychometrics (CTT / IRT)
          </button>
          <button
            type="button"
            onClick={() => setResearchTab('pyodide_studio')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              researchTab === 'pyodide_studio'
                ? 'bg-blue-600 text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            Scientific Computing Studio
          </button>
        </nav>
      </div>

      {researchTab === 'pyodide_studio' ? (
        <ScientificComputingStudio />
      ) : !user ? (
        <div className="mx-auto max-w-3xl py-10 text-center space-y-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-8">
          <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
            Psychometric Research Lab
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Sign in to inspect Classical Test Theory reliability (KR-20), item discrimination, and sample-gated 2-Parameter Logistic (2PL) IRT diagnostics — or switch to the Scientific Computing Studio above to run Python notebooks immediately.
          </p>
          <button
            type="button"
            onClick={onRequireAuth}
            className="rounded-lg bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white"
          >
            Sign In to Open Psychometrics
          </button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-end gap-2.5">
          <label htmlFor="research-quiz-select" className="text-xs font-medium text-slate-500">
            Assessment
          </label>
          <select
            id="research-quiz-select"
            value={selectedQuizId}
            onChange={(e) => {
              setSelectedQuizId(e.target.value);
              void loadDiagnostics(e.target.value);
            }}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 max-w-xs"
          >
            {quizzes.map((qz) => (
              <option key={qz.id} value={qz.id}>
                {qz.title} ({qz.submittedAttempts} attempts)
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void loadDiagnostics(selectedQuizId)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Recompute
          </button>
        </div>

      {errorMsg && (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {loading && !ctt && (
        <p className="text-xs text-slate-500 py-8 text-center">Running psychometric computations...</p>
      )}

      {ctt && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-blue-500" />
                Classical Test Theory (CTT) Diagnostics
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{ctt.statisticalNotice}</p>
            </div>
            <span className="text-xs font-mono-tabular text-slate-500">
              Sample N = {ctt.sampleSize} · Min Recommended = {ctt.minimumRecommendedSample}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-y border-slate-200 dark:border-slate-800 py-4">
            <div>
              <p className="text-xs text-slate-500">Completed Attempts</p>
              <p className="font-display text-2xl font-bold font-mono-tabular">{ctt.sampleSize}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Mean Score</p>
              <p className="font-display text-2xl font-bold font-mono-tabular">{ctt.meanScorePct}%</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Std. Deviation</p>
              <p className="font-display text-2xl font-bold font-mono-tabular">{ctt.stdDevPct}%</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">KR-20 Reliability</p>
              <p className="font-display text-2xl font-bold font-mono-tabular">
                {ctt.kr20Reliability !== null ? ctt.kr20Reliability : 'N < 5'}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">Question Stem</th>
                  <th className="py-2 pr-3 font-medium">Topic</th>
                  <th className="py-2 pr-3 font-medium text-right">Facility (p)</th>
                  <th className="py-2 pr-3 font-medium text-right">Discrimination (D)</th>
                  <th className="py-2 font-medium">Diagnostic Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {ctt.items.map((item, idx) => (
                  <tr key={item.questionId}>
                    <td className="py-2.5 pr-3 max-w-md truncate font-medium text-slate-900 dark:text-slate-100">
                      {idx + 1}. {item.title}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400">{item.topic}</td>
                    <td className="py-2.5 pr-3 text-right font-mono-tabular">{item.pValueDifficulty}</td>
                    <td className="py-2.5 pr-3 text-right font-mono-tabular">{item.discriminationIndex}</td>
                    <td className="py-2.5 capitalize text-slate-600 dark:text-slate-300">
                      {item.qualityFlag.replace(/_/g, ' ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {irt && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                2-Parameter Logistic (2PL) Item Response Theory
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{irt.statisticalNotice}</p>
            </div>
            <span className="text-xs font-mono-tabular text-slate-500">
              Gate: N &ge; {irt.minimumRecommendedSample}
            </span>
          </div>

          {!irt.sufficientForIrt ? (
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                2PL IRT item slopes and difficulty logits are withheld below{' '}
                <span className="font-mono-tabular">N = {irt.minimumRecommendedSample}</span> (current:{' '}
                <span className="font-mono-tabular">N = {irt.sampleSize}</span>) to prevent statistically misleading calibration estimates.
              </span>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 border-y border-slate-200 dark:border-slate-800 py-4">
                <div>
                  <p className="text-xs text-slate-500">Calibrated Sample</p>
                  <p className="font-display text-xl font-bold font-mono-tabular">{irt.sampleSize}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Mean Slope (a)</p>
                  <p className="font-display text-xl font-bold font-mono-tabular">{irt.meanDiscriminationA}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Mean Difficulty (b)</p>
                  <p className="font-display text-xl font-bold font-mono-tabular">{irt.meanDifficultyB}</p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Item</th>
                      <th className="py-2 pr-3 font-medium text-right">r_pb</th>
                      <th className="py-2 pr-3 font-medium text-right">Slope (a)</th>
                      <th className="py-2 pr-3 font-medium text-right">Difficulty (b &plusmn; SE)</th>
                      <th className="py-2 font-medium">Calibration Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {irt.items.map((item, idx) => (
                      <tr key={item.questionId}>
                        <td className="py-2.5 pr-3 max-w-sm truncate font-medium text-slate-900 dark:text-slate-100">
                          {idx + 1}. {item.title}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono-tabular">{item.pointBiserial}</td>
                        <td className="py-2.5 pr-3 text-right font-mono-tabular">{item.discriminationA}</td>
                        <td className="py-2.5 pr-3 text-right font-mono-tabular">
                          {item.difficultyB} &plusmn; {item.standardErrorB}
                        </td>
                        <td className="py-2.5 text-slate-600 dark:text-slate-400">{item.calibrationNote}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}
        </>
      )}
    </div>
  );
}
