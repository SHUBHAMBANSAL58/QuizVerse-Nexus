import { ArrowRight, Compass, Play, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { QuizRecord } from '../types/quiz';
import type { AppRoute } from './TopNav';

interface GlobalSearchModalProps {
  isOpen: boolean;
  quizzes: QuizRecord[];
  density?: 'comfortable' | 'compact';
  onToggleDensity?: () => void;
  highContrast?: boolean;
  onToggleHighContrast?: () => void;
  onClose: () => void;
  onStartQuiz: (quizId: string) => void;
  onNavigate: (route: AppRoute) => void;
}

const ROUTE_SHORTCUTS: Array<{ route: AppRoute; label: string; description: string }> = [
  { route: 'prime', label: 'NEXUS PRIME ∞', description: 'Multimodal AI Operating Layer, Voice, Vision, Task Planner & Council' },
  { route: 'omniverse', label: 'OMNIVERSE ASCENSION ∞', description: '3D Worlds, Physics Multiverse, Characters, Robotics, Formal Proofs & Spatial Rooms' },
  { route: 'command', label: 'Command Center', description: 'Overview, Daily Check-in, Challenges & Community Pulse' },
  { route: 'explore', label: 'Explore Marketplace', description: 'Filter quizzes by topic, difficulty & peer ratings' },
  { route: 'studio', label: 'Quiz Creation Studio', description: 'Author questions, Blueprint Composer & Nexus AI builder' },
  { route: 'arena', label: 'Live Arena & Study Rooms', description: 'Multiplayer quizzes, Collaborative Whiteboard & Quiz Duels' },
  { route: 'peer_study', label: 'Peer Study Hub', description: 'Temporary private rooms for real-time shared study materials' },
  { route: 'intelligence', label: 'Intelligence Hub', description: 'Learning Path, Teach-Back Mode, Quiz History & Duels' },
  { route: 'labs', label: 'Nexus Simulation, Flashcards & Code Labs', description: 'Physics, Calculus, Chemistry, Flashcards & Code Sandbox' },
  { route: 'research', label: 'Psychometric Research Lab', description: 'Classical Test Theory (KR-20) & 2PL IRT diagnostics' },
  { route: 'developer', label: 'Developer & Standards Console', description: 'API Keys, HMAC Webhooks, ADL xAPI & QTI XML exports' },
  { route: 'privacy', label: 'Privacy & Preferences Center', description: 'Data inventory, memory retention purge & accessibility' },
];

export function GlobalSearchModal({
  isOpen,
  quizzes,
  density = 'comfortable',
  onToggleDensity,
  highContrast = false,
  onToggleHighContrast,
  onClose,
  onStartQuiz,
  onNavigate,
}: GlobalSearchModalProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      const id = window.setTimeout(() => inputRef.current?.focus(), 20);
      return () => clearTimeout(id);
    }
  }, [isOpen]);

  const matchingQuizzes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return quizzes.slice(0, 6);
    return quizzes
      .filter((item) =>
        `${item.title} ${item.category} ${item.difficulty} ${item.description}`.toLowerCase().includes(q),
      )
      .slice(0, 8);
  }, [quizzes, query]);

  const matchingRoutes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ROUTE_SHORTCUTS;
    return ROUTE_SHORTCUTS.filter((r) => `${r.label} ${r.description}`.toLowerCase().includes(q));
  }, [query]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Global workspace command palette"
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 px-4 pt-16 sm:pt-24 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] shadow-2xl overflow-hidden">
        <div className="flex items-center gap-3 border-b border-slate-200 dark:border-slate-800 px-4 py-3">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            aria-label="Search assessments or modules"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search assessments, labs, research, or jump to module..."
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          <kbd className="hidden sm:inline-block rounded border border-slate-300 dark:border-slate-700 px-1.5 py-0.5 text-[10px] font-mono-tabular text-slate-500">
            ESC
          </kbd>
          <button
            type="button"
            aria-label="Close global search"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto p-4 space-y-5">
          {matchingRoutes.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-400">
                Workspace Hubs &amp; Navigation
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {matchingRoutes.map((item) => (
                  <button
                    key={item.route}
                    type="button"
                    onClick={() => {
                      onNavigate(item.route);
                      onClose();
                    }}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-left hover:border-blue-500/60 hover:bg-slate-50 dark:hover:bg-slate-900 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                        <Compass className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">{item.description}</p>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {(onToggleDensity || onToggleHighContrast) && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-400">Workspace Accessibility</p>
              <div className="flex flex-wrap gap-2">
                {onToggleDensity && (
                  <button
                    type="button"
                    onClick={onToggleDensity}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Density: <strong className="capitalize">{density}</strong>
                  </button>
                )}
                {onToggleHighContrast && (
                  <button
                    type="button"
                    onClick={onToggleHighContrast}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Contrast: <strong>{highContrast ? 'High Contrast' : 'Standard'}</strong>
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold text-slate-400">
              Assessments ({matchingQuizzes.length})
            </p>
            {matchingQuizzes.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                No published assessments match &quot;{query}&quot;.
              </p>
            ) : (
              <div className="space-y-1.5">
                {matchingQuizzes.map((qz) => (
                  <div
                    key={qz.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {qz.title}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {qz.category} · <span className="capitalize">{qz.difficulty}</span> · {qz.durationMinutes} min
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onStartQuiz(qz.id);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white shrink-0"
                    >
                      <Play className="w-3 h-3" />
                      Start
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 px-4 py-2 text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2">
          <span>Shortcuts: Cmd/Ctrl + K to search · Cmd/Ctrl + Enter to submit active form</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
}
