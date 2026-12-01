import {
  Award,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Download,
  ExternalLink,
  Flame,
  Share2,
  Sparkles,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ACHIEVEMENT_MILESTONES,
  buildEarnedBadgeGallery,
  sortAndFilterEarnedBadges,
  type BadgeRarity,
  type BadgeSortKey,
  type EarnedBadgeShowcaseItem,
} from '../lib/achievementsCatalog';
import type { AchievementRecord, User } from '../types/quiz';
import { buildBadgeShareText, renderAchievementSnapshotDataUrl } from '../utils/shareBadge';
import { playChime } from '../utils/soundEffects';

interface AchievementsShowcaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  earnedRecords: AchievementRecord[];
  reducedMotion?: boolean;
  onRequireAuth?: () => void;
  onNavigateExplore?: () => void;
  onNavigateIntelligence?: () => void;
}

type ShowcaseCategoryFilter = 'all' | EarnedBadgeShowcaseItem['category'];
type ShowcaseRarityFilter = 'all' | BadgeRarity;

const RARITY_TEXT_COLOR: Record<BadgeRarity, string> = {
  common: 'text-sky-600 dark:text-sky-400',
  rare: 'text-emerald-600 dark:text-emerald-400',
  epic: 'text-violet-600 dark:text-violet-400',
  legendary: 'text-amber-600 dark:text-amber-400',
};

function BadgeEmblem({ badgeKey }: { badgeKey: string }) {
  const cls = 'w-5 h-5 text-amber-500';
  switch (badgeKey) {
    case 'perfect_score':
      return <Trophy className={cls} />;
    case 'consistent_learner':
    case 'seven_day_streak':
      return <Flame className={cls} />;
    case 'high_mastery':
      return <Sparkles className={cls} />;
    case 'speed_master':
      return <Zap className={cls} />;
    case 'quiz_creator':
      return <Compass className={cls} />;
    default:
      return <Award className={cls} />;
  }
}

