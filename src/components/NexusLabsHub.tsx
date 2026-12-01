import { ArrowLeft, Code2, FlaskConical, Layers } from 'lucide-react';
import { useState } from 'react';
import type { User } from '../types/quiz';
import { FlashcardSystem } from './FlashcardSystem';
import { NexusProgrammingLab } from './NexusProgrammingLab';
import { NexusScienceLab } from './NexusScienceLab';
import type { AppRoute } from './TopNav';
import { WorkspacePillarBar } from './ui/WorkspacePillarBar';

interface NexusLabsHubProps {
  user?: User | null;
  onRequireAuth?: () => void;
  onStartQuiz: (quizId: string) => void;
  onBackCommand: () => void;
  onNavigateRoute?: (route: AppRoute) => void;
}

export function NexusLabsHub({
  user = null,
  onRequireAuth = () => {},
  onStartQuiz,
  onBackCommand,
  onNavigateRoute,
}: NexusLabsHubProps) {
  const [activeLab, setActiveLab] = useState<'science' | 'programming' | 'flashcards'>('science');

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
      {onNavigateRoute && <WorkspacePillarBar currentRoute="labs" onNavigate={onNavigateRoute} />}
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
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100">
            Nexus Simulation, Flashcards &amp; Code Labs
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Physics kinematics, damped oscillations, calculus integration, chemistry stoichiometry, note-derived flashcards, and isolated code execution.
          </p>
        </div>

        <div className="inline-flex flex-wrap rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 p-1">
          <button
            type="button"
            onClick={() => setActiveLab('science')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              activeLab === 'science'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5" />
            Science, Math &amp; CS Lab
          </button>
          <button
            type="button"
            onClick={() => setActiveLab('programming')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              activeLab === 'programming'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            Programming Sandbox
          </button>
          <button
            type="button"
            onClick={() => setActiveLab('flashcards')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              activeLab === 'flashcards'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Flashcards &amp; Notes
          </button>
        </div>
      </div>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6">
        {activeLab === 'science' ? (
          <NexusScienceLab onStartQuiz={onStartQuiz} />
        ) : activeLab === 'programming' ? (
          <NexusProgrammingLab />
        ) : (
          <FlashcardSystem user={user} onRequireAuth={onRequireAuth} />
        )}
      </section>
    </div>
  );
}
