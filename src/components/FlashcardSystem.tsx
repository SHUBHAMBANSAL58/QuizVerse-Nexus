import {
  BookOpen,
  Check,
  ChevronRight,
  Edit3,
  Layers,
  Plus,
  RotateCcw,
  Save,
  Shuffle,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  computeNextFlashcardReview,
  extractFlashcardsFromStudyNotes,
  filterAndOrderFlashcards,
  summarizeDeckStats,
  type FlashcardConfidence,
  type FlashcardDraft,
  type FlashcardItem,
} from '../lib/flashcards';
import { apiFetch } from '../utils/api';
import { loadOfflineStudyNotes } from '../utils/offlineCache';
import type { User } from '../types/quiz';

interface FlashcardSystemProps {
  user: User | null;
  onRequireAuth: () => void;
}

interface SavedMemoryNote {
  id: string;
  memoryType: string;
  topic: string;
  content: string;
  updatedAt: string;
}

const SAMPLE_STUDY_NOTES = `# Distributed Systems
- CAP Theorem: During a network partition, a distributed store must choose between linearizable consistency and high availability.
- Raft Quorum: Minimum floor(N / 2) + 1 nodes required to elect a leader and commit log entries.
Lamport Clocks :: Guarantee causal order implies smaller timestamp, but cannot detect concurrent events alone.

## Application Security
Q: Why use scrypt or Argon2id instead of SHA-256 for password storage?
A: Memory-hard KDFs with per-user salts resist GPU and ASIC brute-force attacks.`;

