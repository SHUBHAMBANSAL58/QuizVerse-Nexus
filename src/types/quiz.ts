export type UserRole = 'student' | 'creator' | 'instructor' | 'organization' | 'admin';

export type QuestionType =
  | 'multiple_choice'
  | 'multiple_select'
  | 'true_false'
  | 'fill_blank'
  | 'short_answer'
  | 'long_answer'
  | 'numeric'
  | 'matching'
  | 'ordering'
  | 'image_based'
  | 'audio_based'
  | 'video_based'
  | 'formula'
  | 'code_output'
  | 'scenario';

export type DifficultyLevel = 'beginner' | 'intermediate' | 'advanced';

export type ResultVisibility = 'immediate_with_answers' | 'score_only' | 'after_review';

export type QuizVisibility = 'public' | 'private' | 'classroom';

export type BloomCognitiveLevel =
  | 'remember'
  | 'understand'
  | 'apply'
  | 'analyze'
  | 'evaluate'
  | 'create';

export interface QuestionGenomeMetadata {
  cognitiveLevel: BloomCognitiveLevel;
  difficultyLevel: DifficultyLevel;
  learningObjectiveAlignment: string;
  sourceOrigin: string;
  topic: string;
  tags: string[];
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  xp: number;
  streakDays: number;
  locale: string;
  timezone: string;
  preferredExplanationStyle?: ExplanationStyle;
  createdAt: string;
}

export interface MatchingPair {
  prompt: string;
  match: string;
}

export interface QuestionOption {
  id: string;
  text: string;
}

export interface QuestionRecord {
  id: string;
  quizId: string | null;
  creatorId: string;
  type: QuestionType;
  title: string;
  description: string;
  options: QuestionOption[];
  matchingPairs?: MatchingPair[];
  correctAnswer?: unknown;
  explanation?: string;
  difficulty: DifficultyLevel;
  topic: string;
  subtopic: string;
  marks: number;
  negativeMarks: number;
  partialCredit: boolean;
  timeLimitSec: number | null;
  mediaUrl: string;
  mediaType: 'image' | 'audio' | 'video' | '';
  tags: string[];
  learningObjective: string;
  cognitiveLevel?: BloomCognitiveLevel;
  sourceOrigin?: string;
  questionGenome?: QuestionGenomeMetadata;
  inQuestionBank: boolean;
  isAiDraft: boolean;
  aiSourceRef: string;
  version: number;
  position: number;
}

export interface QuizResource {
  title: string;
  type: 'pdf' | 'study_guide' | 'formula_sheet' | 'video' | 'link';
  url: string;
  notes: string;
}

