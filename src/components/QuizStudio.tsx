import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { ArrowDown, ArrowUp, BarChart3, Bookmark, Copy, Database, History, MessageSquare, Pencil, Plus, RotateCcw, ShieldCheck, Sparkles, Star, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  auth,
  deleteQuizDraftFromFirestore,
  saveQuizDraftToFirestore,
  subscribeUserQuizDrafts,
  submitPeerReviewToFirestore,
  type CloudQuizDraft,
} from '../lib/firebase';
import { BLOOM_COGNITIVE_LEVELS, findSimilarQuestions } from '../lib/questionGenome';
import type { ComposedBlueprintResult } from '../lib/assessmentComposer';
import { apiFetch } from '../utils/api';
import { PsychometricQualityPanel } from './PsychometricQualityPanel';
import { NexusAgentOrchestrator } from './NexusAgentOrchestrator';
import { StudioAiCouncilAndMultimodal } from './StudioAiCouncilAndMultimodal';
import type {
  AiDraftValidation,
  BloomCognitiveLevel,
  DifficultyLevel,
  PeerReviewRecord,
  QuestionOption,
  QuestionRecord,
  QuestionType,
  QuizRecord,
  QuizVersionRecord,
  QuizVisibility,
  ResultVisibility,
  User,
} from '../types/quiz';

interface QuizStudioProps {
  user: User | null;
  onRequireAuth: () => void;
  onQuizCatalogChanged: () => void;
}

interface AiDraftItem {
  id: string;
  type: QuestionType;
  title: string;
  description: string;
  options: QuestionOption[];
  correctAnswer: unknown;
  explanation: string;
  difficulty: DifficultyLevel;
  topic: string;
  subtopic: string;
  marks: number;
  learningObjective: string;
  aiSourceRef: string;
  validation: AiDraftValidation;
}

const QUESTION_TYPES: Array<{ value: QuestionType; label: string }> = [
  { value: 'multiple_choice', label: 'Multiple Choice' },
  { value: 'multiple_select', label: 'Multiple Select' },
  { value: 'true_false', label: 'True / False' },
  { value: 'fill_blank', label: 'Fill in the Blank' },
  { value: 'short_answer', label: 'Short Answer' },
  { value: 'long_answer', label: 'Long Answer' },
  { value: 'numeric', label: 'Numeric Answer' },
  { value: 'matching', label: 'Matching Pairs' },
  { value: 'ordering', label: 'Ordering / Sequence' },
  { value: 'formula', label: 'Formula / Math' },
  { value: 'code_output', label: 'Code Output' },
  { value: 'image_based', label: 'Image-Based' },
  { value: 'audio_based', label: 'Audio-Based' },
  { value: 'video_based', label: 'Video-Based' },
  { value: 'scenario', label: 'Scenario-Based' },
];