export function FlashcardSystem({ user, onRequireAuth }: FlashcardSystemProps) {
  const [subMode, setSubMode] = useState<'notes' | 'deck' | 'practice'>('notes');
  const [cards, setCards] = useState<FlashcardItem[]>([]);
  const [loadingDeck, setLoadingDeck] = useState(false);

  // Study notes source & generator state
  const [savedNotes, setSavedNotes] = useState<Array<{ id: string; title: string; topic: string; content: string }>>([]);
  const [noteTopic, setNoteTopic] = useState('Distributed Systems');
  const [sourceNoteTitle, setSourceNoteTitle] = useState('Lecture & Study Notes');
  const [noteBody, setNoteBody] = useState('');
  const [drafts, setDrafts] = useState<FlashcardDraft[]>([]);
  const [savingBatch, setSavingBatch] = useState(false);
  const [savingNoteMemory, setSavingNoteMemory] = useState(false);

  // Manual single-card form
  const [manualOpen, setManualOpen] = useState(false);
  const [manualTopic, setManualTopic] = useState('General Study');
  const [manualFront, setManualFront] = useState('');
  const [manualBack, setManualBack] = useState('');
  const [manualHint, setManualHint] = useState('');

  // Deck filter & inline editing
  const [topicFilter, setTopicFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [dueOnly, setDueOnly] = useState(false);
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [editFront, setEditFront] = useState('');
  const [editBack, setEditBack] = useState('');
  const [editHint, setEditHint] = useState('');
  const [editTopic, setEditTopic] = useState('');

  // Practice session state
  const [practiceQueue, setPracticeQueue] = useState<FlashcardItem[]>([]);
  const [practiceIndex, setPracticeIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [sessionReviewed, setSessionReviewed] = useState(0);
  const [sessionRatings, setSessionRatings] = useState<Record<FlashcardConfidence, number>>({
    again: 0,
    hard: 0,
    good: 0,
    easy: 0,
  });

  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const loadUserFlashcardsAndNotes = useCallback(async () => {
    if (!user) {
      setCards([]);
      setSavedNotes([]);
      return;
    }
    setLoadingDeck(true);
    try {
      const [fcRes, memRes] = await Promise.all([
        apiFetch<{ flashcards: FlashcardItem[] }>('/api/flashcards'),
        apiFetch<{ memories: SavedMemoryNote[] }>('/api/memory').catch(() => ({ memories: [] })),
      ]);
      setCards(fcRes.flashcards || []);

      const offlineNotes = loadOfflineStudyNotes(user.id).notes.map((n) => ({
        id: `offline-${n.id}`,
        title: n.title || n.topic,
        topic: n.topic || 'Study Notes',
        content: n.content,
      }));
      const memoryNotes = (memRes.memories || []).map((m) => ({
        id: `mem-${m.id}`,
        title: `${m.topic} (${m.memoryType.replace('_', ' ')})`,
        topic: m.topic || 'Study Notes',
        content: m.content,
      }));
      setSavedNotes([...offlineNotes, ...memoryNotes]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load saved flashcards.');
    } finally {
      setLoadingDeck(false);
    }
  }, [user]);

  useEffect(() => {
    void loadUserFlashcardsAndNotes();
  }, [loadUserFlashcardsAndNotes]);

  const stats = useMemo(() => summarizeDeckStats(cards), [cards]);

  const filteredDeck = useMemo(
    () =>
      filterAndOrderFlashcards(cards, {
        topic: topicFilter,
        query: searchQuery,
        dueOnly,
      }),
    [cards, topicFilter, searchQuery, dueOnly],
  );

  const handleGenerateFromNotes = () => {
    setErrorMsg('');
    setStatusMsg('');
    if (noteBody.trim().length < 5) {
      setErrorMsg('Enter or load study notes first to generate flashcards.');
      return;
    }
    const generated = extractFlashcardsFromStudyNotes(noteBody, noteTopic, sourceNoteTitle);
    if (generated.length === 0) {
      setErrorMsg(
        'Could not detect structured pairs. Try lines like "Term: Definition", "Term :: Definition", or "Q: ... / A: ...".',
      );
      return;
    }
    setDrafts(generated);
    setStatusMsg(`Generated ${generated.length} flashcard draft${generated.length === 1 ? '' : 's'} from your study notes.`);
  };

  const handleSaveNotesToMemory = async () => {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (noteBody.trim().length < 5) {
      setErrorMsg('Write at least 5 characters of study notes before saving.');
      return;
    }
    setSavingNoteMemory(true);
    setErrorMsg('');
    try {
      await apiFetch('/api/memory', {
        method: 'POST',
        body: JSON.stringify({
          memoryType: 'topic_note',
          topic: noteTopic.trim() || 'Study Notes',
          content: noteBody.trim().slice(0, 2000),
          source: sourceNoteTitle.trim() || 'Flashcard Studio',
          privateOnly: true,
        }),
      });
      await loadUserFlashcardsAndNotes();
      setStatusMsg('Study note saved to your Nexus Learning Memory.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save study note.');
    } finally {
      setSavingNoteMemory(false);
    }
  };

  const handleSaveGeneratedBatch = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (drafts.length === 0) return;

    if (!user) {
      onRequireAuth();
      return;
    }

    setSavingBatch(true);
    try {
      const res = await apiFetch<{ flashcards: FlashcardItem[] }>('/api/flashcards/batch', {
        method: 'POST',
        body: JSON.stringify({
          cards: drafts.map((d) => ({
            topic: d.topic,
            front: d.front,
            back: d.back,
            hint: d.hint,
            sourceNoteTitle: d.sourceNoteTitle,
            tags: d.tags,
          })),
        }),
      });
      setCards((prev) => [...res.flashcards, ...prev]);
      setDrafts([]);
      setStatusMsg(`Saved ${res.flashcards.length} flashcards to your study deck.`);
      setSubMode('deck');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save generated flashcards.');
    } finally {
      setSavingBatch(false);
    }
  };

  const handleCreateManualCard = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    if (!user) {
      onRequireAuth();
      return;
    }
    if (manualFront.trim().length < 3 || manualBack.trim().length < 2) {
      setErrorMsg('Provide both a front prompt (3+ chars) and a back answer (2+ chars).');
      return;
    }
    try {
      const res = await apiFetch<{ flashcard: FlashcardItem }>('/api/flashcards', {
        method: 'POST',
        body: JSON.stringify({
          topic: manualTopic.trim() || 'General Study',
          front: manualFront.trim(),
          back: manualBack.trim(),
          hint: manualHint.trim(),
          sourceNoteTitle: 'Custom Flashcard',
          tags: [manualTopic.trim() || 'General Study'],
        }),
      });
      setCards((prev) => [res.flashcard, ...prev]);
      setManualFront('');
      setManualBack('');
      setManualHint('');
      setManualOpen(false);
      setStatusMsg('Flashcard added to your deck.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create flashcard.');
    }
  };

  const handleSaveCardEdit = async (id: string) => {
    if (!user) return;
    setErrorMsg('');
    try {
      const res = await apiFetch<{ flashcard: FlashcardItem }>(`/api/flashcards/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          topic: editTopic,
          front: editFront,
          back: editBack,
          hint: editHint,
        }),
      });
      setCards((prev) => prev.map((c) => (c.id === id ? res.flashcard : c)));
      setEditingCardId(null);
      setStatusMsg('Flashcard updated.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update flashcard.');
    }
  };

  const handleDeleteCard = async (id: string) => {
    if (!user) return;
    setErrorMsg('');
    try {
      await apiFetch(`/api/flashcards/${id}`, { method: 'DELETE' });
      setCards((prev) => prev.filter((c) => c.id !== id));
      setStatusMsg('Flashcard deleted.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete flashcard.');
    }
  };

  const startPracticeSession = (shuffleQueue = false, onlyDue = false) => {
    setErrorMsg('');
    const sourceCards = filterAndOrderFlashcards(cards, {
      topic: topicFilter,
      dueOnly: onlyDue,
    });
    const queue = [...sourceCards];
    if (shuffleQueue) {
      for (let i = queue.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [queue[i], queue[j]] = [queue[j], queue[i]];
      }
    }
    setPracticeQueue(queue);
    setPracticeIndex(0);
    setIsFlipped(false);
    setShowHint(false);
    setSessionReviewed(0);
    setSessionRatings({ again: 0, hard: 0, good: 0, easy: 0 });
    setSubMode('practice');
  };

  const currentPracticeCard = practiceQueue[practiceIndex] || null;

  const handleRatePracticeCard = async (rating: FlashcardConfidence) => {
    if (!currentPracticeCard) return;
    setErrorMsg('');

    let updatedCard: FlashcardItem = {
      ...currentPracticeCard,
      ...computeNextFlashcardReview(currentPracticeCard, rating),
      lastRating: rating,
      updatedAt: new Date().toISOString(),
    };

    if (user && !currentPracticeCard.id.startsWith('draft-')) {
      try {
        const res = await apiFetch<{ flashcard: FlashcardItem }>(
          `/api/flashcards/${currentPracticeCard.id}/review`,
          {
            method: 'POST',
            body: JSON.stringify({ rating }),
          },
        );
        updatedCard = res.flashcard;
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to record review.');
      }
    }

    setCards((prev) => prev.map((c) => (c.id === updatedCard.id ? updatedCard : c)));
    setSessionReviewed((n) => n + 1);
    setSessionRatings((prev) => ({ ...prev, [rating]: prev[rating] + 1 }));

    if (rating === 'again') {
      // Re-queue card at end of current practice session for immediate reinforcement
      setPracticeQueue((prev) => [...prev, updatedCard]);
    }
    setPracticeIndex((i) => i + 1);
    setIsFlipped(false);
    setShowHint(false);
  };

  // Keyboard shortcuts during Practice mode
  useEffect(() => {
    if (subMode !== 'practice' || !currentPracticeCard) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setIsFlipped((f) => !f);
      } else if (isFlipped && e.key === '1') {
        void handleRatePracticeCard('again');
      } else if (isFlipped && e.key === '2') {
        void handleRatePracticeCard('hard');
      } else if (isFlipped && e.key === '3') {
        void handleRatePracticeCard('good');
      } else if (isFlipped && e.key === '4') {
        void handleRatePracticeCard('easy');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="space-y-6">
      {/* Header & Metrics */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="space-y-1">
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Layers className="w-5 h-5 text-blue-600 dark:text-sky-400" />
            Flashcard Synthesis &amp; Spaced Practice
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Convert study notes into active-recall flashcards, organize decks by topic, and schedule reviews by mastery confidence.
          </p>
        </div>

        <div className="inline-flex flex-wrap max-w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 p-1">
          <button
            type="button"
            onClick={() => setSubMode('notes')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              subMode === 'notes'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            From Study Notes
          </button>
          <button
            type="button"
            onClick={() => setSubMode('deck')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              subMode === 'deck'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Saved Deck ({stats.total})
          </button>
          <button
            type="button"
            onClick={() => startPracticeSession(false, false)}
            disabled={cards.length === 0}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-40 ${
              subMode === 'practice'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Practice Mode
          </button>
        </div>
      </div>

      {/* Telemetry Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500">Total Cards</p>
          <p className="mt-1 font-mono-tabular text-xl font-bold text-slate-900 dark:text-slate-100">{stats.total}</p>
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500">Due for Review</p>
          <p className="mt-1 font-mono-tabular text-xl font-bold text-blue-600 dark:text-sky-400">{stats.due}</p>
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500">Mastered (80%+)</p>
          <p className="mt-1 font-mono-tabular text-xl font-bold text-emerald-600 dark:text-emerald-400">{stats.mastered}</p>
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500">Average Mastery</p>
          <p className="mt-1 font-mono-tabular text-xl font-bold text-slate-900 dark:text-slate-100">{stats.avgMasteryPct}%</p>
        </div>
      </div>

      {!user && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
          <span>Sign in to save flashcards from your study notes and track spaced-repetition mastery across sessions.</span>
          <button
            type="button"
            onClick={onRequireAuth}
            className="rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white"
          >
            Sign In to Save Decks
          </button>
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          {statusMsg}
        </div>
      )}

      {/* SUB-MODE 1: GENERATE FROM STUDY NOTES */}
      {subMode === 'notes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <BookOpen className="w-4 h-4 text-blue-600 dark:text-sky-400" />
                Study Notes Input
              </h3>
              <button
                type="button"
                onClick={() => {
                  setNoteBody(SAMPLE_STUDY_NOTES);
                  setNoteTopic('Distributed Systems');
                  setSourceNoteTitle('Systems & Security Summary');
                }}
                className="text-xs font-medium text-blue-600 dark:text-sky-400 hover:underline"
              >
                Load Sample Notes
              </button>
            </div>

            {savedNotes.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium text-slate-500">Import from your saved Study Notes &amp; Learning Memory:</p>
                <div className="flex flex-wrap gap-1.5">
                  {savedNotes.slice(0, 6).map((sn) => (
                    <button
                      key={sn.id}
                      type="button"
                      onClick={() => {
                        setNoteTopic(sn.topic);
                        setSourceNoteTitle(sn.title);
                        setNoteBody((prev) => (prev ? `${prev}\n\n# ${sn.topic}\n${sn.content}` : `# ${sn.topic}\n${sn.content}`));
                      }}
                      className="rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:border-blue-500"
                    >
                      + {sn.title}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Default Topic</span>
                <input
                  type="text"
                  value={noteTopic}
                  onChange={(e) => setNoteTopic(e.target.value)}
                  placeholder="e.g. Distributed Systems"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Source Note Title</span>
                <input
                  type="text"
                  value={sourceNoteTitle}
                  onChange={(e) => setSourceNoteTitle(e.target.value)}
                  placeholder="e.g. Chapter 4 Notes"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Study Notes (supports headings `# Topic`, `Term: Definition`, `Term :: Definition`, or `Q: / A:`)
              </span>
              <textarea
                rows={10}
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                placeholder="- Raft Quorum: Minimum floor(N/2) + 1 nodes needed&#10;Q: Why use scrypt?&#10;A: Memory-hard key stretching resists brute force."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5 text-xs leading-relaxed text-slate-900 dark:text-slate-100 font-mono"
              />
            </label>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleGenerateFromNotes}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Generate Flashcards from Notes
              </button>
              <button
                type="button"
                onClick={handleSaveNotesToMemory}
                disabled={savingNoteMemory}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {savingNoteMemory ? 'Saving Note...' : 'Save Note to Study Memory'}
              </button>
            </div>
          </div>

          {/* Draft Preview Panel */}
          <div className="lg:col-span-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Generated Card Drafts ({drafts.length})
              </h3>
              {drafts.length > 0 && (
                <button
                  type="button"
                  onClick={handleSaveGeneratedBatch}
                  disabled={savingBatch}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" />
                  {savingBatch ? 'Saving Deck...' : `Save All (${drafts.length}) to Deck`}
                </button>
              )}
            </div>

            {drafts.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center space-y-2">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  No flashcard drafts generated yet.
                </p>
                <p className="text-[11px] text-slate-500">
                  Paste or import study notes on the left, then click Generate Flashcards from Notes to review and save cards.
                </p>
              </div>
            ) : (
              <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
                {drafts.map((draft, idx) => (
                  <div
                    key={draft.tempId}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-blue-600 dark:text-sky-400">
                        Draft #{idx + 1} · {draft.topic}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove draft ${idx + 1}`}
                        onClick={() => setDrafts((prev) => prev.filter((d) => d.tempId !== draft.tempId))}
                        className="text-slate-400 hover:text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <input
                      type="text"
                      aria-label={`Draft ${idx + 1} front prompt`}
                      value={draft.front}
                      onChange={(e) =>
                        setDrafts((prev) =>
                          prev.map((d) => (d.tempId === draft.tempId ? { ...d, front: e.target.value } : d)),
                        )
                      }
                      className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100"
                    />
                    <textarea
                      rows={2}
                      aria-label={`Draft ${idx + 1} back answer`}
                      value={draft.back}
                      onChange={(e) =>
                        setDrafts((prev) =>
                          prev.map((d) => (d.tempId === draft.tempId ? { ...d, back: e.target.value } : d)),
                        )
                      }
                      className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-300"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-MODE 2: SAVED DECK LIBRARY */}
      {subMode === 'deck' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="text"
                aria-label="Search flashcards"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search fronts, answers, notes..."
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 w-56"
              />
              <select
                aria-label="Filter flashcards by topic"
                value={topicFilter}
                onChange={(e) => setTopicFilter(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="All">All Topics</option>
                {stats.topics.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={dueOnly}
                  onChange={(e) => setDueOnly(e.target.checked)}
                />
                Due only
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setManualOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Flashcard
              </button>
              <button
                type="button"
                disabled={filteredDeck.length === 0}
                onClick={() => startPracticeSession(false, dueOnly)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
              >
                Start Practice ({filteredDeck.length})
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {manualOpen && (
            <form
              onSubmit={handleCreateManualCard}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-3"
            >
              <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">New Manual Flashcard</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={manualTopic}
                  onChange={(e) => setManualTopic(e.target.value)}
                  placeholder="Topic (e.g. Algorithms)"
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  value={manualHint}
                  onChange={(e) => setManualHint(e.target.value)}
                  placeholder="Optional hint"
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                />
              </div>
              <input
                type="text"
                required
                value={manualFront}
                onChange={(e) => setManualFront(e.target.value)}
                placeholder="Front prompt or question..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              />
              <textarea
                rows={2}
                required
                value={manualBack}
                onChange={(e) => setManualBack(e.target.value)}
                placeholder="Back answer or explanation..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setManualOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-1.5 text-xs font-semibold text-white"
                >
                  Save Flashcard
                </button>
              </div>
            </form>
          )}

          {loadingDeck ? (
            <p className="py-8 text-center text-xs text-slate-500">Loading your flashcard deck...</p>
          ) : filteredDeck.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center space-y-2">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">No saved flashcards match your filter.</p>
              <button
                type="button"
                onClick={() => setSubMode('notes')}
                className="text-xs font-semibold text-blue-600 dark:text-sky-400 hover:underline"
              >
                Create cards from Study Notes
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredDeck.map((card) => {
                const isEditing = editingCardId === card.id;
                const isDue = new Date(card.nextReviewAt).getTime() <= Date.now();
                return (
                  <article
                    key={card.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 p-4 space-y-2.5"
                  >
                    {isEditing ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={editTopic}
                          onChange={(e) => setEditTopic(e.target.value)}
                          className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs"
                        />
                        <input
                          type="text"
                          value={editFront}
                          onChange={(e) => setEditFront(e.target.value)}
                          className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs font-medium"
                        />
                        <textarea
                          rows={2}
                          value={editBack}
                          onChange={(e) => setEditBack(e.target.value)}
                          className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs"
                        />
                        <input
                          type="text"
                          value={editHint}
                          onChange={(e) => setEditHint(e.target.value)}
                          placeholder="Hint"
                          className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingCardId(null)}
                            className="text-xs text-slate-500 hover:underline"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSaveCardEdit(card.id)}
                            className="rounded bg-blue-600 px-3 py-1 text-xs font-semibold text-white"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-[11px] font-medium text-slate-500">
                            <span className="text-blue-600 dark:text-sky-400 font-semibold">{card.topic}</span>
                            {' · '}
                            <span className="font-mono-tabular">Mastery {card.masteryLevel}%</span>
                            {' · '}
                            <span>{isDue ? 'Due now' : 'Scheduled'}</span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              aria-label={`Edit card ${card.front}`}
                              onClick={() => {
                                setEditingCardId(card.id);
                                setEditTopic(card.topic);
                                setEditFront(card.front);
                                setEditBack(card.back);
                                setEditHint(card.hint);
                              }}
                              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete card ${card.front}`}
                              onClick={() => void handleDeleteCard(card.id)}
                              className="p-1 text-slate-400 hover:text-red-500"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{card.front}</p>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{card.back}</p>
                        <p className="text-[11px] text-slate-400">
                          Source: {card.sourceNoteTitle} · Reviewed {card.reviewCount}×
                        </p>
                      </>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUB-MODE 3: INTERACTIVE PRACTICE SESSION */}
      {subMode === 'practice' && (
        <div className="max-w-2xl mx-auto space-y-5 py-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600 dark:text-slate-400 font-mono-tabular">
              {currentPracticeCard
                ? `Card ${Math.min(practiceIndex + 1, practiceQueue.length)} of ${practiceQueue.length} · Reviewed ${sessionReviewed}`
                : `Session complete · ${sessionReviewed} card${sessionReviewed === 1 ? '' : 's'} reviewed`}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => startPracticeSession(true, dueOnly)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Shuffle className="w-3.5 h-3.5" />
                Shuffle
              </button>
              <button
                type="button"
                onClick={() => setSubMode('deck')}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                Back to Deck
              </button>
            </div>
          </div>

          {currentPracticeCard ? (
            <div className="space-y-4">
              <button
                type="button"
                onClick={() => setIsFlipped((f) => !f)}
                aria-label={isFlipped ? 'Show flashcard front prompt' : 'Reveal flashcard answer'}
                className="w-full text-left rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/80 p-8 min-h-[240px] flex flex-col justify-between transition-colors hover:border-blue-500/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <div className="flex items-center justify-between gap-2 w-full text-[11px] font-medium text-slate-500">
                  <span className="text-blue-600 dark:text-sky-400 font-semibold">
                    {currentPracticeCard.topic} · {isFlipped ? 'Answer' : 'Prompt'}
                  </span>
                  <span className="font-mono-tabular">Mastery {currentPracticeCard.masteryLevel}%</span>
                </div>

                <div className="my-6 space-y-3">
                  <p className="font-display text-lg sm:text-xl font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                    {isFlipped ? currentPracticeCard.back : currentPracticeCard.front}
                  </p>
                  {!isFlipped && showHint && currentPracticeCard.hint && (
                    <p className="text-xs text-slate-600 dark:text-slate-400 italic">
                      Hint: {currentPracticeCard.hint}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between w-full text-[11px] text-slate-400">
                  <span>Source: {currentPracticeCard.sourceNoteTitle}</span>
                  <span>Click card or press Space to {isFlipped ? 'show prompt' : 'reveal answer'}</span>
                </div>
              </button>

              {!isFlipped ? (
                <div className="flex items-center justify-between gap-3">
                  {currentPracticeCard.hint ? (
                    <button
                      type="button"
                      onClick={() => setShowHint((h) => !h)}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      {showHint ? 'Hide Hint' : 'Show Hint'}
                    </button>
                  ) : (
                    <span />
                  )}
                  <button
                    type="button"
                    onClick={() => setIsFlipped(true)}
                    className="rounded-lg bg-blue-600 hover:bg-blue-700 px-5 py-2 text-xs font-semibold text-white"
                  >
                    Reveal Answer
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-center text-[11px] text-slate-500">
                    Rate recall confidence to update spaced-repetition interval (shortcuts 1–4):
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <button
                      type="button"
                      onClick={() => void handleRatePracticeCard('again')}
                      className="rounded-lg border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 px-3 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300"
                    >
                      1 · Again (15m)
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRatePracticeCard('hard')}
                      className="rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 px-3 py-2.5 text-xs font-semibold text-amber-700 dark:text-amber-300"
                    >
                      2 · Hard (6h)
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRatePracticeCard('good')}
                      className="rounded-lg border border-blue-500/40 bg-blue-500/10 hover:bg-blue-500/20 px-3 py-2.5 text-xs font-semibold text-blue-700 dark:text-sky-300"
                    >
                      3 · Good (1–3d)
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRatePracticeCard('easy')}
                      className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 px-3 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
                    >
                      4 · Easy (3–7d)
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-8 text-center space-y-4">
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                Practice Session Complete
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 font-mono-tabular">
                Easy: {sessionRatings.easy} · Good: {sessionRatings.good} · Hard: {sessionRatings.hard} · Again: {sessionRatings.again}
              </p>
              <div className="flex justify-center gap-3">
                <button
                  type="button"
                  onClick={() => startPracticeSession(true, false)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Practice All Again
                </button>
                <button
                  type="button"
                  onClick={() => setSubMode('deck')}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Inspect Deck
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