export interface QuizRecord {
  id: string;
  creatorId: string;
  creatorName?: string;
  orgId: string | null;
  title: string;
  description: string;
  category: string;
  difficulty: DifficultyLevel;
  instructions: string;
  durationMinutes: number;
  passingScore: number;
  maxAttempts: number;
  isPublished: boolean;
  visibility: QuizVisibility;
  randomizeQuestions: boolean;
  randomizeOptions: boolean;
  extendedTime?: boolean;
  negativeMarking: boolean;
  partialCredit: boolean;
  resultVisibility: ResultVisibility;
  availableFrom: string | null;
  availableUntil: string | null;
  tags: string[];
  resources: QuizResource[];
  moderationStatus: 'approved' | 'flagged' | 'removed';
  questionCount?: number;
  attemptCount?: number;
  avgScore?: number | null;
  avgRating?: number | null;
  ratingCount?: number;
  avgPerceivedDifficulty?: number | null;
  perceivedDifficultyCount?: number;
  isFavorited?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SubmittedResponseMap {
  [questionId: string]: unknown;
}

export type ConfidenceLevel = 'low' | 'medium' | 'high';

export type ConfidenceMap = Record<string, ConfidenceLevel>;

export interface ConfidenceCalibrationSummary {
  answeredWithConfidenceCount: number;
  highConfidenceCount: number;
  highConfidenceAccuracyPct: number | null;
  mediumConfidenceCount: number;
  mediumConfidenceAccuracyPct: number | null;
  lowConfidenceCount: number;
  lowConfidenceAccuracyPct: number | null;
  overconfidentMissCount: number;
  underconfidentHitCount: number;
  calibrationScore: number;
  summary: string;
}

export interface QuestionEvaluation {
  questionId: string;
  isAnswered: boolean;
  isCorrect: boolean;
  isPartial: boolean;
  earnedMarks: number;
  maxMarks: number;
  topic: string;
  difficulty: DifficultyLevel;
}

export interface TopicBreakdown {
  topic: string;
  earnedMarks: number;
  totalMarks: number;
  correctCount: number;
  questionCount: number;
  accuracyPct: number;
}

export interface DifficultyBreakdown {
  difficulty: DifficultyLevel;
  earnedMarks: number;
  totalMarks: number;
  correctCount: number;
  questionCount: number;
  accuracyPct: number;
}

export interface AttemptAnalysis {
  totalMarks: number;
  earnedMarks: number;
  percentage: number;
  passed: boolean;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  gradeLabel: string;
  evaluations: QuestionEvaluation[];
  topicBreakdown: TopicBreakdown[];
  difficultyBreakdown: DifficultyBreakdown[];
  recommendations: string[];
  confidenceCalibration?: ConfidenceCalibrationSummary | null;
}

export interface AttemptSummary {
  id: string;
  quizId: string;
  quizTitle: string;
  category: string;
  status: 'in_progress' | 'submitted' | 'expired';
  startedAt: string;
  expiresAt: string;
  submittedAt: string | null;
  timeTakenSec: number;
  totalMarks: number;
  earnedMarks: number;
  percentage: number;
  passed: boolean;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  expertMode?: boolean;
  confidenceMap?: ConfidenceMap;
  analysis?: AttemptAnalysis | null;
  certificateCode?: string | null;
}

export interface CertificateRecord {
  id: string;
  certCode: string;
  attemptId: string;
  userId: string;
  quizId: string;
  recipientName: string;
  quizTitle: string;
  category?: string;
  scorePct: number;
  issuedAt: string;
}

export interface AchievementRecord {
  id: string;
  badgeKey: string;
  title: string;
  description: string;
  awardedAt: string;
}

export interface AiDraftValidation {
  valid: boolean;
  warnings: string[];
  isDuplicate: boolean;
}

export type ArenaRoomMode = 'arena' | 'study_room' | 'duel';

export interface WhiteboardPoint {
  x: number;
  y: number;
}

export interface WhiteboardStroke {
  id: string;
  authorId: string;
  authorName: string;
  color: string;
  width: number;
  points: WhiteboardPoint[];
}

export interface ArenaParticipant {
  userId: string;
  name: string;
  score: number;
  streak: number;
  correctCount: number;
  answeredCount: number;
  connected: boolean;
}

export type ExplanationStyle =
  | 'beginner'
  | 'simple'
  | 'detailed'
  | 'exam_prep'
  | 'technical'
  | 'example_based';

export interface PublicArenaRoomSummary {
  code: string;
  quizId: string;
  quizTitle: string;
  mode?: ArenaRoomMode;
  status: 'lobby' | 'question' | 'reveal' | 'finished';
  participantCount: number;
  totalQuestions: number;
  createdAt: number;
}

export interface ArenaRoomState {
  code: string;
  quizId: string;
  quizTitle: string;
  hostUserId: string;
  mode?: ArenaRoomMode;
  duelId?: string | null;
  isPublic?: boolean;
  status: 'lobby' | 'question' | 'reveal' | 'finished';
  currentQuestionIndex: number;
  totalQuestions: number;
  questionEndsAt: number | null;
  participants: ArenaParticipant[];
  whiteboardStrokes?: WhiteboardStroke[];
  currentQuestion: {
    id: string;
    title: string;
    description: string;
    type: QuestionType;
    options: QuestionOption[];
    marks: number;
    mediaUrl?: string;
    mediaType?: 'image' | 'audio' | 'video' | '';
  } | null;
  lastReveal?: {
    correctAnswer: unknown;
    explanation: string;
    answeredCount: number;
  } | null;
}

export interface PeerReviewRecord {
  id: string;
  quizId: string;
  reviewerId: string;
  reviewerName: string;
  rating: number;
  clarityScore: number;
  accuracyScore: number;
  feedback: string;
  createdAt: string;
}

export interface CommunityPollOption {
  id: string;
  label: string;
  votes: number;
}

export interface CommunityPoll {
  id: string;
  question: string;
  category: string;
  options: CommunityPollOption[];
  totalVotes: number;
  userVoteOptionId: string | null;
  closesAt: string;
}

export interface WeeklyChallengeRecord {
  id: string;
  title: string;
  description: string;
  target: number;
  progress: number;
  metric: 'attempts' | 'high_scores' | 'duels_or_arena';
  xpReward: number;
  deadlineIso: string;
  completed: boolean;
}

export interface DailyCheckInRecord {
  id: string;
  dateIso: string;
  reflection: string;
  createdAt: string;
}

export interface DuelRecord {
  id: string;
  roomCode: string;
  quizId: string;
  quizTitle: string;
  challengerId: string;
  challengerName: string;
  opponentId: string;
  opponentName: string;
  status: 'pending' | 'active' | 'completed' | 'declined';
  challengerScore: number;
  opponentScore: number;
  winnerId: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface DuelLeaderboardEntry {
  userId: string;
  displayName: string;
  wins: number;
  losses: number;
  draws: number;
  duelPoints: number;
  updatedAt: string;
}

export interface ClassroomSummary {
  id: string;
  instructorId: string;
  instructorName?: string;
  name: string;
  subject: string;
  joinCode: string;
  memberCount: number;
  assignmentCount: number;
  role: 'instructor' | 'student';
  createdAt: string;
}

export interface ClassroomDetail {
  classroom: ClassroomSummary;
  members: Array<{
    userId: string;
    name: string;
    email: string;
    role: 'instructor' | 'student';
    joinedAt: string;
  }>;
  assignments: Array<{
    id: string;
    quizId: string;
    quizTitle: string;
    dueAt: string | null;
    assignedCount: number;
    createdAt: string;
  }>;
}

export interface QuizVersionRecord {
  id: string;
  quizId: string;
  versionNumber: number;
  authorId: string;
  authorName?: string;
  summary: string;
  questionCount: number;
  createdAt: string;
}

export interface TournamentParticipant {
  userId: string;
  displayName: string;
  score: number;
  bestPercentage: number;
  rank: number | null;
  joinedAt: string;
}

export interface TournamentRecord {
  id: string;
  creatorId: string;
  creatorName?: string;
  quizId: string;
  quizTitle: string;
  title: string;
  description: string;
  startsAt: string;
  status: 'upcoming' | 'live' | 'completed';
  maxParticipants: number;
  participantCount: number;
  joined?: boolean;
  roomCode: string | null;
  createdAt: string;
}