export function QuizStudio({ user, onRequireAuth, onQuizCatalogChanged }: QuizStudioProps) {
  const [myQuizzes, setMyQuizzes] = useState<QuizRecord[]>([]);
  const [selectedQuizId, setSelectedQuizId] = useState<string | null>(null);
  const [questions, setQuestions] = useState<QuestionRecord[]>([]);
  const [bankQuestions, setBankQuestions] = useState<QuestionRecord[]>([]);
  const [studioTab, setStudioTab] = useState<'editor' | 'ai' | 'bank' | 'blueprint' | 'quality' | 'reviews' | 'versions'>('editor');
  const [versions, setVersions] = useState<QuizVersionRecord[]>([]);
  const [versionSummary, setVersionSummary] = useState('');
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [rewriteLoading, setRewriteLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Cloud drafts & Peer reviews state
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(auth.currentUser);
  const [cloudDrafts, setCloudDrafts] = useState<CloudQuizDraft[]>([]);
  const [activeCloudDraftId, setActiveCloudDraftId] = useState<string | null>(null);
  const [peerReviews, setPeerReviews] = useState<PeerReviewRecord[]>([]);
  const [prRating, setPrRating] = useState(5);
  const [prClarity, setPrClarity] = useState(5);
  const [prAccuracy, setPrAccuracy] = useState(5);
  const [prFeedback, setPrFeedback] = useState('');
  const [prSubmitting, setPrSubmitting] = useState(false);

  // Quiz form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Computer Science');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('intermediate');
  const [instructions, setInstructions] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(15);
  const [passingScore, setPassingScore] = useState(60);
  const [maxAttempts, setMaxAttempts] = useState(0);
  const [visibility, setVisibility] = useState<QuizVisibility>('public');
  const [resultVisibility, setResultVisibility] = useState<ResultVisibility>('immediate_with_answers');
  const [randomizeQuestions, setRandomizeQuestions] = useState(false);
  const [randomizeOptions, setRandomizeOptions] = useState(false);
  const [extendedTime, setExtendedTime] = useState(false);
  const [negativeMarking, setNegativeMarking] = useState(false);
  const [partialCredit, setPartialCredit] = useState(false);
  const [isPublished, setIsPublished] = useState(false);

  // New Question form state
  const [qType, setQType] = useState<QuestionType>('multiple_choice');
  const [qTitle, setQTitle] = useState('');
  const [qTopic, setQTopic] = useState('Core Concepts');
  const [qDifficulty, setQDifficulty] = useState<DifficultyLevel>('intermediate');
  const [qMarks, setQMarks] = useState(2);
  const [qNegMarks, setQNegMarks] = useState(0);
  const [qExplanation, setQExplanation] = useState('');
  const [qMediaUrl, setQMediaUrl] = useState('');
  const [qOptions, setQOptions] = useState<QuestionOption[]>([
    { id: 'a', text: '' },
    { id: 'b', text: '' },
    { id: 'c', text: '' },
    { id: 'd', text: '' },
  ]);
  const [qCorrectSingle, setQCorrectSingle] = useState('a');
  const [qCorrectMulti, setQCorrectMulti] = useState<string[]>(['a']);
  const [qCorrectText, setQCorrectText] = useState('');
  const [qNumericVal, setQNumericVal] = useState('0');
  const [qNumericTol, setQNumericTol] = useState('0.01');
  const [qSaveToBank, setQSaveToBank] = useState(true);
  const [qCognitiveLevel, setQCognitiveLevel] = useState<BloomCognitiveLevel>('apply');
  const [qSourceOrigin, setQSourceOrigin] = useState('manual');
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [confirmDeleteQuiz, setConfirmDeleteQuiz] = useState(false);
  const [auditLoading, setAuditLoading] = useState(false);
  const [prePublishAudit, setPrePublishAudit] = useState<{
    report: {
      quizTitle: string;
      publishReady: boolean;
      questionCount: number;
      sampleSizeAttempts: number;
      statisticalValidityScore: number;
      distractorQualityScore: number;
      estimatedDiscrimination: number;
      kr20Reliability: number | null;
      aiAdvisorySummary?: string;
      itemFindings: Array<{
        questionId: string;
        title: string;
        cognitiveLevel: string;
        distractorScore: number;
        estimatedDiscrimination: number;
        status: 'healthy' | 'warning' | 'critical';
        issues: string[];
      }>;
      recommendations: string[];
    };
    model: string;
    latencyMs: number;
  } | null>(null);

  // AI Question Generator state
  const [aiTopic, setAiTopic] = useState('');
  const [aiSourceText, setAiSourceText] = useState('');
  const [aiDifficulty, setAiDifficulty] = useState<DifficultyLevel>('intermediate');
  const [aiCount, setAiCount] = useState(4);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiDrafts, setAiDrafts] = useState<AiDraftItem[]>([]);
  const [aiAudits, setAiAudits] = useState<Record<string, {
    verified: boolean;
    aiAgreement: string;
    deterministicMath: { expression: string; result: number } | null;
    notes: string;
  }>>({});
  const [verifyingDraftId, setVerifyingDraftId] = useState<string | null>(null);
  const [genomeQuery, setGenomeQuery] = useState('');

  // Blueprint Composer state
  const [bpTotalQuestions, setBpTotalQuestions] = useState(6);
  const [bpDurationBudget, setBpDurationBudget] = useState(15);
  const [bpDiffBeginner, setBpDiffBeginner] = useState(2);
  const [bpDiffIntermediate, setBpDiffIntermediate] = useState(2);
  const [bpDiffAdvanced, setBpDiffAdvanced] = useState(2);
  const [bpCogUnderstand, setBpCogUnderstand] = useState(2);
  const [bpCogApply, setBpCogApply] = useState(2);
  const [bpCogAnalyze, setBpCogAnalyze] = useState(2);
  const [bpTopicQuotasText, setBpTopicQuotasText] = useState('');
  const [bpLoading, setBpLoading] = useState(false);
  const [bpResult, setBpResult] = useState<
    (ComposedBlueprintResult & { poolSize: number; appliedCount?: number; appliedToQuizId?: string | null }) | null
  >(null);

  const loadMyQuizzes = useCallback(async () => {
    if (!user) return;
    try {
      const res = await apiFetch<{ quizzes: QuizRecord[] }>('/api/quizzes?mine=1');
      setMyQuizzes(res.quizzes);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load your quizzes.');
    }
  }, [user]);

  const loadQuizDetail = useCallback(async (id: string) => {
    try {
      const res = await apiFetch<{ quiz: QuizRecord; questions: QuestionRecord[] }>(`/api/quizzes/${id}`);
      const qz = res.quiz;
      setSelectedQuizId(qz.id);
      setTitle(qz.title);
      setDescription(qz.description);
      setCategory(qz.category);
      setDifficulty(qz.difficulty);
      setInstructions(qz.instructions);
      setDurationMinutes(qz.durationMinutes);
      setPassingScore(qz.passingScore);
      setMaxAttempts(qz.maxAttempts);
      setVisibility(qz.visibility);
      setResultVisibility(qz.resultVisibility);
      setRandomizeQuestions(qz.randomizeQuestions);
      setRandomizeOptions(qz.randomizeOptions);
      setExtendedTime(Boolean(qz.extendedTime));
      setNegativeMarking(qz.negativeMarking);
      setPartialCredit(qz.partialCredit);
      setIsPublished(qz.isPublished);
      setQuestions(res.questions);
      setPrePublishAudit(null);
      try {
        const [pr, vr] = await Promise.all([
          apiFetch<{ peerReviews: PeerReviewRecord[] }>(`/api/quizzes/${id}/peer-reviews`).catch(() => ({ peerReviews: [] })),
          apiFetch<{ versions: QuizVersionRecord[] }>(`/api/quizzes/${id}/versions`).catch(() => ({ versions: [] })),
        ]);
        setPeerReviews(pr.peerReviews || []);
        setVersions(vr.versions || []);
      } catch {
        setPeerReviews([]);
        setVersions([]);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load quiz details.');
    }
  }, []);

  const loadQuestionBank = useCallback(async () => {
    if (!user) return;
    try {
      const res = await apiFetch<{ questions: QuestionRecord[] }>('/api/bank/questions');
      setBankQuestions(res.questions);
    } catch {
      // ignore
    }
  }, [user]);

  useEffect(() => {
    loadMyQuizzes();
    loadQuestionBank();
  }, [loadMyQuizzes, loadQuestionBank]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => setFbUser(u));
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!fbUser) {
      setCloudDrafts([]);
      return;
    }
    const unsub = subscribeUserQuizDrafts(fbUser.uid, setCloudDrafts);
    return () => unsub();
  }, [fbUser]);

  if (!user) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center space-y-4">
        <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-slate-100">
          Quiz Creation Studio
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Sign in or register an account to create assessments, manage your question bank, or generate drafts with Nexus AI.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="rounded-lg bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white"
        >
          Sign In / Register
        </button>
      </div>
    );
  }

  const resetQuestionForm = () => {
    setEditingQuestionId(null);
    setQType('multiple_choice');
    setQTitle('');
    setQTopic('Core Concepts');
    setQDifficulty('intermediate');
    setQMarks(2);
    setQNegMarks(0);
    setQExplanation('');
    setQMediaUrl('');
    setQOptions([
      { id: 'a', text: '' },
      { id: 'b', text: '' },
      { id: 'c', text: '' },
      { id: 'd', text: '' },
    ]);
    setQCorrectSingle('a');
    setQCorrectMulti(['a']);
    setQCorrectText('');
    setQNumericVal('0');
    setQNumericTol('0.01');
    setQSaveToBank(true);
    setQCognitiveLevel('apply');
    setQSourceOrigin('manual');
  };

  const resetToNewQuiz = () => {
    setSelectedQuizId(null);
    setActiveCloudDraftId(null);
    setConfirmDeleteQuiz(false);
    setQuestions([]);
    setPeerReviews([]);
    setTitle('');
    setDescription('');
    setCategory('Computer Science');
    setDifficulty('intermediate');
    setInstructions('');
    setDurationMinutes(15);
    setPassingScore(60);
    setMaxAttempts(0);
    setVisibility('public');
    setResultVisibility('immediate_with_answers');
    setRandomizeQuestions(false);
    setRandomizeOptions(false);
    setExtendedTime(false);
    setNegativeMarking(false);
    setPartialCredit(false);
    setIsPublished(false);
    setVersions([]);
    setVersionSummary('');
    setPrePublishAudit(null);
    resetQuestionForm();
  };

  const handleDeleteQuiz = async () => {
    if (!selectedQuizId) return;
    setErrorMsg('');
    setStatusMsg('');
    try {
      await apiFetch(`/api/quizzes/${selectedQuizId}`, { method: 'DELETE' });
      resetToNewQuiz();
      setStatusMsg('Assessment deleted.');
      await loadMyQuizzes();
      await loadQuestionBank();
      onQuizCatalogChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete assessment.');
    }
  };

  const handleStartEditQuestion = (q: QuestionRecord) => {
    setEditingQuestionId(q.id);
    setQType(q.type);
    setQTitle(q.title);
    setQTopic(q.topic || 'Core Concepts');
    setQDifficulty(q.difficulty || 'intermediate');
    setQMarks(q.marks || 1);
    setQNegMarks(q.negativeMarks || 0);
    setQExplanation(q.explanation || '');
    setQMediaUrl(q.mediaUrl || '');
    setQSaveToBank(Boolean(q.inQuestionBank));
    setQCognitiveLevel((q.questionGenome?.cognitiveLevel || q.cognitiveLevel || 'apply') as BloomCognitiveLevel);
    setQSourceOrigin(q.sourceOrigin || q.questionGenome?.sourceOrigin || 'manual');

    if (q.type === 'true_false') {
      setQCorrectSingle(String(q.correctAnswer) === 'false' ? 'false' : 'true');
    } else if (q.type === 'multiple_select') {
      const opts = q.options.length > 0 ? q.options : [
        { id: 'a', text: '' },
        { id: 'b', text: '' },
        { id: 'c', text: '' },
        { id: 'd', text: '' },
      ];
      setQOptions(opts);
      setQCorrectMulti(Array.isArray(q.correctAnswer) ? (q.correctAnswer as string[]) : []);
    } else if (
      q.type === 'multiple_choice' ||
      q.type === 'image_based' ||
      q.type === 'audio_based' ||
      q.type === 'video_based' ||
      q.type === 'scenario'
    ) {
      const opts = q.options.length > 0 ? q.options : [
        { id: 'a', text: '' },
        { id: 'b', text: '' },
        { id: 'c', text: '' },
        { id: 'd', text: '' },
      ];
      setQOptions(opts);
      setQCorrectSingle(String(q.correctAnswer || opts[0]?.id || 'a'));
    } else if (q.type === 'numeric') {
      const numObj = typeof q.correctAnswer === 'object' && q.correctAnswer !== null
        ? (q.correctAnswer as { value?: number; tolerance?: number })
        : { value: Number(q.correctAnswer || 0), tolerance: 0.01 };
      setQNumericVal(String(numObj.value ?? 0));
      setQNumericTol(String(numObj.tolerance ?? 0.01));
    } else if (q.type === 'ordering') {
      const seq = Array.isArray(q.correctAnswer) ? (q.correctAnswer as string[]) : q.options.map((o) => o.text);
      setQCorrectText(seq.join('\n'));
    } else if (q.type === 'matching') {
      const pairs = q.matchingPairs && q.matchingPairs.length > 0
        ? q.matchingPairs.map((p) => `${p.prompt} -> ${p.match}`)
        : [];
      setQCorrectText(pairs.join('\n'));
    } else {
      const accepted = Array.isArray(q.correctAnswer)
        ? (q.correctAnswer as string[]).join(', ')
        : String(q.correctAnswer || '');
      setQCorrectText(accepted);
    }
  };

  const handleSaveQuiz = async (e: React.FormEvent, publishOverride?: boolean) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    const wantPublish = publishOverride !== undefined ? publishOverride : isPublished;

    const payload = {
      title,
      description,
      category,
      difficulty,
      instructions,
      durationMinutes,
      passingScore,
      maxAttempts,
      visibility,
      resultVisibility,
      randomizeQuestions,
      randomizeOptions,
      extendedTime,
      negativeMarking,
      partialCredit,
      isPublished: wantPublish,
    };

    try {
      if (selectedQuizId) {
        const res = await apiFetch<{ quiz: QuizRecord }>(`/api/quizzes/${selectedQuizId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setIsPublished(res.quiz.isPublished);
        setStatusMsg(wantPublish ? 'Quiz published and live in Explore.' : 'Quiz settings saved.');
      } else {
        const res = await apiFetch<{ quiz: QuizRecord }>('/api/quizzes', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setSelectedQuizId(res.quiz.id);
        setStatusMsg('Quiz draft created. Now add questions below.');
      }
      await loadMyQuizzes();
      onQuizCatalogChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save quiz.');
    }
  };

  const handleSaveCloudDraft = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (!title.trim() || title.trim().length < 3) {
      setErrorMsg('Enter a quiz title (at least 3 characters) before saving a draft.');
      return;
    }
    try {
      const savedCloudId = await saveQuizDraftToFirestore({
        id: activeCloudDraftId || undefined,
        title: title.trim(),
        description,
        instructions,
        category,
        difficulty,
        durationMinutes,
        passingScore,
        extendedTime,
        randomizeQuestions,
        questions,
      });
      if (savedCloudId) {
        setActiveCloudDraftId(savedCloudId);
      }

      if (!selectedQuizId) {
        const res = await apiFetch<{ quiz: QuizRecord }>('/api/quizzes', {
          method: 'POST',
          body: JSON.stringify({
            title: title.trim(),
            description,
            category,
            difficulty,
            instructions,
            durationMinutes,
            passingScore,
            maxAttempts,
            visibility,
            resultVisibility,
            randomizeQuestions,
            randomizeOptions,
            extendedTime,
            negativeMarking,
            partialCredit,
            isPublished: false,
          }),
        });
        setSelectedQuizId(res.quiz.id);
        setIsPublished(false);
        await loadMyQuizzes();
      } else {
        await apiFetch(`/api/quizzes/${selectedQuizId}`, {
          method: 'PUT',
          body: JSON.stringify({
            title: title.trim(),
            description,
            category,
            difficulty,
            instructions,
            durationMinutes,
            passingScore,
            maxAttempts,
            visibility,
            resultVisibility,
            randomizeQuestions,
            randomizeOptions,
            extendedTime,
            negativeMarking,
            partialCredit,
            isPublished: false,
          }),
        });
        setIsPublished(false);
        await loadMyQuizzes();
      }
      setStatusMsg(
        savedCloudId
          ? 'Saved unpublished draft to Cloud Drafts (Firestore) and your Studio workspace.'
          : 'Saved unpublished draft in your Studio workspace.',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save draft.');
    }
  };

  const handleLoadCloudDraft = (draft: CloudQuizDraft) => {
    setSelectedQuizId(null);
    setActiveCloudDraftId(draft.id);
    setTitle(draft.title);
    setDescription(draft.draftPayload.description || '');
    setInstructions(draft.draftPayload.instructions || '');
    setCategory(draft.category);
    setDifficulty(draft.difficulty);
    setDurationMinutes(draft.durationMinutes);
    setPassingScore(draft.passingScore);
    setExtendedTime(draft.extendedTime);
    setRandomizeQuestions(draft.randomizeQuestions);
    setIsPublished(false);
    setStatusMsg(`Loaded cloud draft "${draft.title}". Click "Create Quiz Draft" or "Save as Draft" to persist changes.`);
  };

  const handleSubmitPeerReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedQuizId || !user) return;
    setPrSubmitting(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      await apiFetch(`/api/quizzes/${selectedQuizId}/peer-reviews`, {
        method: 'POST',
        body: JSON.stringify({
          rating: prRating,
          clarityScore: prClarity,
          accuracyScore: prAccuracy,
          feedback: prFeedback,
        }),
      });
      void submitPeerReviewToFirestore({
        quizId: selectedQuizId,
        reviewerName: user.name,
        rating: prRating,
        clarityScore: prClarity,
        accuracyScore: prAccuracy,
        feedback: prFeedback,
      });
      const pr = await apiFetch<{ peerReviews: PeerReviewRecord[] }>(`/api/quizzes/${selectedQuizId}/peer-reviews`);
      setPeerReviews(pr.peerReviews || []);
      setPrFeedback('');
      setStatusMsg('Peer review logged cleanly.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit peer review.');
    } finally {
      setPrSubmitting(false);
    }
  };

  const handleRunPrePublishAudit = async () => {
    if (!selectedQuizId) return;
    setAuditLoading(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await apiFetch<{
        execution: {
          output: NonNullable<typeof prePublishAudit>['report'];
          routing: { selectedModel: string; latencyMs: number };
        };
      }>('/api/ai/orchestrator/execute', {
        method: 'POST',
        body: JSON.stringify({
          agentId: 'assessment_auditor_agent',
          input: { quizId: selectedQuizId },
        }),
      });
      const out = res.execution.output;
      setPrePublishAudit({
        report: out,
        model: res.execution.routing.selectedModel,
        latencyMs: res.execution.routing.latencyMs,
      });
      setStatusMsg(
        `Assessment Auditor finished: Validity ${out.statisticalValidityScore}% · Distractor ${out.distractorQualityScore}% (${
          out.publishReady ? 'Ready to Publish' : 'Review Recommended'
        }).`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Pre-publish Assessment Audit failed.');
    } finally {
      setAuditLoading(false);
    }
  };

  const handleCreateSnapshot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedQuizId) return;
    setVersionsLoading(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await apiFetch<{ version: QuizVersionRecord }>(`/api/quizzes/${selectedQuizId}/versions`, {
        method: 'POST',
        body: JSON.stringify({ summary: versionSummary.trim() || 'Manual studio snapshot' }),
      });
      setVersions((prev) => [res.version, ...prev]);
      setVersionSummary('');
      setStatusMsg(`Saved version snapshot v${res.version.versionNumber}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save version snapshot.');
    } finally {
      setVersionsLoading(false);
    }
  };

  const handleRestoreVersion = async (versionId: string) => {
    if (!selectedQuizId) return;
    setVersionsLoading(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await apiFetch<{ message: string }>(`/api/quizzes/${selectedQuizId}/versions/${versionId}/restore`, {
        method: 'POST',
      });
      setStatusMsg(res.message);
      await loadQuizDetail(selectedQuizId);
      await loadMyQuizzes();
      onQuizCatalogChanged();
      setStudioTab('editor');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to restore quiz version.');
    } finally {
      setVersionsLoading(false);
    }
  };

  const handleAiRewriteQuestion = async () => {
    if (!qTitle.trim()) {
      setErrorMsg('Write a question prompt first before requesting an AI rewrite.');
      return;
    }
    setRewriteLoading(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await apiFetch<{
        rewritten: {
          title: string;
          options: QuestionOption[];
          explanation: string;
          difficulty: DifficultyLevel;
          cognitiveLevel: BloomCognitiveLevel;
        };
        routing: { selectedModel: string };
      }>('/api/ai/rewrite-question', {
        method: 'POST',
        body: JSON.stringify({
          title: qTitle,
          type: qType,
          options: qOptions,
          explanation: qExplanation,
          targetDifficulty: qDifficulty,
          targetCognitiveLevel: qCognitiveLevel,
        }),
      });
      setQTitle(res.rewritten.title);
      if (Array.isArray(res.rewritten.options) && res.rewritten.options.length >= 2) {
        setQOptions(res.rewritten.options);
      }
      if (res.rewritten.explanation) {
        setQExplanation(res.rewritten.explanation);
      }
      setQDifficulty(res.rewritten.difficulty);
      setQCognitiveLevel(res.rewritten.cognitiveLevel);
      setStatusMsg(`Question calibrated via ${res.routing.selectedModel}. Review changes and click Save/Add Question.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI question calibration unavailable.');
    } finally {
      setRewriteLoading(false);
    }
  };

  const handleAddQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedQuizId) {
      setErrorMsg('Save the quiz details first before adding questions.');
      return;
    }
    setErrorMsg('');
    setStatusMsg('');

    let options: QuestionOption[] = [];
    let correctAnswer: unknown = qCorrectText;
    let matchingPairs: Array<{ prompt: string; match: string }> = [];

    if (qType === 'true_false') {
      options = [
        { id: 'true', text: 'True' },
        { id: 'false', text: 'False' },
      ];
      correctAnswer = qCorrectSingle === 'false' ? 'false' : 'true';
    } else if (
      qType === 'multiple_choice' ||
      qType === 'image_based' ||
      qType === 'audio_based' ||
      qType === 'video_based' ||
      qType === 'scenario'
    ) {
      options = qOptions.filter((o) => o.text.trim().length > 0);
      if (options.length < 2) {
        setErrorMsg('Provide at least 2 answer options.');
        return;
      }
      correctAnswer = options.some((o) => o.id === qCorrectSingle) ? qCorrectSingle : options[0].id;
    } else if (qType === 'multiple_select') {
      options = qOptions.filter((o) => o.text.trim().length > 0);
      if (options.length < 2) {
        setErrorMsg('Provide at least 2 answer options.');
        return;
      }
      correctAnswer = qCorrectMulti.filter((id) => options.some((o) => o.id === id));
      if ((correctAnswer as string[]).length === 0) {
        setErrorMsg('Select at least one correct option.');
        return;
      }
    } else if (qType === 'numeric') {
      correctAnswer = { value: Number(qNumericVal), tolerance: Math.max(0, Number(qNumericTol) || 0) };
    } else if (qType === 'ordering') {
      const lines = qCorrectText.split('\n').map((s) => s.trim()).filter(Boolean);
      if (lines.length < 2) {
        setErrorMsg('Enter at least 2 sequence items (one per line) in correct order.');
        return;
      }
      options = lines.map((text, i) => ({ id: String(i + 1), text }));
      correctAnswer = lines;
    } else if (qType === 'matching') {
      const pairs = qCorrectText
        .split('\n')
        .map((line) => line.split('->').map((s) => s.trim()))
        .filter((parts) => parts.length === 2 && parts[0] && parts[1]);
      if (pairs.length < 2) {
        setErrorMsg('Enter at least 2 pairs formatted as "Prompt -> Match", one per line.');
        return;
      }
      matchingPairs = pairs.map(([prompt, match]) => ({ prompt, match }));
      const mapObj: Record<string, string> = {};
      pairs.forEach(([p, m]) => {
        mapObj[p] = m;
      });
      correctAnswer = mapObj;
    } else {
      if (!qCorrectText.trim()) {
        setErrorMsg('Enter the expected correct answer.');
        return;
      }
      correctAnswer = qCorrectText.split(',').map((s) => s.trim()).filter(Boolean);
    }

    const mediaType =
      qType === 'image_based' ? 'image' : qType === 'audio_based' ? 'audio' : qType === 'video_based' ? 'video' : '';

    try {
      const questionPayload = {
        type: qType,
        title: qTitle,
        options,
        matchingPairs,
        correctAnswer,
        explanation: qExplanation,
        difficulty: qDifficulty,
        topic: qTopic,
        marks: qMarks,
        negativeMarks: qNegMarks,
        partialCredit: partialCredit,
        mediaUrl: qMediaUrl,
        mediaType,
        cognitiveLevel: qCognitiveLevel,
        sourceOrigin: qSourceOrigin,
        inQuestionBank: qSaveToBank,
      };
      if (editingQuestionId) {
        await apiFetch(`/api/questions/${editingQuestionId}`, {
          method: 'PUT',
          body: JSON.stringify(questionPayload),
        });
        setStatusMsg('Question updated.');
      } else {
        await apiFetch(`/api/quizzes/${selectedQuizId}/questions`, {
          method: 'POST',
          body: JSON.stringify(questionPayload),
        });
        setStatusMsg('Question added to assessment.');
      }
      resetQuestionForm();
      await loadQuizDetail(selectedQuizId);
      await loadQuestionBank();
      onQuizCatalogChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save question.');
    }
  };

  const handleDuplicateQuestion = async (q: QuestionRecord) => {
    if (!selectedQuizId) return;
    try {
      await apiFetch(`/api/quizzes/${selectedQuizId}/questions`, {
        method: 'POST',
        body: JSON.stringify({
          ...q,
          title: `${q.title} (Copy)`,
        }),
      });
      await loadQuizDetail(selectedQuizId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to duplicate question.');
    }
  };

  const handleDeleteQuestion = async (questionId: string) => {
    try {
      await apiFetch(`/api/questions/${questionId}`, { method: 'DELETE' });
      if (selectedQuizId) await loadQuizDetail(selectedQuizId);
      onQuizCatalogChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete question.');
    }
  };

  const handleMoveQuestion = async (index: number, delta: number) => {
    if (!selectedQuizId) return;
    const target = index + delta;
    if (target < 0 || target >= questions.length) return;
    const reordered = [...questions];
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    setQuestions(reordered);
    try {
      await apiFetch(`/api/quizzes/${selectedQuizId}/reorder`, {
        method: 'POST',
        body: JSON.stringify({ questionIds: reordered.map((q) => q.id) }),
      });
    } catch {
      await loadQuizDetail(selectedQuizId);
    }
  };

  const handleGenerateAiDrafts = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiLoading(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await apiFetch<{ drafts: AiDraftItem[]; model: string }>('/api/ai/generate-questions', {
        method: 'POST',
        body: JSON.stringify({
          topic: aiTopic,
          sourceText: aiSourceText,
          difficulty: aiDifficulty,
          count: aiCount,
          questionTypes: ['multiple_choice', 'multiple_select', 'true_false', 'short_answer'],
        }),
      });
      setAiDrafts(res.drafts);
      setStatusMsg(`Generated ${res.drafts.length} draft questions via ${res.model}. Review QA checks before approving.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI generation failed.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleApproveAiDraft = async (draft: AiDraftItem) => {
    if (!selectedQuizId) {
      setErrorMsg('Select or create a quiz in Studio before importing drafts.');
      return;
    }
    try {
      await apiFetch(`/api/quizzes/${selectedQuizId}/questions`, {
        method: 'POST',
        body: JSON.stringify({
          type: draft.type,
          title: draft.title,
          description: draft.description,
          options: draft.options,
          correctAnswer: draft.correctAnswer,
          explanation: draft.explanation,
          difficulty: draft.difficulty,
          topic: draft.topic,
          subtopic: draft.subtopic,
          marks: draft.marks,
          learningObjective: draft.learningObjective,
          aiSourceRef: draft.aiSourceRef,
          cognitiveLevel: 'apply',
          sourceOrigin: 'ai_studio_draft',
          isAiDraft: false,
          inQuestionBank: true,
        }),
      });
      setAiDrafts((prev) => prev.filter((d) => d.id !== draft.id));
      setStatusMsg('Approved draft imported into your quiz.');
      await loadQuizDetail(selectedQuizId);
      onQuizCatalogChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to import draft.');
    }
  };

  const handleVerifyAiDraft = async (draft: AiDraftItem) => {
    setVerifyingDraftId(draft.id);
    setErrorMsg('');
    try {
      const res = await apiFetch<{
        audit: {
          verified: boolean;
          aiAgreement: string;
          deterministicMath: { expression: string; result: number } | null;
          notes: string;
        };
      }>('/api/ai/verify-question', {
        method: 'POST',
        body: JSON.stringify({
          title: draft.title,
          options: draft.options,
          correctAnswer: draft.correctAnswer,
          topic: draft.topic,
        }),
      });
      setAiAudits((prev) => ({ ...prev, [draft.id]: res.audit }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setVerifyingDraftId(null);
    }
  };

  const handleImportFromBank = async (bankQ: QuestionRecord) => {
    if (!selectedQuizId) {
      setErrorMsg('Select or create a quiz first.');
      return;
    }
    try {
      await apiFetch(`/api/quizzes/${selectedQuizId}/questions`, {
        method: 'POST',
        body: JSON.stringify({
          ...bankQ,
          cognitiveLevel: bankQ.cognitiveLevel || bankQ.questionGenome?.cognitiveLevel || 'apply',
          sourceOrigin: bankQ.sourceOrigin || 'question_bank',
          inQuestionBank: false,
        }),
      });
      setStatusMsg('Imported question from Question Bank.');
      await loadQuizDetail(selectedQuizId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to import question.');
    }
  };

  const handleComposeBlueprint = async (applyToSelected: boolean) => {
    setBpLoading(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const topicQuotas = bpTopicQuotasText
        .split(/[\n,]/)
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => {
          const [topic, rawCount] = part.split(':').map((s) => s.trim());
          return { topic: topic || '', count: Math.max(0, Number(rawCount) || 1) };
        })
        .filter((q) => q.topic.length > 0 && q.count > 0);

      const res = await apiFetch<
        ComposedBlueprintResult & { poolSize: number; appliedCount?: number; appliedToQuizId?: string | null }
      >('/api/studio/compose-blueprint', {
        method: 'POST',
        body: JSON.stringify({
          totalQuestions: bpTotalQuestions,
          durationBudgetMinutes: bpDurationBudget,
          topicQuotas,
          difficultyMix: {
            beginner: bpDiffBeginner,
            intermediate: bpDiffIntermediate,
            advanced: bpDiffAdvanced,
          },
          cognitiveMix: {
            understand: bpCogUnderstand,
            apply: bpCogApply,
            analyze: bpCogAnalyze,
          },
          applyToQuizId: applyToSelected && selectedQuizId ? selectedQuizId : undefined,
        }),
      });
      setBpResult(res);
      if (applyToSelected && selectedQuizId && (res.appliedCount ?? 0) > 0) {
        await loadQuizDetail(selectedQuizId);
        onQuizCatalogChanged();
        setStatusMsg(`Applied ${res.appliedCount} blueprint questions to your selected assessment.`);
      } else {
        setStatusMsg(`Composed ${res.allocatedCount}/${res.requestedCount} items from ${res.poolSize} pool items.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Blueprint composition failed.');
    } finally {
      setBpLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-slate-100">
            Quiz Creation Studio
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Build multi-format assessments, reuse Question Bank items, or draft questions with Nexus AI.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={resetToNewQuiz}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold"
          >
            <Plus className="w-4 h-4" />
            New Quiz
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Sidebar: My Quizzes & Cloud Drafts */}
        <aside className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-4 space-y-4">
          <div className="space-y-2.5">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Your Assessments ({myQuizzes.length})
            </h2>
            {myQuizzes.length === 0 ? (
              <p className="text-xs text-slate-500">No quizzes created yet. Fill out the form to create your first quiz.</p>
            ) : (
              <div className="space-y-1.5">
                {myQuizzes.map((qz) => (
                  <button
                    key={qz.id}
                    type="button"
                    onClick={() => loadQuizDetail(qz.id)}
                    className={`w-full text-left rounded-lg border p-3 transition-colors ${
                      selectedQuizId === qz.id
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900'
                    }`}
                  >
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {qz.title}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 font-mono-tabular">
                      {qz.isPublished ? 'Published' : 'Draft'} · {qz.questionCount ?? 0} questions
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>

          {cloudDrafts.length > 0 && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <Bookmark className="w-3.5 h-3.5 text-blue-500" />
                Cloud Drafts ({cloudDrafts.length})
              </h3>
              <div className="space-y-1.5">
                {cloudDrafts.map((d) => (
                  <div
                    key={d.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => handleLoadCloudDraft(d)}
                      className="text-left min-w-0 flex-1"
                    >
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">{d.title}</p>
                      <p className="text-[11px] text-slate-500">{d.category}</p>
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete cloud draft ${d.title}`}
                      onClick={() => void deleteQuizDraftFromFirestore(d.id)}
                      className="p-1 text-slate-400 hover:text-red-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </aside>

        {/* Main Workspace */}
        <div className="lg:col-span-9 space-y-6">
          {/* Studio Mode Tabs */}
          <div className="flex flex-wrap gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-fit">
            <button
              type="button"
              onClick={() => setStudioTab('editor')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${
                studioTab === 'editor' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Quiz & Question Builder
            </button>
            <button
              type="button"
              onClick={() => setStudioTab('ai')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md ${
                studioTab === 'ai' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Nexus AI Generator
            </button>
            <button
              type="button"
              onClick={() => setStudioTab('bank')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md ${
                studioTab === 'bank' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              Question Bank ({bankQuestions.length})
            </button>
            <button
              type="button"
              onClick={() => setStudioTab('blueprint')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${
                studioTab === 'blueprint' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Blueprint Composer
            </button>
            {selectedQuizId && (
              <>
                <button
                  type="button"
                  onClick={() => setStudioTab('quality')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md ${
                    studioTab === 'quality' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  Quality & QTI
                </button>
                <button
                  type="button"
                  onClick={() => setStudioTab('reviews')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md ${
                    studioTab === 'reviews' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Peer Reviews ({peerReviews.length})
                </button>
                <button
                  type="button"
                  onClick={() => setStudioTab('versions')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md ${
                    studioTab === 'versions' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  Versions ({versions.length})
                </button>
              </>
            )}
          </div>

          {studioTab === 'editor' && (
            <>
              {/* Quiz Configuration Form */}
              <form
                onSubmit={(e) => handleSaveQuiz(e)}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {selectedQuizId ? 'Assessment Configuration' : 'Create New Assessment'}
                  </h2>
                  {selectedQuizId && (
                    <span className="text-xs font-mono-tabular text-slate-500">
                      Status: <strong>{isPublished ? 'Published' : 'Draft'}</strong>
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label htmlFor="quiz-title" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Quiz Title
                    </label>
                    <input
                      id="quiz-title"
                      type="text"
                      required
                      minLength={3}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g. Modern Cryptography Midterm"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label htmlFor="quiz-desc" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Description
                    </label>
                    <textarea
                      id="quiz-desc"
                      rows={2}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Summarize topics covered and learning goals..."
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                    />
                  </div>

                  <div>
                    <label htmlFor="quiz-category" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Category
                    </label>
                    <input
                      id="quiz-category"
                      type="text"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                    />
                  </div>

                  <div>
                    <label htmlFor="quiz-diff" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Difficulty
                    </label>
                    <select
                      id="quiz-diff"
                      value={difficulty}
                      onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                    >
                      <option value="beginner">Beginner</option>
                      <option value="intermediate">Intermediate</option>
                      <option value="advanced">Advanced</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="quiz-dur" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Duration (minutes)
                    </label>
                    <input
                      id="quiz-dur"
                      type="number"
                      min={1}
                      max={240}
                      value={durationMinutes}
                      onChange={(e) => setDurationMinutes(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono-tabular"
                    />
                  </div>

                  <div>
                    <label htmlFor="quiz-pass" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Passing Score (%)
                    </label>
                    <input
                      id="quiz-pass"
                      type="number"
                      min={1}
                      max={100}
                      value={passingScore}
                      onChange={(e) => setPassingScore(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono-tabular"
                    />
                  </div>

                  <div>
                    <label htmlFor="quiz-vis" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Access Visibility
                    </label>
                    <select
                      id="quiz-vis"
                      value={visibility}
                      onChange={(e) => setVisibility(e.target.value as QuizVisibility)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                    >
                      <option value="public">Public</option>
                      <option value="private">Private</option>
                      <option value="classroom">Classroom</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="quiz-res-vis" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Result Release Policy
                    </label>
                    <select
                      id="quiz-res-vis"
                      value={resultVisibility}
                      onChange={(e) => setResultVisibility(e.target.value as ResultVisibility)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                    >
                      <option value="immediate_with_answers">Immediate Score & Answers</option>
                      <option value="score_only">Score Only (Hide Answers)</option>
                      <option value="after_review">Hold Until Review</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="quiz-max-att" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Max Attempts (0 = unlimited)
                    </label>
                    <input
                      id="quiz-max-att"
                      type="number"
                      min={0}
                      max={50}
                      value={maxAttempts}
                      onChange={(e) => setMaxAttempts(Math.max(0, Number(e.target.value)))}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono-tabular"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-2 text-xs">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={randomizeQuestions} onChange={(e) => setRandomizeQuestions(e.target.checked)} className="accent-blue-600" />
                    Shuffle Questions
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={randomizeOptions} onChange={(e) => setRandomizeOptions(e.target.checked)} className="accent-blue-600" />
                    Shuffle Options
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={extendedTime} onChange={(e) => setExtendedTime(e.target.checked)} className="accent-blue-600" />
                    Extended Time (1.5x accessibility)
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={negativeMarking} onChange={(e) => setNegativeMarking(e.target.checked)} className="accent-blue-600" />
                    Negative Marking
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={partialCredit} onChange={(e) => setPartialCredit(e.target.checked)} className="accent-blue-600" />
                    Partial Credit
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="submit"
                    className="rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
                  >
                    {selectedQuizId ? 'Save Changes' : 'Create Quiz Draft'}
                  </button>

                  <button
                    type="button"
                    onClick={handleSaveCloudDraft}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-600 text-blue-600 dark:text-sky-400 hover:bg-blue-50 dark:hover:bg-blue-950/30 px-4 py-2 text-xs font-semibold"
                  >
                    <Bookmark className="w-3.5 h-3.5" />
                    Save as Draft
                  </button>

                  {selectedQuizId && (
                    <>
                      <button
                        type="button"
                        disabled={auditLoading}
                        onClick={() => void handleRunPrePublishAudit()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/50 bg-blue-500/10 hover:bg-blue-500/20 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-blue-700 dark:text-sky-300"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        {auditLoading ? 'Auditing Quiz...' : 'Audit Before Publish'}
                      </button>

                      <button
                        type="button"
                        onClick={(e) => handleSaveQuiz(e, !isPublished)}
                        className={`rounded-lg px-4 py-2 text-xs font-semibold ${
                          isPublished
                            ? 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                            : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        }`}
                      >
                        {isPublished ? 'Unpublish Quiz' : 'Publish Quiz'}
                      </button>

                      {!confirmDeleteQuiz ? (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteQuiz(true)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 dark:border-red-900 px-3.5 py-2 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete Quiz
                        </button>
                      ) : (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={handleDeleteQuiz}
                            className="rounded-lg bg-red-600 hover:bg-red-700 px-3.5 py-2 text-xs font-semibold text-white"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteQuiz(false)}
                            className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {prePublishAudit && (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          Assessment Auditor Pre-Publish Readiness — {prePublishAudit.report.quizTitle}
                        </p>
                        <p className="text-[11px] font-mono-tabular text-slate-500">
                          Model: {prePublishAudit.model} · {prePublishAudit.latencyMs}ms · Validity{' '}
                          {prePublishAudit.report.statisticalValidityScore}% · Distractor{' '}
                          {prePublishAudit.report.distractorQualityScore}% · Avg D=
                          {prePublishAudit.report.estimatedDiscrimination}
                          {prePublishAudit.report.kr20Reliability !== null
                            ? ` · KR-20=${prePublishAudit.report.kr20Reliability}`
                            : ''}
                        </p>
                      </div>
                      <span
                        className={`rounded border px-2.5 py-1 font-semibold ${
                          prePublishAudit.report.publishReady
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                            : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {prePublishAudit.report.publishReady ? 'Marketplace Ready' : 'Revisions Advised'}
                      </span>
                    </div>

                    {prePublishAudit.report.aiAdvisorySummary && (
                      <p className="text-slate-600 dark:text-slate-300">
                        {prePublishAudit.report.aiAdvisorySummary}
                      </p>
                    )}

                    {prePublishAudit.report.itemFindings.length > 0 && (
                      <div className="space-y-1.5 max-h-44 overflow-y-auto">
                        {prePublishAudit.report.itemFindings.map((item) => (
                          <div
                            key={item.questionId}
                            className="rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 flex flex-wrap items-center justify-between gap-2"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="font-medium truncate">{item.title}</p>
                              <p className="text-[11px] text-slate-500">
                                {item.issues.length > 0
                                  ? item.issues.join(' ')
                                  : `Clean distractor balance (${item.cognitiveLevel.toUpperCase()})`}
                              </p>
                            </div>
                            <span className="font-mono-tabular text-[11px] text-blue-600 dark:text-sky-400 shrink-0">
                              Distractor {item.distractorScore}/100 · D={item.estimatedDiscrimination}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {prePublishAudit.report.recommendations.length > 0 && (
                      <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                        {prePublishAudit.report.recommendations.map((rec) => (
                          <li key={rec}>{rec}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </form>

              {/* Add / Edit Question Builder */}
              {selectedQuizId && (
                <form
                  onSubmit={handleAddQuestion}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                      {editingQuestionId ? 'Edit Question' : 'Add Question to Assessment'}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={rewriteLoading}
                        onClick={() => void handleAiRewriteQuestion()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-500/10 px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-sky-300 hover:bg-blue-500/20 disabled:opacity-50"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {rewriteLoading ? 'Calibrating...' : 'AI Rewrite & Calibrate'}
                      </button>
                      {editingQuestionId && (
                        <button
                          type="button"
                          onClick={resetQuestionForm}
                          className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1 text-xs font-semibold"
                        >
                          Cancel Edit
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label htmlFor="q-type" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Question Format
                      </label>
                      <select
                        id="q-type"
                        value={qType}
                        onChange={(e) => setQType(e.target.value as QuestionType)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                      >
                        {QUESTION_TYPES.map((t) => (
                          <option key={t.value} value={t.value}>{t.label}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="q-topic" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Topic
                      </label>
                      <input
                        id="q-topic"
                        type="text"
                        value={qTopic}
                        onChange={(e) => setQTopic(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label htmlFor="q-marks" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Marks
                        </label>
                        <input
                          id="q-marks"
                          type="number"
                          min={0.5}
                          step={0.5}
                          value={qMarks}
                          onChange={(e) => setQMarks(Number(e.target.value))}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono-tabular"
                        />
                      </div>
                      <div>
                        <label htmlFor="q-neg" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Penalty
                        </label>
                        <input
                          id="q-neg"
                          type="number"
                          min={0}
                          step={0.25}
                          value={qNegMarks}
                          onChange={(e) => setQNegMarks(Number(e.target.value))}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono-tabular"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="q-title" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Question Prompt
                    </label>
                    <textarea
                      id="q-title"
                      required
                      rows={2}
                      value={qTitle}
                      onChange={(e) => setQTitle(e.target.value)}
                      placeholder="Write a clear, unambiguous question..."
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                    />
                  </div>

                  {(qType === 'image_based' || qType === 'audio_based' || qType === 'video_based') && (
                    <div>
                      <label htmlFor="q-media" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Media URL (https://)
                      </label>
                      <input
                        id="q-media"
                        type="url"
                        value={qMediaUrl}
                        onChange={(e) => setQMediaUrl(e.target.value)}
                        placeholder="https://..."
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                      />
                    </div>
                  )}

                  {/* Options editor */}
                  {(qType === 'multiple_choice' ||
                    qType === 'multiple_select' ||
                    qType === 'image_based' ||
                    qType === 'audio_based' ||
                    qType === 'video_based' ||
                    qType === 'scenario') && (
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                        Answer Options (mark correct answer{qType === 'multiple_select' ? 's' : ''})
                      </p>
                      {qOptions.map((opt, idx) => (
                        <div key={opt.id} className="flex items-center gap-2">
                          {qType === 'multiple_select' ? (
                            <input
                              type="checkbox"
                              aria-label={`Mark option ${opt.id.toUpperCase()} correct`}
                              checked={qCorrectMulti.includes(opt.id)}
                              onChange={() =>
                                setQCorrectMulti((prev) =>
                                  prev.includes(opt.id) ? prev.filter((x) => x !== opt.id) : [...prev, opt.id],
                                )
                              }
                              className="accent-blue-600"
                            />
                          ) : (
                            <input
                              type="radio"
                              name="correct-single"
                              aria-label={`Mark option ${opt.id.toUpperCase()} correct`}
                              checked={qCorrectSingle === opt.id}
                              onChange={() => setQCorrectSingle(opt.id)}
                              className="accent-blue-600"
                            />
                          )}
                          <input
                            type="text"
                            aria-label={`Option ${opt.id.toUpperCase()} text`}
                            value={opt.text}
                            onChange={(e) => {
                              const next = [...qOptions];
                              next[idx] = { ...opt, text: e.target.value };
                              setQOptions(next);
                            }}
                            placeholder={`Option ${opt.id.toUpperCase()}`}
                            className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  {qType === 'true_false' && (
                    <div className="flex items-center gap-4 text-sm">
                      <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Correct Answer:</span>
                      <label className="flex items-center gap-1.5">
                        <input type="radio" name="tf" checked={qCorrectSingle === 'true'} onChange={() => setQCorrectSingle('true')} />
                        True
                      </label>
                      <label className="flex items-center gap-1.5">
                        <input type="radio" name="tf" checked={qCorrectSingle === 'false'} onChange={() => setQCorrectSingle('false')} />
                        False
                      </label>
                    </div>
                  )}

                  {qType === 'numeric' && (
                    <div className="grid grid-cols-2 gap-3 max-w-sm">
                      <div>
                        <label htmlFor="q-num-val" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Exact Number
                        </label>
                        <input
                          id="q-num-val"
                          type="number"
                          step="any"
                          value={qNumericVal}
                          onChange={(e) => setQNumericVal(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono-tabular"
                        />
                      </div>
                      <div>
                        <label htmlFor="q-num-tol" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Tolerance (±)
                        </label>
                        <input
                          id="q-num-tol"
                          type="number"
                          step="any"
                          value={qNumericTol}
                          onChange={(e) => setQNumericTol(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono-tabular"
                        />
                      </div>
                    </div>
                  )}

                  {(qType === 'fill_blank' ||
                    qType === 'short_answer' ||
                    qType === 'long_answer' ||
                    qType === 'formula' ||
                    qType === 'code_output' ||
                    qType === 'ordering' ||
                    qType === 'matching') && (
                    <div>
                      <label htmlFor="q-ans-text" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        {qType === 'ordering'
                          ? 'Sequence Items (one per line, top to bottom)'
                          : qType === 'matching'
                            ? 'Matching Pairs ("Prompt -> Match", one per line)'
                            : qType === 'long_answer'
                              ? 'Rubric Keywords (comma-separated)'
                              : 'Accepted Answer(s) (comma-separated)'}
                      </label>
                      <textarea
                        id="q-ans-text"
                        rows={3}
                        value={qCorrectText}
                        onChange={(e) => setQCorrectText(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label htmlFor="q-exp" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Explanation (shown after grading)
                      </label>
                      <input
                        id="q-exp"
                        type="text"
                        value={qExplanation}
                        onChange={(e) => setQExplanation(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="q-diff" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Difficulty
                      </label>
                      <select
                        id="q-diff"
                        value={qDifficulty}
                        onChange={(e) => setQDifficulty(e.target.value as DifficultyLevel)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                      >
                        <option value="beginner">Beginner</option>
                        <option value="intermediate">Intermediate</option>
                        <option value="advanced">Advanced</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="q-bloom-level" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Bloom Cognitive Level
                      </label>
                      <select
                        id="q-bloom-level"
                        value={qCognitiveLevel}
                        onChange={(e) => setQCognitiveLevel(e.target.value as BloomCognitiveLevel)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                      >
                        {BLOOM_COGNITIVE_LEVELS.map((lvl) => (
                          <option key={lvl} value={lvl}>
                            {lvl.charAt(0).toUpperCase() + lvl.slice(1)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                      <input type="checkbox" checked={qSaveToBank} onChange={(e) => setQSaveToBank(e.target.checked)} className="accent-blue-600" />
                      Also save to reusable Question Bank
                    </label>
                    <button
                      type="submit"
                      className="rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
                    >
                      {editingQuestionId ? 'Save Question' : 'Add Question'}
                    </button>
                  </div>
                </form>
              )}

              {/* Existing Questions List */}
              {selectedQuizId && (
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-3">
                  <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                    Questions in Assessment ({questions.length})
                  </h3>
                  {questions.length === 0 ? (
                    <p className="text-xs text-slate-500">No questions added yet.</p>
                  ) : (
                    questions.map((q, idx) => (
                      <div
                        key={q.id}
                        className="flex items-start justify-between gap-4 rounded-lg border border-slate-200 dark:border-slate-800 p-4"
                      >
                        <div className="space-y-1">
                          <p className="text-xs font-mono-tabular text-slate-500">
                            {idx + 1}. {q.type.replace(/_/g, ' ')} · {q.topic} · {q.marks} pts · Bloom: {(q.questionGenome?.cognitiveLevel || q.cognitiveLevel || 'apply').toUpperCase()} · Source: {(q.sourceOrigin || q.questionGenome?.sourceOrigin || 'manual').replace(/_/g, ' ')}
                          </p>
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{q.title}</p>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            aria-label={`Move question ${idx + 1} up`}
                            disabled={idx === 0}
                            onClick={() => handleMoveQuestion(idx, -1)}
                            className="p-1.5 rounded border border-slate-200 dark:border-slate-800 disabled:opacity-40"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Move question ${idx + 1} down`}
                            disabled={idx === questions.length - 1}
                            onClick={() => handleMoveQuestion(idx, 1)}
                            className="p-1.5 rounded border border-slate-200 dark:border-slate-800 disabled:opacity-40"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Edit question ${idx + 1}`}
                            onClick={() => handleStartEditQuestion(q)}
                            className="p-1.5 rounded border border-slate-200 dark:border-slate-800 text-blue-600 dark:text-sky-400"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Duplicate question ${idx + 1}`}
                            onClick={() => handleDuplicateQuestion(q)}
                            className="p-1.5 rounded border border-slate-200 dark:border-slate-800"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete question ${idx + 1}`}
                            onClick={() => handleDeleteQuestion(q.id)}
                            className="p-1.5 rounded border border-slate-200 dark:border-slate-800 text-red-600 dark:text-red-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </section>
              )}
            </>
          )}

          {studioTab === 'ai' && (
            <div className="space-y-6">
              <form
                onSubmit={handleGenerateAiDrafts}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-4"
              >
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                    Nexus AI Question Generator
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Generate draft questions from a topic or pasted study notes. Every draft undergoes duplicate, ambiguity, and answer-key checks before you approve it.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-2">
                    <label htmlFor="ai-topic" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Topic or Learning Objective
                    </label>
                    <input
                      id="ai-topic"
                      type="text"
                      value={aiTopic}
                      onChange={(e) => setAiTopic(e.target.value)}
                      placeholder="e.g. TCP Congestion Control & Sliding Windows"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="ai-diff" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Difficulty
                      </label>
                      <select
                        id="ai-diff"
                        value={aiDifficulty}
                        onChange={(e) => setAiDifficulty(e.target.value as DifficultyLevel)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-sm"
                      >
                        <option value="beginner">Beginner</option>
                        <option value="intermediate">Intermediate</option>
                        <option value="advanced">Advanced</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="ai-count" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Count
                      </label>
                      <input
                        id="ai-count"
                        type="number"
                        min={1}
                        max={10}
                        value={aiCount}
                        onChange={(e) => setAiCount(Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-sm font-mono-tabular"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label htmlFor="ai-notes" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Source Notes / Excerpt (optional — grounds factual extraction)
                  </label>
                  <textarea
                    id="ai-notes"
                    rows={4}
                    value={aiSourceText}
                    onChange={(e) => setAiSourceText(e.target.value)}
                    placeholder="Paste lecture notes, documentation, or textbook excerpts..."
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                  />
                </div>

                <button
                  type="submit"
                  disabled={aiLoading}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 px-4 py-2.5 text-xs font-semibold text-white"
                >
                  <Sparkles className="w-4 h-4" />
                  {aiLoading ? 'Generating Drafts...' : 'Generate Draft Questions'}
                </button>
              </form>

              {aiDrafts.length > 0 && (
                <div className="space-y-3">
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    Unpublished AI Drafts — Human Review Required
                  </h3>
                  {aiDrafts.map((d) => (
                    <div
                      key={d.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="text-xs font-mono-tabular text-slate-500">
                            AI Draft · {d.type.replace(/_/g, ' ')} · {d.topic} ·{' '}
                            {d.validation.valid ? 'QA Passed' : 'QA Attention Needed'}
                          </p>
                          <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">{d.title}</p>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={verifyingDraftId === d.id}
                            onClick={() => handleVerifyAiDraft(d)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            {verifyingDraftId === d.id ? 'Auditing...' : 'Verify Draft'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApproveAiDraft(d)}
                            className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap"
                          >
                            Approve & Add to Quiz
                          </button>
                        </div>
                      </div>

                      {d.options.length > 0 && (
                        <ul className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                          {d.options.map((o) => (
                            <li key={o.id}>{o.id.toUpperCase()}. {o.text}</li>
                          ))}
                        </ul>
                      )}

                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        <strong>Suggested Answer:</strong> {JSON.stringify(d.correctAnswer)} ·{' '}
                        <strong>Source:</strong> {d.aiSourceRef}
                      </p>

                      {aiAudits[d.id] && (
                        <div
                          className={`rounded-lg border px-3 py-2 text-xs ${
                            aiAudits[d.id].verified
                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                              : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          <p className="font-semibold">{aiAudits[d.id].aiAgreement}</p>
                          {aiAudits[d.id].deterministicMath && (
                            <p className="font-mono-tabular mt-0.5">
                              Deterministic Check: {aiAudits[d.id].deterministicMath?.expression} = {aiAudits[d.id].deterministicMath?.result}
                            </p>
                          )}
                          <p className="mt-0.5">{aiAudits[d.id].notes}</p>
                        </div>
                      )}

                      {d.validation.warnings.length > 0 && (
                        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                          {d.validation.warnings.join(' ')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <StudioAiCouncilAndMultimodal
                topic={aiTopic}
                sourceText={aiSourceText}
                difficulty={aiDifficulty}
                count={aiCount}
                selectedQuizId={selectedQuizId}
                onApplySourceText={(text, suggestedTopic) => {
                  setAiSourceText(text);
                  if (suggestedTopic && !aiTopic.trim()) {
                    setAiTopic(suggestedTopic);
                  }
                }}
                onDraftImported={async () => {
                  if (selectedQuizId) await loadQuizDetail(selectedQuizId);
                  await loadQuestionBank();
                  onQuizCatalogChanged();
                }}
                onStatus={(msg) => setStatusMsg(msg)}
                onError={(msg) => setErrorMsg(msg)}
              />

              <NexusAgentOrchestrator
                defaultTopic={aiTopic}
                defaultDifficulty={aiDifficulty}
                defaultSourceText={aiSourceText}
                selectedQuizId={selectedQuizId}
                onDraftImported={async () => {
                  if (selectedQuizId) await loadQuizDetail(selectedQuizId);
                  await loadQuestionBank();
                  onQuizCatalogChanged();
                }}
                onStatus={(msg) => setStatusMsg(msg)}
                onError={(msg) => setErrorMsg(msg)}
              />
            </div>
          )}

          {studioTab === 'bank' && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                    Central Question Bank &amp; Question Genome
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Inspect question versions, learning objectives, and scan for overlapping stems before adding new items.
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 p-4 space-y-2.5">
                <label htmlFor="genome-scan" className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Question Genome Duplicate &amp; Similarity Scanner
                </label>
                <input
                  id="genome-scan"
                  type="text"
                  value={genomeQuery}
                  onChange={(e) => setGenomeQuery(e.target.value)}
                  placeholder="Paste a draft question stem to check similarity against existing bank items..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                />
                {genomeQuery.trim().length >= 4 && (() => {
                  const matches = findSimilarQuestions(genomeQuery, bankQuestions, 0.25);
                  return matches.length === 0 ? (
                    <p className="text-xs text-emerald-600 dark:text-emerald-400">
                      No similar stems detected in the Question Bank (unique item).
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {matches.map((m) => (
                        <div
                          key={m.questionId}
                          className={`rounded border px-3 py-2 text-xs flex items-center justify-between gap-3 ${
                            m.isLikelyDuplicate
                              ? 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
                              : 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          <span className="truncate">{m.title}</span>
                          <span className="font-mono-tabular font-semibold shrink-0">
                            {m.similarityPct}% match {m.isLikelyDuplicate ? '(Likely Duplicate)' : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>

              {bankQuestions.length === 0 ? (
                <p className="text-xs text-slate-500">No bank questions available.</p>
              ) : (
                <div className="space-y-3">
                  {bankQuestions.map((bq) => (
                    <div
                      key={bq.id}
                      className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 dark:border-slate-800 p-4"
                    >
                      <div className="space-y-1 max-w-2xl">
                        <p className="text-xs font-mono-tabular text-slate-500">
                          v{bq.version || 1} · {bq.topic} · {bq.difficulty} · {bq.type.replace(/_/g, ' ')} · {bq.marks} pts · Bloom: {(bq.questionGenome?.cognitiveLevel || bq.cognitiveLevel || 'apply').toUpperCase()} · Source: {(bq.sourceOrigin || 'manual').replace(/_/g, ' ')}
                        </p>
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{bq.title}</p>
                        {(bq.learningObjective || bq.aiSourceRef) && (
                          <p className="text-[11px] text-slate-500">
                            {bq.learningObjective ? `Objective: ${bq.learningObjective}` : ''}{' '}
                            {bq.aiSourceRef ? `· Source: ${bq.aiSourceRef}` : ''}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleImportFromBank(bq)}
                        className="rounded-lg border border-blue-600 text-blue-600 dark:text-sky-400 hover:bg-blue-600 hover:text-white px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        Import to Quiz
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {studioTab === 'blueprint' && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-5 text-xs">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Constraint-Based Assessment Blueprint Composer
                </h2>
                <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                  Compose balanced exams from the verified Question Bank using topic quotas, difficulty ratios, Bloom taxonomy targets, and time budgets.
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <label className="block">
                  <span className="font-medium text-slate-600 dark:text-slate-400">Total Questions</span>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={bpTotalQuestions}
                    onChange={(e) => setBpTotalQuestions(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono-tabular"
                  />
                </label>
                <label className="block">
                  <span className="font-medium text-slate-600 dark:text-slate-400">Duration Cap (min)</span>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={bpDurationBudget}
                    onChange={(e) => setBpDurationBudget(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono-tabular"
                  />
                </label>
                <label className="block col-span-2">
                  <span className="font-medium text-slate-600 dark:text-slate-400">Topic Quotas (e.g. Raft Consensus:2, SQL:2)</span>
                  <input
                    type="text"
                    value={bpTopicQuotasText}
                    onChange={(e) => setBpTopicQuotasText(e.target.value)}
                    placeholder="Optional topic:count pairs..."
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
                <label className="block">
                  <span className="text-slate-500">Beginner</span>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={bpDiffBeginner}
                    onChange={(e) => setBpDiffBeginner(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono-tabular"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-500">Intermediate</span>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={bpDiffIntermediate}
                    onChange={(e) => setBpDiffIntermediate(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono-tabular"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-500">Advanced</span>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={bpDiffAdvanced}
                    onChange={(e) => setBpDiffAdvanced(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono-tabular"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-500">Bloom: Understand</span>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={bpCogUnderstand}
                    onChange={(e) => setBpCogUnderstand(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono-tabular"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-500">Bloom: Apply</span>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={bpCogApply}
                    onChange={(e) => setBpCogApply(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono-tabular"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-500">Bloom: Analyze</span>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={bpCogAnalyze}
                    onChange={(e) => setBpCogAnalyze(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono-tabular"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={bpLoading}
                  onClick={() => void handleComposeBlueprint(false)}
                  className="rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 font-semibold text-white whitespace-nowrap"
                >
                  {bpLoading ? 'Composing...' : 'Compose Blueprint Preview'}
                </button>
                <button
                  type="button"
                  disabled={bpLoading || !selectedQuizId}
                  onClick={() => void handleComposeBlueprint(true)}
                  className="rounded-lg border border-emerald-600 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-600 hover:text-white disabled:opacity-40 px-4 py-2 font-semibold whitespace-nowrap transition-colors"
                >
                  Apply Composed Items to Selected Quiz
                </button>
                {!selectedQuizId && (
                  <span className="text-slate-500">Select or create a quiz on the left to apply blueprint items.</span>
                )}
              </div>

              {bpResult && (
                <div className="space-y-4 border-t border-slate-200 dark:border-slate-800 pt-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                      <p className="text-slate-500">Allocated</p>
                      <p className="mt-1 font-mono-tabular text-base font-bold">
                        {bpResult.allocatedCount}/{bpResult.requestedCount}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                      <p className="text-slate-500">Est. Duration</p>
                      <p className="mt-1 font-mono-tabular text-base font-bold">
                        {bpResult.estimatedDurationMinutes} min
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                      <p className="text-slate-500">Difficulty Mix</p>
                      <p className="mt-1 font-mono-tabular">
                        B:{bpResult.coverageReport.byDifficulty.beginner} · I:{bpResult.coverageReport.byDifficulty.intermediate} · A:{bpResult.coverageReport.byDifficulty.advanced}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                      <p className="text-slate-500">Pool Inspected</p>
                      <p className="mt-1 font-mono-tabular text-base font-bold">{bpResult.poolSize}</p>
                    </div>
                  </div>

                  {bpResult.deficits.length > 0 && (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-1 text-amber-800 dark:text-amber-300">
                      <p className="font-semibold">Pool Constraint Deficits Reported</p>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {bpResult.deficits.map((d) => (
                          <li key={d}>{d}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="space-y-2 max-h-72 overflow-y-auto">
                    {bpResult.allocatedQuestions.map((aq, idx) => (
                      <div key={aq.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                        <p className="font-mono-tabular text-[11px] text-slate-500">
                          {idx + 1}. {aq.topic} · {aq.difficulty} · Bloom {(aq.cognitiveLevel || 'apply').toUpperCase()} · {aq.marks} pts
                        </p>
                        <p className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">{aq.title}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {studioTab === 'quality' && selectedQuizId && (
            <PsychometricQualityPanel quizId={selectedQuizId} />
          )}

          {studioTab === 'reviews' && selectedQuizId && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-5">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Educator Peer Reviews
                </h2>
                <p className="text-xs text-slate-500">
                  Review question clarity, factual accuracy, and pedagogical alignment before or after publishing.
                </p>
              </div>

              <form onSubmit={handleSubmitPeerReview} className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="block text-xs">
                    <span className="text-slate-500">Overall Rating (1–5)</span>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={prRating}
                      onChange={(e) => setPrRating(Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono-tabular"
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="text-slate-500">Clarity Score (1–5)</span>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={prClarity}
                      onChange={(e) => setPrClarity(Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono-tabular"
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="text-slate-500">Accuracy Score (1–5)</span>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={prAccuracy}
                      onChange={(e) => setPrAccuracy(Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono-tabular"
                    />
                  </label>
                </div>
                <textarea
                  required
                  minLength={10}
                  rows={3}
                  value={prFeedback}
                  onChange={(e) => setPrFeedback(e.target.value)}
                  placeholder="Share constructive peer review notes on item phrasing, distractor quality, or rubric clarity..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={prSubmitting}
                  className="rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
                >
                  {prSubmitting ? 'Submitting...' : 'Submit Peer Review'}
                </button>
              </form>

              {peerReviews.length === 0 ? (
                <p className="text-xs text-slate-500">No peer reviews submitted for this quiz yet.</p>
              ) : (
                <div className="space-y-3">
                  {peerReviews.map((r) => (
                    <div key={r.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{r.reviewerName}</span>
                        <span className="inline-flex items-center gap-1 font-mono-tabular text-amber-600 dark:text-amber-400">
                          <Star className="w-3.5 h-3.5 fill-current" />
                          {r.rating}/5 · Clarity {r.clarityScore}/5 · Accuracy {r.accuracyScore}/5
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300">{r.feedback}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {studioTab === 'versions' && selectedQuizId && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-5">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <History className="w-5 h-5 text-blue-500" />
                  Assessment Version History &amp; Snapshots
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Save immutable checkpoints of quiz settings and items, or roll back cleanly to any previous snapshot.
                </p>
              </div>

              <form onSubmit={handleCreateSnapshot} className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={versionSummary}
                  onChange={(e) => setVersionSummary(e.target.value)}
                  placeholder="Checkpoint note (e.g. Pre-midterm distractor calibration)"
                  className="flex-1 min-w-[220px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={versionsLoading}
                  className="rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
                >
                  {versionsLoading ? 'Saving...' : 'Save Snapshot'}
                </button>
              </form>

              {versions.length === 0 ? (
                <p className="text-xs text-slate-500">No version snapshots recorded yet. Publishing automatically creates a checkpoint, or save one above.</p>
              ) : (
                <div className="space-y-2.5">
                  {versions.map((ver) => (
                    <div
                      key={ver.id}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-0.5">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 font-mono-tabular">
                          v{ver.versionNumber} · {ver.summary || 'Assessment checkpoint'}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {new Date(ver.createdAt).toLocaleString()} · {ver.authorName || 'Author'}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={versionsLoading}
                        onClick={() => void handleRestoreVersion(ver.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Restore v{ver.versionNumber}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
