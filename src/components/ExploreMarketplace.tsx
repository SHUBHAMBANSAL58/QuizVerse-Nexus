import { ArrowLeftRight, Bookmark, Flag, Gauge, MessageSquare, Search, Star, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  submitDifficultyRatingToFirestore,
  submitPeerReviewToFirestore,
} from '../lib/firebase';
import { toggleCompareQuizSelection } from '../lib/quizCompare';
import { apiFetch } from '../utils/api';
import { QuizCompareModal } from './QuizCompareModal';
import type { PeerReviewRecord, QuizRecord, User } from '../types/quiz';

interface ExploreMarketplaceProps {
  quizzes: QuizRecord[];
  user: User | null;
  initialCategory?: string;
  onStartQuiz: (quizId: string, options?: { shuffleQuestions?: boolean; expertMode?: boolean }) => void;
  onRefresh: () => void;
  onRequireAuth: () => void;
}

export function ExploreMarketplace({
  quizzes,
  user,
  initialCategory = 'All',
  onStartQuiz,
  onRefresh,
  onRequireAuth,
}: ExploreMarketplaceProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState(initialCategory);

  useEffect(() => {
    setCategory(initialCategory);
  }, [initialCategory]);

  const [difficulty, setDifficulty] = useState<string>('all');
  const [maxDuration, setMaxDuration] = useState<number>(0);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [sortBy, setSortBy] = useState<'recent' | 'popular' | 'rated'>('recent');
  const [stemImgFailed, setStemImgFailed] = useState(false);

  const [reviewQuizId, setReviewQuizId] = useState<string | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [difficultyModalQuiz, setDifficultyModalQuiz] = useState<QuizRecord | null>(null);
  const [perceivedDifficulty, setPerceivedDifficulty] = useState(3);
  const [difficultyComment, setDifficultyComment] = useState('');

  const [detailsQuiz, setDetailsQuiz] = useState<QuizRecord | null>(null);
  const [peerReviews, setPeerReviews] = useState<PeerReviewRecord[]>([]);
  const [peerLoading, setPeerLoading] = useState(false);
  const [peerRating, setPeerRating] = useState(5);
  const [peerClarity, setPeerClarity] = useState(5);
  const [peerAccuracy, setPeerAccuracy] = useState(5);
  const [peerFeedback, setPeerFeedback] = useState('');

  const [reportQuizId, setReportQuizId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [feedbackMsg, setFeedbackMsg] = useState('');

  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareModalOpen, setCompareModalOpen] = useState(false);

  const selectedCompareQuizzes = useMemo(() => {
    const found = compareIds
      .map((id) => quizzes.find((q) => q.id === id))
      .filter((q): q is QuizRecord => Boolean(q));
    return found;
  }, [compareIds, quizzes]);

  const comparePair: [QuizRecord, QuizRecord] | null =
    compareModalOpen && selectedCompareQuizzes.length === 2
      ? [selectedCompareQuizzes[0], selectedCompareQuizzes[1]]
      : null;

  useEffect(() => {
    if (!reviewQuizId && !reportQuizId && !difficultyModalQuiz && !detailsQuiz) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setReviewQuizId(null);
        setReportQuizId(null);
        setDifficultyModalQuiz(null);
        setDetailsQuiz(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [reviewQuizId, reportQuizId, difficultyModalQuiz, detailsQuiz]);

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    quizzes.forEach((q) => set.add(q.category));
    return Array.from(set);
  }, [quizzes]);

  const filtered = useMemo(() => {
    const qLower = search.trim().toLowerCase();
    const list = quizzes.filter((qz) => {
      if (category !== 'All' && qz.category !== category) return false;
      if (difficulty !== 'all' && qz.difficulty !== difficulty) return false;
      if (maxDuration > 0 && qz.durationMinutes > maxDuration) return false;
      if (onlyFavorites && !qz.isFavorited) return false;
      if (qLower) {
        const hay = `${qz.title} ${qz.description} ${qz.category} ${qz.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      return true;
    });

    if (sortBy === 'popular') {
      list.sort((a, b) => (b.attemptCount ?? 0) - (a.attemptCount ?? 0));
    } else if (sortBy === 'rated') {
      list.sort((a, b) => (b.avgRating ?? 0) - (a.avgRating ?? 0));
    }
    return list;
  }, [quizzes, search, category, difficulty, maxDuration, onlyFavorites, sortBy]);

  const toggleFavorite = async (quizId: string) => {
    if (!user) return onRequireAuth();
    try {
      await apiFetch(`/api/quizzes/${quizId}/favorite`, { method: 'POST' });
      onRefresh();
    } catch (err) {
      setFeedbackMsg(err instanceof Error ? err.message : 'Unable to update favorite.');
    }
  };

  const submitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !reviewQuizId) return onRequireAuth();
    try {
      await apiFetch(`/api/quizzes/${reviewQuizId}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ rating, comment }),
      });
      setReviewQuizId(null);
      setComment('');
      setFeedbackMsg('Assessment rating saved.');
      onRefresh();
    } catch (err) {
      setFeedbackMsg(err instanceof Error ? err.message : 'Unable to save review.');
    }
  };

  const submitPerceivedDifficulty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !difficultyModalQuiz) return onRequireAuth();
    try {
      await apiFetch(`/api/quizzes/${difficultyModalQuiz.id}/difficulty-rating`, {
        method: 'POST',
        body: JSON.stringify({
          perceivedDifficulty,
          comment: difficultyComment,
        }),
      });
      void submitDifficultyRatingToFirestore({
        quizId: difficultyModalQuiz.id,
        perceivedDifficulty,
      }).catch(() => {});
      setDifficultyModalQuiz(null);
      setDifficultyComment('');
      setFeedbackMsg('User-rated difficulty submitted.');
      onRefresh();
    } catch (err) {
      setFeedbackMsg(err instanceof Error ? err.message : 'Unable to submit difficulty rating.');
    }
  };

  const openDetailsModal = async (qz: QuizRecord) => {
    setDetailsQuiz(qz);
    setPeerLoading(true);
    try {
      const res = await apiFetch<{ peerReviews: PeerReviewRecord[] }>(`/api/quizzes/${qz.id}/peer-reviews`);
      setPeerReviews(res.peerReviews || []);
    } catch {
      setPeerReviews([]);
    } finally {
      setPeerLoading(false);
    }
  };

  const handleSubmitPeerReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !detailsQuiz) return onRequireAuth();
    try {
      const res = await apiFetch<{ peerReviews: PeerReviewRecord[] }>(
        `/api/quizzes/${detailsQuiz.id}/peer-reviews`,
        {
          method: 'POST',
          body: JSON.stringify({
            rating: peerRating,
            clarityScore: peerClarity,
            accuracyScore: peerAccuracy,
            feedback: peerFeedback,
          }),
        },
      );
      void submitPeerReviewToFirestore({
        quizId: detailsQuiz.id,
        reviewerName: user.name,
        rating: peerRating,
        clarityScore: peerClarity,
        accuracyScore: peerAccuracy,
        feedback: peerFeedback,
      }).catch(() => {});
      setPeerReviews(res.peerReviews || []);
      setPeerFeedback('');
      setFeedbackMsg('Peer review published.');
    } catch (err) {
      setFeedbackMsg(err instanceof Error ? err.message : 'Unable to submit peer review.');
    }
  };

  const submitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !reportQuizId) return onRequireAuth();
    try {
      await apiFetch(`/api/quizzes/${reportQuizId}/report`, {
        method: 'POST',
        body: JSON.stringify({ reason: reportReason }),
      });
      setReportQuizId(null);
      setReportReason('');
      setFeedbackMsg('Report submitted for moderation review.');
    } catch (err) {
      setFeedbackMsg(err instanceof Error ? err.message : 'Unable to submit report.');
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center border-b border-slate-200 dark:border-slate-800 pb-6">
        <div className="lg:col-span-8 space-y-2">
          <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-slate-100">
            Assessment Discovery
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            Browse verified public quizzes across computer science, mathematics, physics, and security engineering. Filter by topic, difficulty, or learner-rated challenge.
          </p>
        </div>
        <div className="lg:col-span-4 h-36 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-900">
          {!stemImgFailed ? (
            <img
              src="/src/assets/images/category_stem_lab_1795526152694.jpg"
              alt="Scientific laboratory instruments"
              referrerPolicy="no-referrer"
              onError={() => setStemImgFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="h-full w-full bg-gradient-to-br from-slate-800 to-blue-950" />
          )}
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="Search quizzes"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search quizzes by title, topic, or tag..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100"
          >
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat === 'All' ? 'All Categories' : cat}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by maximum duration"
            value={maxDuration}
            onChange={(e) => setMaxDuration(Number(e.target.value))}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100"
          >
            <option value={0}>Any Duration</option>
            <option value={15}>Up to 15 min</option>
            <option value={30}>Up to 30 min</option>
            <option value={60}>Up to 60 min</option>
          </select>

          <select
            aria-label="Sort quizzes"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'recent' | 'popular' | 'rated')}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100"
          >
            <option value="recent">Recently Updated</option>
            <option value="popular">Most Attempted</option>
            <option value="rated">Highest Rated</option>
          </select>

          {user && (
            <button
              type="button"
              onClick={() => setOnlyFavorites((v) => !v)}
              className={`rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                onlyFavorites
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              Favorites Only
            </button>
          )}
        </div>

        {/* Difficulty-Level Toggle Filter & Category Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-fit">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  category === cat
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div
            role="group"
            aria-label="Difficulty level filter"
            className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
          >
            {[
              { id: 'all', label: 'All Levels' },
              { id: 'beginner', label: 'Beginner' },
              { id: 'intermediate', label: 'Intermediate' },
              { id: 'advanced', label: 'Advanced' },
            ].map((lvl) => (
              <button
                key={lvl.id}
                type="button"
                aria-pressed={difficulty === lvl.id}
                onClick={() => setDifficulty(lvl.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  difficulty === lvl.id
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {lvl.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {feedbackMsg && (
        <div className="rounded-lg border border-blue-500/30 bg-blue-500/10 px-4 py-2.5 text-xs text-blue-700 dark:text-sky-300 flex items-center justify-between">
          <span>{feedbackMsg}</span>
          <button type="button" onClick={() => setFeedbackMsg('')} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Compare Quizzes Selection Bar */}
      {selectedCompareQuizzes.length > 0 && (
        <section
          aria-label="Compare quizzes selection bar"
          className="rounded-xl border border-blue-500/40 bg-blue-50/70 dark:bg-blue-950/25 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-blue-700 dark:text-sky-300">
              <ArrowLeftRight className="w-4 h-4 shrink-0" />
              Compare Quizzes ({selectedCompareQuizzes.length}/2)
            </span>
            {selectedCompareQuizzes.map((qz) => (
              <span
                key={qz.id}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-800 dark:text-slate-100"
              >
                <span className="max-w-[180px] truncate">{qz.title}</span>
                <button
                  type="button"
                  aria-label={`Remove ${qz.title} from comparison`}
                  onClick={() =>
                    setCompareIds((prev) => prev.filter((id) => id !== qz.id))
                  }
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            ))}
            {selectedCompareQuizzes.length === 1 && (
              <span className="text-slate-600 dark:text-slate-400">
                Select 1 more quiz to compare side-by-side
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setCompareIds([]);
                setCompareModalOpen(false);
              }}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors"
            >
              Clear
            </button>
            <button
              type="button"
              disabled={selectedCompareQuizzes.length !== 2}
              onClick={() => setCompareModalOpen(true)}
              className="rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap"
            >
              Compare Quizzes
            </button>
          </div>
        </section>
      )}

      {/* Results Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-10 text-center space-y-2">
          <p className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            No matching assessments found
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Adjust your category or difficulty filters to view available quizzes.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((qz) => (
            <article
              key={qz.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {qz.category} · <span className="capitalize">{qz.difficulty}</span> · {qz.durationMinutes} min
                    {qz.extendedTime ? ' · 1.5x Ext' : ''}
                  </p>
                  <button
                    type="button"
                    aria-label={qz.isFavorited ? `Remove ${qz.title} from favorites` : `Save ${qz.title} to favorites`}
                    onClick={() => toggleFavorite(qz.id)}
                    className={`p-1.5 rounded-lg transition-colors ${
                      qz.isFavorited
                        ? 'text-blue-600 dark:text-sky-400'
                        : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                    }`}
                  >
                    <Bookmark className="w-4 h-4" fill={qz.isFavorited ? 'currentColor' : 'none'} />
                  </button>
                </div>

                <h2 className="mt-2 font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  {qz.title}
                </h2>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 line-clamp-3">
                  {qz.description || 'Structured knowledge assessment.'}
                </p>

                <p className="mt-3 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                  {qz.questionCount ?? 0} questions · Pass {qz.passingScore}% ·{' '}
                  {qz.attemptCount ?? 0} {(qz.attemptCount ?? 0) === 1 ? 'attempt' : 'attempts'}
                  {qz.avgRating ? ` · ${qz.avgRating}/5 (${qz.ratingCount})` : ''}
                </p>

                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-2 py-0.5 font-mono-tabular text-slate-600 dark:text-slate-300">
                    <Gauge className="w-3 h-3 text-amber-500" />
                    User Difficulty:{' '}
                    {qz.avgPerceivedDifficulty
                      ? `${qz.avgPerceivedDifficulty}/5 (${qz.perceivedDifficultyCount})`
                      : 'Unrated'}
                  </span>
                </div>

                {qz.creatorName && (
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-500">
                    By {qz.creatorName}
                  </p>
                )}
              </div>

              <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <button
                      type="button"
                      aria-label={`Rate ${qz.title}`}
                      onClick={() => (user ? setReviewQuizId(qz.id) : onRequireAuth())}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 px-2 py-1 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Star className="w-3.5 h-3.5" />
                      Rate
                    </button>
                    <button
                      type="button"
                      aria-label={`Rate difficulty of ${qz.title}`}
                      onClick={() => (user ? setDifficultyModalQuiz(qz) : onRequireAuth())}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 px-2 py-1 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Gauge className="w-3.5 h-3.5" />
                      Difficulty
                    </button>
                    <button
                      type="button"
                      aria-label={`Peer reviews for ${qz.title}`}
                      onClick={() => void openDetailsModal(qz)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 px-2 py-1 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      Reviews
                    </button>
                    <button
                      type="button"
                      aria-pressed={compareIds.includes(qz.id)}
                      aria-label={
                        compareIds.includes(qz.id)
                          ? `Remove ${qz.title} from comparison`
                          : `Compare ${qz.title}`
                      }
                      onClick={() =>
                        setCompareIds((prev) => toggleCompareQuizSelection(prev, qz.id))
                      }
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs transition-colors ${
                        compareIds.includes(qz.id)
                          ? 'border-blue-600 bg-blue-600 text-white font-semibold'
                          : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                      {compareIds.includes(qz.id) ? 'Selected' : 'Compare'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Report ${qz.title}`}
                      onClick={() => (user ? setReportQuizId(qz.id) : onRequireAuth())}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 px-2 py-1 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Flag className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onStartQuiz(qz.id)}
                  className="w-full rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap"
                >
                  Start Assessment
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* User-Rated Perceived Difficulty Modal */}
      {difficultyModalQuiz && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
          <form
            onSubmit={submitPerceivedDifficulty}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1424] p-6 space-y-4"
          >
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Rate Perceived Difficulty
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Official tag for <strong>{difficultyModalQuiz.title}</strong>:{' '}
              <span className="capitalize font-semibold">{difficultyModalQuiz.difficulty}</span>. How challenging did it feel (1 = Very Easy, 5 = Extremely Challenging)?
            </p>
            <div className="flex items-center gap-2">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  aria-label={`${star} star difficulty`}
                  onClick={() => setPerceivedDifficulty(star)}
                  className={`flex-1 py-2 rounded-lg border text-xs font-semibold transition-colors ${
                    perceivedDifficulty >= star
                      ? 'border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                      : 'border-slate-300 dark:border-slate-700 text-slate-500'
                  }`}
                >
                  ★ {star}
                </button>
              ))}
            </div>
            <div>
              <label htmlFor="diff-comment" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Optional Note
              </label>
              <input
                id="diff-comment"
                type="text"
                value={difficultyComment}
                onChange={(e) => setDifficultyComment(e.target.value)}
                placeholder="e.g., Tricky math derivations compared to standard..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDifficultyModalQuiz(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white">
                Save Difficulty Rating
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Quiz Details & Peer Reviews Modal */}
      {detailsQuiz && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
          <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1424] p-6 space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {detailsQuiz.category} · <span className="capitalize">{detailsQuiz.difficulty}</span> ·{' '}
                  {detailsQuiz.durationMinutes} min
                </p>
                <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
                  {detailsQuiz.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailsQuiz(null)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs"
              >
                Close
              </button>
            </div>

            <p className="text-sm text-slate-600 dark:text-slate-300">{detailsQuiz.description}</p>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  const id = detailsQuiz.id;
                  setDetailsQuiz(null);
                  onStartQuiz(id, { shuffleQuestions: false, expertMode: false });
                }}
                className="rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
              >
                Start Standard Mode
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = detailsQuiz.id;
                  setDetailsQuiz(null);
                  onStartQuiz(id, { shuffleQuestions: true, expertMode: true });
                }}
                className="rounded-lg border border-amber-500/60 bg-amber-500/10 hover:bg-amber-500/20 px-4 py-2 text-xs font-semibold text-amber-700 dark:text-amber-300"
              >
                Launch Expert Mode (1.5x XP)
              </button>
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Peer Reviews ({peerReviews.length})
              </h4>
              {peerLoading ? (
                <p className="text-xs text-slate-500">Loading peer reviews...</p>
              ) : peerReviews.length === 0 ? (
                <p className="text-xs text-slate-500">No peer reviews yet. Be the first educator or learner to review question clarity and accuracy.</p>
              ) : (
                <div className="space-y-2.5 max-h-52 overflow-y-auto">
                  {peerReviews.map((pr) => (
                    <div key={pr.id} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-3 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{pr.reviewerName}</span>
                        <span className="font-mono-tabular text-slate-500">
                          Overall {pr.rating}/5 · Clarity {pr.clarityScore}/5 · Accuracy {pr.accuracyScore}/5
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300">{pr.feedback}</p>
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={handleSubmitPeerReview} className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50 dark:bg-slate-900/50">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">Submit Peer Review</p>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <label className="space-y-1">
                    <span className="text-slate-500">Overall (1-5)</span>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={peerRating}
                      onChange={(e) => setPeerRating(Number(e.target.value))}
                      className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-500">Clarity (1-5)</span>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={peerClarity}
                      onChange={(e) => setPeerClarity(Number(e.target.value))}
                      className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-500">Accuracy (1-5)</span>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={peerAccuracy}
                      onChange={(e) => setPeerAccuracy(Number(e.target.value))}
                      className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
                    />
                  </label>
                </div>
                <textarea
                  rows={2}
                  minLength={10}
                  required
                  value={peerFeedback}
                  onChange={(e) => setPeerFeedback(e.target.value)}
                  placeholder="Provide structured feedback on question accuracy, distractors, or explanations..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Publish Peer Review
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Review Modal */}
      {reviewQuizId && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
          <form onSubmit={submitReview} className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1424] p-6 space-y-4">
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">Rate Assessment</h3>
            <div>
              <label htmlFor="rating-select" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Rating (1 to 5)
              </label>
              <select
                id="rating-select"
                value={rating}
                onChange={(e) => setRating(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
              >
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>{n} / 5</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="rating-comment" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Feedback
              </label>
              <textarea
                id="rating-comment"
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Share clarity or difficulty notes..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReviewQuizId(null)} className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white">
                Submit Review
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Report Modal */}
      {reportQuizId && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
          <form onSubmit={submitReport} className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1424] p-6 space-y-4">
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">Report Content Issue</h3>
            <div>
              <label htmlFor="report-reason" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Reason
              </label>
              <textarea
                id="report-reason"
                required
                minLength={5}
                rows={3}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="Describe inaccurate answer keys or inappropriate content..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReportQuizId(null)} className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 text-white">
                Submit Report
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Side-by-Side Compare Quizzes Modal */}
      <QuizCompareModal
        quizzes={comparePair}
        onClose={() => setCompareModalOpen(false)}
        onStartQuiz={(quizId) => onStartQuiz(quizId)}
        onSwapOrder={() =>
          setCompareIds((prev) => (prev.length === 2 ? [prev[1], prev[0]] : prev))
        }
      />
    </div>
  );
}