export function AchievementsShowcaseModal({
  isOpen,
  onClose,
  user,
  earnedRecords,
  reducedMotion = false,
  onRequireAuth,
  onNavigateExplore,
  onNavigateIntelligence,
}: AchievementsShowcaseModalProps) {
  const [categoryFilter, setCategoryFilter] = useState<ShowcaseCategoryFilter>('all');
  const [rarityFilter, setRarityFilter] = useState<ShowcaseRarityFilter>('all');
  const [sortBy, setSortBy] = useState<BadgeSortKey>('date');
  const [hoveredBadgeKey, setHoveredBadgeKey] = useState<string | null>(null);
  const [pinnedBadgeKey, setPinnedBadgeKey] = useState<string | null>(null);

  const [shareTarget, setShareTarget] = useState<EarnedBadgeShowcaseItem | null>(null);
  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(null);
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  const [snapshotError, setSnapshotError] = useState('');
  const [copiedCaption, setCopiedCaption] = useState(false);
  const chimePlayedOnOpenRef = useRef(false);
  const sharePreviewRef = useRef<HTMLElement | null>(null);

  const gallery = useMemo(() => buildEarnedBadgeGallery(earnedRecords), [earnedRecords]);

  useEffect(() => {
    if (!isOpen) {
      chimePlayedOnOpenRef.current = false;
      setHoveredBadgeKey(null);
      setPinnedBadgeKey(null);
      setShareTarget(null);
      setSnapshotUrl(null);
      setSnapshotError('');
      setCopiedCaption(false);
      return;
    }
    if (user && gallery.length > 0 && !chimePlayedOnOpenRef.current) {
      chimePlayedOnOpenRef.current = true;
      playChime('achievement');
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, user, gallery.length]);

  const visibleBadges = useMemo(
    () =>
      sortAndFilterEarnedBadges(gallery, {
        category: categoryFilter,
        rarity: rarityFilter,
        sortBy,
      }),
    [gallery, categoryFilter, rarityFilter, sortBy],
  );

  const shareMeta = useMemo(
    () => (shareTarget ? buildBadgeShareText(shareTarget, user?.name) : null),
    [shareTarget, user?.name],
  );

  const handleOpenShare = async (badge: EarnedBadgeShowcaseItem) => {
    setShareTarget(badge);
    setSnapshotUrl(null);
    setSnapshotError('');
    setCopiedCaption(false);
    setSnapshotLoading(true);
    window.requestAnimationFrame(() => {
      sharePreviewRef.current?.scrollIntoView({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'nearest',
      });
    });
    try {
      const dataUrl = await renderAchievementSnapshotDataUrl({
        badge,
        recipientName: user?.name || 'QuizVerse Scholar',
      });
      setSnapshotUrl(dataUrl);
    } catch (err) {
      setSnapshotError(
        err instanceof Error ? err.message : 'Unable to render social share snapshot.',
      );
    } finally {
      setSnapshotLoading(false);
    }
  };

  const handleCopyCaption = async () => {
    if (!shareMeta) return;
    try {
      await navigator.clipboard.writeText(shareMeta.caption);
      setCopiedCaption(true);
      window.setTimeout(() => setCopiedCaption(false), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="achievements-showcase-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.18 }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="achievements-showcase-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            key="achievements-showcase-panel"
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-5xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1424] p-6 shadow-2xl space-y-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2
                    id="achievements-showcase-title"
                    className="font-display text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2"
                  >
                    <Trophy className="w-5 h-5 text-amber-500" />
                    Achievements Showcase
                  </h2>
                  <span className="font-mono-tabular text-xs font-semibold text-blue-600 dark:text-sky-400">
                    {gallery.length} / {ACHIEVEMENT_MILESTONES.length} Earned
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Filter or sort your earned badges by rarity, acquisition date, or category, inspect how each was achieved, or share a social snapshot.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close Achievements Showcase"
                onClick={onClose}
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!user ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-8 text-center space-y-4">
                <Trophy className="w-8 h-8 text-amber-500 mx-auto" />
                <div className="space-y-1.5 max-w-md mx-auto">
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    Sign in to unlock and showcase badges
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Complete verified quizzes, sustain multi-day learning streaks, or author assessments in Studio to earn persistent badges.
                  </p>
                </div>
                {onRequireAuth && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onRequireAuth();
                    }}
                    className="rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition-colors"
                  >
                    Sign In to Track Badges
                  </button>
                )}
              </div>
            ) : gallery.length === 0 ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-8 text-center space-y-4">
                <Award className="w-8 h-8 text-slate-400 mx-auto" />
                <div className="space-y-1.5 max-w-md mx-auto">
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    No earned badges yet
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Submit your first assessment to earn the First Assessment Complete badge and unlock your showcase gallery.
                  </p>
                </div>
                {onNavigateExplore && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigateExplore();
                    }}
                    className="rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition-colors"
                  >
                    Explore Assessments
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-5">
                {/* Filter & Sort Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div
                    role="group"
                    aria-label="Filter earned badges by category"
                    className="inline-flex flex-wrap gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 p-1"
                  >
                    {(
                      [
                        { id: 'all', label: 'All Earned' },
                        { id: 'mastery', label: 'Mastery' },
                        { id: 'consistency', label: 'Consistency' },
                        { id: 'speed', label: 'Speed' },
                        { id: 'creation', label: 'Creation' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        aria-pressed={categoryFilter === tab.id}
                        onClick={() => setCategoryFilter(tab.id)}
                        className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          categoryFilter === tab.id
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 text-xs">
                    <div className="flex items-center gap-1.5">
                      <label htmlFor="badge-rarity-filter" className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        Rarity
                      </label>
                      <select
                        id="badge-rarity-filter"
                        aria-label="Filter earned badges by rarity"
                        value={rarityFilter}
                        onChange={(e) => setRarityFilter(e.target.value as ShowcaseRarityFilter)}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100"
                      >
                        <option value="all">All Rarities</option>
                        <option value="legendary">Legendary</option>
                        <option value="epic">Epic</option>
                        <option value="rare">Rare</option>
                        <option value="common">Common</option>
                      </select>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <label htmlFor="badge-sort-select" className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        Sort by
                      </label>
                      <select
                        id="badge-sort-select"
                        aria-label="Sort earned badges by"
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value as BadgeSortKey)}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100"
                      >
                        <option value="date">Acquisition Date</option>
                        <option value="rarity">Rarity (Highest First)</option>
                        <option value="category">Category (A–Z)</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Social Share Snapshot Preview Panel */}
                {shareTarget && (
                  <section
                    ref={sharePreviewRef}
                    aria-label="Achievement Social Share Snapshot"
                    data-testid="achievement-share-preview"
                    className="rounded-xl border border-blue-500/40 bg-slate-50 dark:bg-slate-900/60 p-4 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Social-Media Snapshot · {shareTarget.title}
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          1200×630 PNG achievement card ready to download or post.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setShareTarget(null);
                          setSnapshotUrl(null);
                        }}
                        className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                      >
                        Close Snapshot
                      </button>
                    </div>

                    {snapshotLoading ? (
                      <div className="h-44 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-200/50 dark:bg-slate-800/50 animate-pulse flex items-center justify-center text-xs text-slate-500">
                        Rendering social snapshot...
                      </div>
                    ) : snapshotError ? (
                      <p className="text-xs text-red-600 dark:text-red-400">{snapshotError}</p>
                    ) : (
                      snapshotUrl && (
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                          <div className="md:col-span-7 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950">
                            <img
                              src={snapshotUrl}
                              alt={`${shareTarget.title} social media badge snapshot`}
                              className="w-full h-auto block"
                            />
                          </div>
                          <div className="md:col-span-5 space-y-3">
                            {shareMeta && (
                              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-3">
                                {shareMeta.caption}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center gap-2">
                              <a
                                href={snapshotUrl}
                                download={`quizverse-badge-${shareTarget.badgeKey}.png`}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-2 text-xs font-semibold text-white transition-colors"
                              >
                                <Download className="w-3.5 h-3.5" />
                                Download PNG
                              </a>
                              <button
                                type="button"
                                onClick={() => void handleCopyCaption()}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                {copiedCaption ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                                    Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    Copy Caption
                                  </>
                                )}
                              </button>
                            </div>
                            {shareMeta && (
                              <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                                <a
                                  href={shareMeta.xUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-sky-400 hover:underline"
                                >
                                  Share on X
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                                <a
                                  href={shareMeta.linkedInUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-sky-400 hover:underline"
                                >
                                  Share on LinkedIn
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              </div>
                            )}
                          </div>
                        </div>
                      )
                    )}
                  </section>
                )}

                {visibleBadges.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-6 text-center space-y-3 text-xs text-slate-500">
                    <p>No earned badges match the selected category and rarity filters.</p>
                    <button
                      type="button"
                      onClick={() => {
                        setCategoryFilter('all');
                        setRarityFilter('all');
                      }}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                      Reset Filters
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {visibleBadges.map((badge) => {
                      const isHovered = hoveredBadgeKey === badge.badgeKey;
                      const isPinned = pinnedBadgeKey === badge.badgeKey;
                      const isInspected = isHovered || isPinned;
                      return (
                        <motion.div
                          key={badge.badgeKey}
                          onMouseEnter={() => setHoveredBadgeKey(badge.badgeKey)}
                          onMouseLeave={() =>
                            setHoveredBadgeKey((curr) => (curr === badge.badgeKey ? null : curr))
                          }
                          whileHover={reducedMotion ? undefined : { y: -4, scale: 1.015 }}
                          transition={{ duration: reducedMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
                          data-testid={`earned-badge-card-${badge.badgeKey}`}
                          className={`group rounded-xl border p-4 flex flex-col justify-between gap-3 transition-colors ${
                            isInspected
                              ? 'border-amber-500/70 bg-amber-50/70 dark:bg-amber-950/25 shadow-lg'
                              : 'border-amber-500/35 bg-amber-50/30 dark:bg-amber-950/10 hover:border-amber-500/60'
                          }`}
                        >
                          <div className="space-y-3 w-full">
                            <div className="flex items-start justify-between gap-2">
                              <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-amber-500/40 bg-amber-500/10 shrink-0">
                                <BadgeEmblem badgeKey={badge.badgeKey} />
                              </span>

                              <div className="flex items-center gap-2">
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Earned
                                </span>
                                <button
                                  type="button"
                                  aria-label={`Share ${badge.title} badge`}
                                  title={`Share ${badge.title}`}
                                  onClick={() => void handleOpenShare(badge)}
                                  className="inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-900/80 text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-sky-400 hover:border-blue-500/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                                >
                                  <Share2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>

                            <div>
                              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                                {badge.title}
                              </h3>
                              <p className="mt-0.5 text-[11px] capitalize text-slate-500 dark:text-slate-400 font-mono-tabular">
                                <span className={`font-semibold ${RARITY_TEXT_COLOR[badge.rarity]}`}>
                                  {badge.rarity}
                                </span>
                                {' · '}
                                {badge.category}
                                {badge.awardedAt
                                  ? ` · ${new Date(badge.awardedAt).toLocaleDateString()}`
                                  : ''}
                              </p>
                            </div>
                          </div>

                          <div className="w-full pt-2.5 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2">
                            <AnimatePresence mode="wait" initial={false}>
                              {isInspected ? (
                                <motion.div
                                  key="how-achieved"
                                  initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -3 }}
                                  transition={{ duration: reducedMotion ? 0 : 0.16 }}
                                  className="space-y-1"
                                >
                                  <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                                    How this badge was achieved
                                  </p>
                                  <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                                    {badge.howAchieved}
                                  </p>
                                </motion.div>
                              ) : (
                                <motion.div
                                  key="criteria-summary"
                                  initial={{ opacity: 0 }}
                                  animate={{ opacity: 1 }}
                                  exit={{ opacity: 0 }}
                                  transition={{ duration: reducedMotion ? 0 : 0.14 }}
                                  className="text-[11px] text-slate-600 dark:text-slate-400 truncate"
                                >
                                  {badge.criteriaLabel}
                                </motion.div>
                              )}
                            </AnimatePresence>

                            <button
                              type="button"
                              aria-expanded={isInspected}
                              onClick={() => {
                                if (isPinned) {
                                  setPinnedBadgeKey(null);
                                  setHoveredBadgeKey((curr) => (curr === badge.badgeKey ? null : curr));
                                } else {
                                  setPinnedBadgeKey(badge.badgeKey);
                                }
                              }}
                              className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded"
                            >
                              {isPinned
                                ? 'Hide pinned details'
                                : isHovered
                                  ? 'Pin details →'
                                  : 'How achieved →'}
                            </button>
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
              {onNavigateIntelligence ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateIntelligence();
                  }}
                  className="text-xs font-semibold text-blue-600 dark:text-sky-400 hover:underline"
                >
                  View all locked &amp; in-progress milestones in Intelligence Hub →
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                Close
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
