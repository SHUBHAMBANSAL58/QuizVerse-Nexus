import { BrainCircuit, CheckCircle2, Clock, Download, Pencil, Plus, Save, Sparkles, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../utils/api';
import type { ExplanationStyle, User } from '../types/quiz';

export type MemoryType = 'goal' | 'topic_note' | 'misconception' | 'preference' | 'revision_plan';

export interface LearningMemoryItem {
  id: string;
  userId: string;
  memoryType: MemoryType;
  topic: string;
  content: string;
  source: string;
  privateOnly: boolean;
  occurrenceCount?: number;
  lastReviewedAt?: string | null;
  updatedAt: string;
  createdAt: string;
}

interface MemoryInsightsPayload {
  preferredExplanationStyle: ExplanationStyle;
  overallRetentionPct: number;
  estimatedHalfLifeDays: number;
  dueForReviewCount: number;
  masteryHistory: Array<{
    id: string;
    attemptId: string;
    quizId: string;
    quizTitle: string;
    category: string;
    percentage: number;
    recordedAt: string;
  }>;
  recurringMisconceptions: LearningMemoryItem[];
  recommendations: Array<{
    memoryId: string;
    topic: string;
    retentionPct: number;
    urgency: 'due_now' | 'review_soon' | 'stable';
    occurrenceCount: number;
    lastReviewedAt: string | null;
    actionText: string;
  }>;
}

const MEMORY_LABELS: Record<MemoryType, string> = {
  goal: 'Learning Goal',
  topic_note: 'Topic Note',
  misconception: 'Misconception Watch',
  preference: 'Study Preference',
  revision_plan: 'Revision Schedule',
};

const EXPLANATION_STYLE_OPTIONS: Array<{ id: ExplanationStyle; label: string }> = [
  { id: 'beginner', label: 'Beginner Friendly' },
  { id: 'simple', label: 'Concise & Simple' },
  { id: 'detailed', label: 'Detailed Step-by-Step' },
  { id: 'exam_prep', label: 'Exam Strategy & Traps' },
  { id: 'technical', label: 'Rigorous Technical' },
  { id: 'example_based', label: 'Analogy & Worked Example' },
];

interface NexusMemoryPanelProps {
  user: User;
  onStartQuiz?: (quizId: string) => void;
}

export function NexusMemoryPanel({ user, onStartQuiz }: NexusMemoryPanelProps) {
  const [memories, setMemories] = useState<LearningMemoryItem[]>([]);
  const [insights, setInsights] = useState<MemoryInsightsPayload | null>(null);
  const [preferredStyle, setPreferredStyle] = useState<ExplanationStyle>(
    user.preferredExplanationStyle || 'detailed',
  );
  const [savingStyle, setSavingStyle] = useState(false);

  const [filterType, setFilterType] = useState<'all' | MemoryType>('all');
  const [memoryType, setMemoryType] = useState<MemoryType>('goal');
  const [topic, setTopic] = useState('Distributed Consensus');
  const [content, setContent] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const loadMemories = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const qs = filterType === 'all' ? '' : `?type=${encodeURIComponent(filterType)}`;
      const [memRes, insightsRes] = await Promise.all([
        apiFetch<{ memories: LearningMemoryItem[] }>(`/api/memory${qs}`),
        apiFetch<MemoryInsightsPayload>('/api/memory/insights').catch(() => null),
      ]);
      setMemories(memRes.memories);
      if (insightsRes) {
        setInsights(insightsRes);
        setPreferredStyle(insightsRes.preferredExplanationStyle);
      }
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Unable to load learning memories.');
    } finally {
      setLoading(false);
    }
  }, [filterType]);

  useEffect(() => {
    void loadMemories();
  }, [loadMemories, user.id]);

  const handleStyleChange = async (nextStyle: ExplanationStyle) => {
    setPreferredStyle(nextStyle);
    setSavingStyle(true);
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch<{ preferredExplanationStyle: ExplanationStyle }>(
        '/api/memory/preferences',
        {
          method: 'PATCH',
          body: JSON.stringify({ preferredExplanationStyle: nextStyle }),
        },
      );
      setPreferredStyle(res.preferredExplanationStyle);
      setMsg(`Saved preferred explanation style: ${nextStyle.replace(/_/g, ' ')}.`);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to save explanation style.');
    } finally {
      setSavingStyle(false);
    }
  };

  const handleMarkReviewed = async (memoryId: string) => {
    setErr('');
    setMsg('');
    try {
      await apiFetch(`/api/memory/${memoryId}/reviewed`, { method: 'POST' });
      setMsg('Marked topic as reviewed — spaced-repetition timer reset.');
      await loadMemories();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to mark memory reviewed.');
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim() || saving) return;
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      const res = await apiFetch<{ memory: LearningMemoryItem }>('/api/memory', {
        method: 'POST',
        body: JSON.stringify({
          memoryType,
          topic: topic.trim() || 'General',
          content: content.trim(),
          privateOnly: true,
        }),
      });
      setMemories((prev) => [res.memory, ...prev]);
      setContent('');
      setMsg('Saved learning memory entry.');
      await loadMemories();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to save memory.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (id: string) => {
    if (!editContent.trim()) return;
    setErr('');
    try {
      const res = await apiFetch<{ memory: LearningMemoryItem }>(`/api/memory/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ content: editContent.trim() }),
      });
      setMemories((prev) => prev.map((m) => (m.id === id ? res.memory : m)));
      setEditingId(null);
      setMsg('Updated memory entry.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to update memory.');
    }
  };

  const handleDelete = async (id: string) => {
    setErr('');
    try {
      await apiFetch(`/api/memory/${id}`, { method: 'DELETE' });
      setMemories((prev) => prev.filter((m) => m.id !== id));
      await loadMemories();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to delete memory.');
    }
  };

  const handleExport = async () => {
    setErr('');
    try {
      const data = await apiFetch<Record<string, unknown>>('/api/memory/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'nexus-learning-memories.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setMsg('Learning memories exported as JSON.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Export failed.');
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <BrainCircuit className="w-5 h-5 text-blue-500" />
            Nexus Memory Engine
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            Tracks mastery history, repeated mistakes, personalized Ebbinghaus retention decay, and preferred AI explanation styles.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter memories by type"
            value={filterType}
            onChange={(e) => setFilterType(e.target.value as 'all' | MemoryType)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
          >
            <option value="all">All Memory Types</option>
            <option value="goal">Learning Goals</option>
            <option value="misconception">Misconceptions</option>
            <option value="preference">Study Preferences</option>
            <option value="topic_note">Topic Notes</option>
            <option value="revision_plan">Revision Plans</option>
          </select>

          <button
            type="button"
            onClick={() => void handleExport()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export Memories
          </button>
        </div>
      </div>

      {/* Retention Analytics & Preferred Explanation Style */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5">
          <p className="text-[11px] text-slate-500">Long-Term Retention Score</p>
          <p className="font-display text-xl font-bold font-mono-tabular text-slate-900 dark:text-slate-100">
            {insights ? `${insights.overallRetentionPct}%` : '--'}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5">
          <p className="text-[11px] text-slate-500">Memory Half-Life</p>
          <p className="font-display text-xl font-bold font-mono-tabular text-slate-900 dark:text-slate-100">
            {insights ? `${insights.estimatedHalfLifeDays}d` : '--'}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5">
          <p className="text-[11px] text-slate-500">Due for Revision</p>
          <p className="font-display text-xl font-bold font-mono-tabular text-amber-600 dark:text-amber-400">
            {insights ? insights.dueForReviewCount : 0} topics
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-1">
          <label
            htmlFor="memory-preferred-style"
            className="block text-[11px] font-medium text-slate-500"
          >
            Preferred Explanation Style
          </label>
          <select
            id="memory-preferred-style"
            disabled={savingStyle}
            value={preferredStyle}
            onChange={(e) => void handleStyleChange(e.target.value as ExplanationStyle)}
            className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold"
          >
            {EXPLANATION_STYLE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {msg && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-700 dark:text-emerald-300">
          {msg}
        </div>
      )}
      {err && (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs text-red-700 dark:text-red-300">
          {err}
        </div>
      )}

      {/* Personalized Revision Queue & Mastery History Timeline */}
      {insights && (insights.recommendations.length > 0 || insights.masteryHistory.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-blue-500" />
              Personalized Revision Recommendations &amp; Repeated Mistakes
            </h3>
            {insights.recommendations.length === 0 ? (
              <p className="text-xs text-slate-500">
                No repeated topic misconceptions recorded yet. Complete assessments to populate personalized spaced-repetition guidance.
              </p>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {insights.recommendations.map((rec) => (
                  <div
                    key={rec.memoryId}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5 max-w-md">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{rec.topic}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-mono-tabular font-semibold ${
                            rec.urgency === 'due_now'
                              ? 'bg-red-500/15 text-red-600 dark:text-red-300'
                              : rec.urgency === 'review_soon'
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {rec.retentionPct}% retention
                        </span>
                        {rec.occurrenceCount > 1 && (
                          <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-mono-tabular text-blue-700 dark:text-sky-300">
                            Repeated {rec.occurrenceCount}x
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">{rec.actionText}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleMarkReviewed(rec.memoryId)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                      Mark Reviewed
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-emerald-500" />
              Mastery History Timeline
            </h3>
            {insights.masteryHistory.length === 0 ? (
              <p className="text-xs text-slate-500">
                Complete quizzes to chart your longitudinal mastery timeline.
              </p>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1 text-xs">
                {insights.masteryHistory.slice(0, 8).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900 dark:text-slate-100">
                        {item.quizTitle}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {item.category} · {new Date(item.recordedAt).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono-tabular font-semibold text-blue-600 dark:text-sky-400">
                        {Math.round(item.percentage)}%
                      </span>
                      {onStartQuiz && (
                        <button
                          type="button"
                          onClick={() => onStartQuiz(item.quizId)}
                          className="text-[11px] font-semibold text-slate-500 hover:text-blue-600"
                        >
                          Retry
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form onSubmit={handleAddMemory} className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Add Personal Learning Memory
          </h3>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="mem-type" className="block text-[11px] font-medium text-slate-500 mb-1">
                Category
              </label>
              <select
                id="mem-type"
                value={memoryType}
                onChange={(e) => setMemoryType(e.target.value as MemoryType)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs"
              >
                <option value="goal">Learning Goal</option>
                <option value="preference">Study Preference</option>
                <option value="topic_note">Topic Note</option>
                <option value="revision_plan">Revision Schedule</option>
                <option value="misconception">Misconception Watch</option>
              </select>
            </div>
            <div>
              <label htmlFor="mem-topic" className="block text-[11px] font-medium text-slate-500 mb-1">
                Topic
              </label>
              <input
                id="mem-topic"
                type="text"
                maxLength={80}
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs"
              />
            </div>
          </div>

          <div>
            <label htmlFor="mem-content" className="block text-[11px] font-medium text-slate-500 mb-1">
              Memory Content (private to your account)
            </label>
            <textarea
              id="mem-content"
              rows={3}
              required
              minLength={3}
              maxLength={2000}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="e.g. Prefer worked step-by-step proofs before practice questions; target 90% on Raft consensus by Friday."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={saving || content.trim().length < 3}
            className="inline-flex items-center justify-center gap-1.5 w-full rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
          >
            <Plus className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save Memory Entry'}
          </button>
        </form>

        <div className="lg:col-span-7 space-y-2.5 max-h-80 overflow-y-auto">
          {loading ? (
            <p className="text-xs text-slate-500 py-8 text-center">Loading learning memories...</p>
          ) : memories.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              No learning memories recorded yet. Complete assessments to capture weak-topic reminders automatically, or add your study goals on the left.
            </p>
          ) : (
            memories.map((m) => (
              <div key={m.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-mono-tabular text-blue-600 dark:text-sky-400">
                      {MEMORY_LABELS[m.memoryType]} · {m.topic} · Source: {m.source.replace(/_/g, ' ')}
                      {m.occurrenceCount && m.occurrenceCount > 1 ? ` · ${m.occurrenceCount}x` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    {editingId !== m.id && (
                      <button
                        type="button"
                        aria-label={`Edit memory ${m.topic}`}
                        onClick={() => {
                          setEditingId(m.id);
                          setEditContent(m.content);
                        }}
                        className="p-1 text-slate-400 hover:text-blue-600"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Delete memory ${m.topic}`}
                      onClick={() => void handleDelete(m.id)}
                      className="p-1 text-slate-400 hover:text-red-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {editingId === m.id ? (
                  <div className="space-y-2">
                    <textarea
                      rows={2}
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 text-xs"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSaveEdit(m.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1 text-xs font-semibold text-white"
                      >
                        <Save className="w-3 h-3" />
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1 text-xs font-semibold"
                      >
                        <X className="w-3 h-3" />
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">{m.content}</p>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}

