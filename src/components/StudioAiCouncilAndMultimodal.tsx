import { AlertTriangle, CheckCircle2, FileText, Image as ImageIcon, Layers, ShieldAlert, ShieldCheck, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { apiFetch } from '../utils/api';
import { BLOOM_COGNITIVE_LEVELS, type BloomCognitiveLevel } from '../lib/biasVetting';
import type { ParsedDocumentResult } from '../lib/documentParser';
import type { DifficultyLevel, QuestionOption, QuestionType } from '../types/quiz';

interface VisionAnalysisPayload {
  diagramType?: string;
  summary: string;
  extractedElements?: Array<{ label: string; role: string; observation: string }>;
  detectedConcepts: string[];
  confidenceLevel: 'high' | 'medium' | 'low';
  uncertaintyNotice: string;
  visualQuizComponents?: Array<{
    id: string;
    type: 'image_based' | 'multiple_choice';
    title: string;
    visualCue: string;
    cognitiveLevel: string;
    options: QuestionOption[];
    correctAnswer: string;
    explanation: string;
    topic: string;
    difficulty: DifficultyLevel;
  }>;
  suggestedQuestion: {
    title: string;
    options: QuestionOption[];
    correctAnswer: string;
    explanation: string;
    topic: string;
    difficulty: DifficultyLevel;
  } | null;
  model: string;
}

interface CouncilRunPayload {
  runId: string;
  topic: string;
  cognitiveLevel: BloomCognitiveLevel;
  status: 'completed' | 'partial';
  totalLatencyMs: number;
  blueprint: {
    targetBloomLevel: string;
    objectives: string[];
    subtopics: string[];
  };
  studyCoachGuidance: {
    commonMisconceptions: string[];
    retentionTip: string;
  };
  drafts: Array<{
    draftId: string;
    title: string;
    type: QuestionType;
    options: QuestionOption[];
    correctAnswer: unknown;
    explanation: string;
    difficulty: DifficultyLevel;
    cognitiveLevel: BloomCognitiveLevel;
    topic: string;
    subtopic: string;
    marks: number;
    learningObjective: string;
    aiSourceRef: string;
    sourceOrigin?: string;
    catalogEligible: boolean;
    biasAudit: {
      passed: boolean;
      status: 'vetted_clean' | 'advisory_warning' | 'rejected_bias';
      biasScore: number;
      clarityScore: number;
      flags: string[];
      warnings: string[];
      aiBiasNotes: string;
    };
    audit: {
      verifiedKey: boolean;
      keyNotes: string;
      deterministicMath: { expression: string; result: number } | null;
      accessibilityScore: number;
      accessibilityNotes: string;
      calibratedDifficulty: DifficultyLevel;
    };
  }>;
  agentTrace: Array<{
    agentId: string;
    agentName: string;
    stage: string;
    status: string;
    latencyMs: number;
    model: string;
    evaluationScore: number;
    summary: string;
    inputTokens?: number;
    outputTokens?: number;
    estimatedCostUsd?: number;
    retryCount?: number;
  }>;
}

interface StudioAiCouncilAndMultimodalProps {
  topic: string;
  sourceText: string;
  difficulty: DifficultyLevel;
  count: number;
  selectedQuizId: string | null;
  onApplySourceText: (text: string, suggestedTopic?: string) => void;
  onDraftImported: () => Promise<void>;
  onStatus: (msg: string) => void;
  onError: (msg: string) => void;
}

export function StudioAiCouncilAndMultimodal({
  topic,
  sourceText,
  difficulty,
  count,
  selectedQuizId,
  onApplySourceText,
  onDraftImported,
  onStatus,
  onError,
}: StudioAiCouncilAndMultimodalProps) {
  const [parsedDoc, setParsedDoc] = useState<ParsedDocumentResult | null>(null);
  const [parsingDoc, setParsingDoc] = useState(false);

  const [visionLoading, setVisionLoading] = useState(false);
  const [visionResult, setVisionResult] = useState<VisionAnalysisPayload | null>(null);

  const [councilLoading, setCouncilLoading] = useState<'council' | 'architect' | null>(null);
  const [cognitiveLevel, setCognitiveLevel] = useState<BloomCognitiveLevel>('analyze');
  const [learningObjectivesInput, setLearningObjectivesInput] = useState('');
  const [councilRun, setCouncilRun] = useState<CouncilRunPayload | null>(null);

  const handleDocumentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 1_300_000) {
      onError('Document file must be smaller than 1.3 MB.');
      return;
    }

    setParsingDoc(true);
    onError('');
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      const chunk = 8192;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      const base64Content = btoa(binary);
      const res = await apiFetch<{ document: ParsedDocumentResult }>('/api/multimodal/parse-document', {
        method: 'POST',
        body: JSON.stringify({ fileName: file.name, base64Content }),
      });
      setParsedDoc(res.document);
      onStatus(`Parsed ${res.document.sections.length} section(s) from "${file.name}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to parse document.');
    } finally {
      setParsingDoc(false);
    }
  };

  const handleVisionUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      onError('Please upload a PNG, JPEG, or WebP diagram/slide image.');
      return;
    }
    if (file.size > 4_000_000) {
      onError('Image must be smaller than 4 MB.');
      return;
    }

    setVisionLoading(true);
    onError('');
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      const chunk = 8192;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      const imageBase64 = btoa(binary);
      const res = await apiFetch<{ analysis: VisionAnalysisPayload }>('/api/multimodal/vision-analyze', {
        method: 'POST',
        body: JSON.stringify({
          imageBase64,
          mimeType: file.type,
          topicHint: topic || undefined,
        }),
      });
      setVisionResult(res.analysis);
      onStatus('Visual diagram analysis complete.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Vision analysis failed.');
    } finally {
      setVisionLoading(false);
    }
  };

  const handleRunOrchestration = async (mode: 'council' | 'architect') => {
    const objectives = learningObjectivesInput
      .split(/[\n;]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (!topic.trim() && !sourceText.trim() && objectives.length === 0) {
      onError('Enter a topic, specific learning objectives, or source notes before running Question Architect / AI Council.');
      return;
    }
    setCouncilLoading(mode);
    onError('');
    try {
      const endpoint = mode === 'architect' ? '/api/ai/council/architect' : '/api/ai/council/run';
      const res = await apiFetch<{ run: CouncilRunPayload }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          topic: topic.trim() || objectives[0] || 'Provided Study Material',
          sourceText: sourceText.trim(),
          difficulty,
          cognitiveLevel,
          learningObjectives: objectives,
          count: Math.min(6, Math.max(1, count)),
        }),
      });
      setCouncilRun(res.run);
      const vettedCount = res.run.drafts.filter((d) => d.biasAudit?.passed !== false).length;
      onStatus(
        `${mode === 'architect' ? 'Question Architect' : 'Nexus AI Council 2.0'} finished in ${res.run.totalLatencyMs}ms (${vettedCount}/${res.run.drafts.length} bias-vetted clean).`,
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'AI Council pipeline failed.');
    } finally {
      setCouncilLoading(null);
    }
  };

  const handleImportQuestionToQuiz = async (q: {
    type: QuestionType;
    title: string;
    options: QuestionOption[];
    correctAnswer: unknown;
    explanation: string;
    difficulty: DifficultyLevel;
    topic: string;
    subtopic?: string;
    marks?: number;
    learningObjective?: string;
    aiSourceRef?: string;
    cognitiveLevel?: string;
    sourceOrigin?: string;
  }) => {
    if (!selectedQuizId) {
      onError('Select or create a quiz in the left sidebar before importing drafts.');
      return;
    }
    onError('');
    try {
      await apiFetch(`/api/quizzes/${selectedQuizId}/questions`, {
        method: 'POST',
        body: JSON.stringify({
          type: q.type,
          title: q.title,
          description: '',
          options: q.options,
          correctAnswer: q.correctAnswer,
          explanation: q.explanation,
          difficulty: q.difficulty,
          topic: q.topic,
          subtopic: q.subtopic || '',
          marks: q.marks || 2,
          learningObjective: q.learningObjective || '',
          aiSourceRef: q.aiSourceRef || 'AI Council / Vision Pipeline',
          cognitiveLevel: q.cognitiveLevel || 'apply',
          sourceOrigin: q.sourceOrigin || 'ai_council',
          isAiDraft: false,
          inQuestionBank: true,
        }),
      });
      onStatus(`Imported "${q.title.slice(0, 48)}..." into your quiz.`);
      await onDraftImported();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to import question.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Document & Vision Multimodal Intelligence */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <FileText className="w-4 h-4 text-blue-500 shrink-0" />
              Document Intelligence Extractor
            </h3>
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap">
              {parsingDoc ? 'Parsing...' : 'Upload Document'}
              <input
                type="file"
                accept=".txt,.md,.csv,.pdf,text/plain,text/markdown,text/csv,application/pdf"
                onChange={handleDocumentUpload}
                className="hidden"
              />
            </label>
          </div>
          <p className="text-xs text-slate-500">
            Extract structured sections from .TXT, .MD, .CSV, or .PDF files with traceable citations (<span className="font-mono-tabular">sourceRef</span>) to ground AI generation.
          </p>

          {parsedDoc && (
            <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono-tabular text-slate-600 dark:text-slate-300">
                  {parsedDoc.format.toUpperCase()} · {parsedDoc.wordCount} words · {parsedDoc.sections.length} section(s)
                </span>
                {parsedDoc.sections.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onApplySourceText(
                        parsedDoc.sections.map((s) => `${s.sourceRef}\n${s.content}`).join('\n\n'),
                        parsedDoc.detectedTopics[0],
                      )
                    }
                    className="rounded bg-blue-600 px-2.5 py-1 font-semibold text-white whitespace-nowrap"
                  >
                    Load All into Source Notes
                  </button>
                )}
              </div>

              {parsedDoc.warnings.map((w) => (
                <p key={w} className="rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-amber-700 dark:text-amber-300">
                  {w}
                </p>
              ))}

              <div className="max-h-40 overflow-y-auto space-y-1.5">
                {parsedDoc.sections.map((s) => (
                  <div key={s.id} className="flex items-center justify-between gap-2 rounded border border-slate-200 dark:border-slate-800 p-2">
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{s.heading}</p>
                      <p className="text-[11px] font-mono-tabular text-slate-500">{s.sourceRef} · {s.wordCount} words</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onApplySourceText(`${s.sourceRef}\n${s.content}`, s.heading)}
                      className="text-blue-600 dark:text-sky-400 font-semibold hover:underline shrink-0"
                    >
                      Use Section
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-sky-500" />
              Vision Diagram &amp; Chart Analyzer
            </h3>
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap">
              {visionLoading ? 'Analyzing...' : 'Upload Diagram Image'}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleVisionUpload}
                className="hidden"
              />
            </label>
          </div>
          <p className="text-xs text-slate-500">
            Analyze charts, circuit diagrams, or whiteboard slides via Gemini Vision with explicit confidence &amp; uncertainty warnings.
          </p>

          {visionResult && (
            <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono-tabular font-semibold uppercase text-blue-600 dark:text-sky-400">
                  {(visionResult.diagramType || 'visual').replace(/_/g, ' ')} · Confidence: {visionResult.confidenceLevel}
                </span>
                <span className="font-mono-tabular text-[11px] text-slate-500">{visionResult.model}</span>
              </div>
              <p className="text-slate-700 dark:text-slate-200">{visionResult.summary}</p>
              {visionResult.extractedElements && visionResult.extractedElements.length > 0 && (
                <div className="rounded border border-slate-200 dark:border-slate-800 p-2 space-y-1 text-[11px]">
                  <p className="font-semibold text-slate-700 dark:text-slate-300">Extracted Schematic Labels:</p>
                  {visionResult.extractedElements.map((el, i) => (
                    <p key={`${el.label}-${i}`} className="text-slate-600 dark:text-slate-400">
                      <strong>{el.label}</strong> ({el.role}): {el.observation}
                    </p>
                  ))}
                </div>
              )}
              <div className="flex items-start gap-2 rounded border border-amber-500/40 bg-amber-500/10 p-2 text-amber-800 dark:text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{visionResult.uncertaintyNotice}</span>
              </div>
              {(visionResult.visualQuizComponents && visionResult.visualQuizComponents.length > 0
                ? visionResult.visualQuizComponents
                : visionResult.suggestedQuestion
                  ? [{ id: 'legacy-sq', ...visionResult.suggestedQuestion, type: 'multiple_choice' as const, visualCue: '', cognitiveLevel: 'understand' }]
                  : []
              ).map((comp) => (
                <div key={comp.id} className="rounded border border-slate-200 dark:border-slate-800 p-2.5 space-y-1.5">
                  <p className="font-semibold">{comp.title}</p>
                  {comp.visualCue && <p className="text-[11px] text-slate-500">Visual Cue: {comp.visualCue}</p>}
                  <button
                    type="button"
                    onClick={() =>
                      void handleImportQuestionToQuiz({
                        type: comp.type,
                        title: comp.title,
                        options: comp.options,
                        correctAnswer: comp.correctAnswer,
                        explanation: comp.explanation,
                        difficulty: comp.difficulty,
                        topic: comp.topic,
                        aiSourceRef: 'Nexus Vision Diagram Analysis (reviewed)',
                        cognitiveLevel: comp.cognitiveLevel || 'understand',
                        sourceOrigin: 'nexus_vision',
                      })
                    }
                    className="rounded bg-emerald-600 hover:bg-emerald-700 px-3 py-1 text-xs font-semibold text-white"
                  >
                    Import Visual Question to Quiz
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Question Architect & Nexus AI Council 2.0 Pipeline */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Layers className="w-4 h-4 text-blue-500" />
              Question Architect &amp; Nexus AI Council 2.0
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Targets explicit learning objectives and Bloom cognitive taxonomy levels, then automatically vets every draft for bias before catalog entry.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={councilLoading !== null}
              onClick={() => void handleRunOrchestration('architect')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/50 bg-blue-500/10 hover:bg-blue-500/20 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-blue-700 dark:text-sky-300 whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {councilLoading === 'architect' ? 'Architecting & Vetting...' : 'Run Question Architect + Bias Gate'}
            </button>
            <button
              type="button"
              disabled={councilLoading !== null}
              onClick={() => void handleRunOrchestration('council')}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-blue-600 hover:opacity-90 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {councilLoading === 'council' ? 'Running 6-Agent Council...' : 'Run Full AI Council Pipeline'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
          <div className="md:col-span-4">
            <label htmlFor="architect-bloom-level" className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
              Cognitive Taxonomy Level (Bloom&apos;s)
            </label>
            <select
              id="architect-bloom-level"
              value={cognitiveLevel}
              onChange={(e) => setCognitiveLevel(e.target.value as BloomCognitiveLevel)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
            >
              {BLOOM_COGNITIVE_LEVELS.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-8">
            <label htmlFor="architect-objectives" className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
              Specific Learning Objectives (one per line or semicolon-separated)
            </label>
            <textarea
              id="architect-objectives"
              rows={2}
              value={learningObjectivesInput}
              onChange={(e) => setLearningObjectivesInput(e.target.value)}
              placeholder="e.g. Differentiate leader election from log replication in Raft; Compute quorum thresholds under node failures."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
            />
          </div>
        </div>

        {councilRun && (
          <div className="space-y-4 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1.5">
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  Curriculum Blueprint ({councilRun.blueprint.targetBloomLevel})
                </p>
                <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-slate-300">
                  {councilRun.blueprint.objectives.map((obj) => (
                    <li key={obj}>{obj}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1.5">
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  Study Coach Retention Brief
                </p>
                <p className="text-slate-600 dark:text-slate-300">{councilRun.studyCoachGuidance.retentionTip}</p>
                {councilRun.studyCoachGuidance.commonMisconceptions.length > 0 && (
                  <ul className="list-disc pl-4 space-y-0.5 text-amber-700 dark:text-amber-300">
                    {councilRun.studyCoachGuidance.commonMisconceptions.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Agent Execution Trace ({councilRun.totalLatencyMs}ms total)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {councilRun.agentTrace.map((t) => (
                  <div key={t.agentId} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold truncate pr-2">{t.agentName}</span>
                      <span className="font-mono-tabular text-[11px] text-emerald-600 dark:text-emerald-400">
                        {t.evaluationScore}/100
                      </span>
                    </div>
                    <p className="text-[11px] font-mono-tabular text-slate-500">
                      {t.stage.replace('_', ' ')} · {t.model} · {t.latencyMs}ms
                      {typeof t.inputTokens === 'number' && typeof t.outputTokens === 'number'
                        ? ` · ${t.inputTokens + t.outputTokens} tok`
                        : ''}
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">{t.summary}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Bias-Vetted Architect Drafts ({councilRun.drafts.length})
              </p>
              {councilRun.drafts.map((d) => {
                const biasPassed = d.biasAudit?.passed !== false;
                return (
                  <div key={d.draftId} className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-mono-tabular text-[11px] text-slate-500">
                          Bloom: {d.cognitiveLevel} · Calibrated: {d.audit.calibratedDifficulty} · Accessibility: {d.audit.accessibilityScore}/100 · Bias Score: {d.biasAudit?.biasScore ?? 100}/100
                        </p>
                        <p className="font-semibold text-sm text-slate-900 dark:text-slate-100 mt-0.5">{d.title}</p>
                        {d.learningObjective && (
                          <p className="text-[11px] text-slate-500 mt-0.5">Objective: {d.learningObjective}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={!biasPassed}
                        onClick={() =>
                          void handleImportQuestionToQuiz({
                            type: d.type,
                            title: d.title,
                            options: d.options,
                            correctAnswer: d.correctAnswer,
                            explanation: d.explanation,
                            difficulty: d.audit.calibratedDifficulty,
                            topic: d.topic,
                            subtopic: d.subtopic,
                            marks: d.marks,
                            learningObjective: d.learningObjective,
                            aiSourceRef: d.aiSourceRef,
                            cognitiveLevel: d.cognitiveLevel,
                            sourceOrigin: d.sourceOrigin || 'ai_council',
                          })
                        }
                        className="rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-red-600/60 disabled:cursor-not-allowed px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap"
                      >
                        {biasPassed ? 'Approve & Add to Catalog' : 'Blocked by Bias Gate'}
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px]">
                      <span className={`inline-flex items-center gap-1 font-semibold ${d.audit.verifiedKey ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600'}`}>
                        {d.audit.verifiedKey ? <CheckCircle2 className="w-3.5 h-3.5" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                        {d.audit.keyNotes}
                      </span>
                      <span className={`inline-flex items-center gap-1 font-semibold ${biasPassed ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                        {biasPassed ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
                        {biasPassed ? 'Bias Gate Passed' : `Bias Flagged: ${d.biasAudit.flags.join(' ')}`}
                      </span>
                      <span className="text-slate-500">Clarity: {d.audit.accessibilityNotes}</span>
                    </div>
                    {d.biasAudit?.warnings && d.biasAudit.warnings.length > 0 && (
                      <p className="text-[11px] text-amber-600 dark:text-amber-300">
                        Clarity Advisory: {d.biasAudit.warnings.join(' ')}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
