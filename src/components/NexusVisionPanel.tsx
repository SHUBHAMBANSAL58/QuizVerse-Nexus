import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Image as ImageIcon,
  Layers,
  Sparkles,
  StickyNote,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import { apiFetch } from '../utils/api';
import type { DifficultyLevel, QuestionOption } from '../types/quiz';

export interface NexusVisionQuizComponent {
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
}

export interface NexusVisionResponse {
  diagramType: string;
  summary: string;
  extractedElements: Array<{ label: string; role: string; observation: string }>;
  detectedConcepts: string[];
  confidenceLevel: 'high' | 'medium' | 'low';
  uncertaintyNotice: string;
  visualQuizComponents: NexusVisionQuizComponent[];
  model: string;
}

interface NexusVisionPanelProps {
  isOpen: boolean;
  topicHint?: string;
  onClose: () => void;
  onInsertToNotes?: (snippet: string) => void;
}

export function NexusVisionPanel({
  isOpen,
  topicHint,
  onClose,
  onInsertToNotes,
}: NexusVisionPanelProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string>('');
  const [mimeType, setMimeType] = useState<string>('image/png');
  const [fileName, setFileName] = useState<string>('');
  const [focusPrompt, setFocusPrompt] = useState<string>('');
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<NexusVisionResponse | null>(null);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, string>>({});
  const [checkedComponents, setCheckedComponents] = useState<Record<string, boolean>>({});
  const [notesSavedMsg, setNotesSavedMsg] = useState('');

  if (!isOpen) return null;

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    setNotesSavedMsg('');
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Unsupported file format. Please upload a PNG, JPEG, or WebP diagram or scientific illustration.');
      return;
    }
    if (file.size > 4_000_000) {
      setError('Image exceeds 4 MB limit. Please upload a smaller diagram.');
      return;
    }

    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = '';
    const chunk = 8192;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    const b64 = btoa(binary);
    setImageBase64(b64);
    setMimeType(file.type);
    setFileName(file.name);
    setPreviewUrl(`data:${file.type};base64,${b64}`);
    setResult(null);
    setSelectedAnswers({});
    setCheckedComponents({});
  };

  const handleAnalyze = async () => {
    if (!imageBase64) {
      setError('Upload a diagram, chart, or scientific illustration before analyzing.');
      return;
    }
    setAnalyzing(true);
    setError('');
    setNotesSavedMsg('');
    try {
      const res = await apiFetch<{ analysis: NexusVisionResponse }>('/api/multimodal/vision-analyze', {
        method: 'POST',
        body: JSON.stringify({
          imageBase64,
          mimeType,
          topicHint: topicHint || undefined,
          focusPrompt: focusPrompt.trim() || undefined,
        }),
      });
      setResult(res.analysis);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nexus Vision interpretation failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleCopyInsightsToNotes = () => {
    if (!result || !onInsertToNotes) return;
    const lines = [
      `[Nexus Vision · ${result.diagramType.replace(/_/g, ' ')}]`,
      result.summary,
      result.extractedElements.length > 0
        ? `Key Elements: ${result.extractedElements.map((e) => `${e.label} (${e.role})`).join(', ')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');
    onInsertToNotes(lines);
    setNotesSavedMsg('Copied visual interpretation into Quick Notes.');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="nexus-vision-title"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/75 p-4"
    >
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1424] p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <h2
              id="nexus-vision-title"
              className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2"
            >
              <Eye className="w-5 h-5 text-blue-500" />
              Nexus Vision — Multimodal Schematic &amp; Chart Lab
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Upload diagrams, charts, or scientific illustrations for real-time multimodal interpretation and interactive visual quiz components.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close Nexus Vision"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-5 space-y-3">
            <label className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/50 p-4 text-center cursor-pointer hover:border-blue-500 transition-colors">
              <Upload className="w-5 h-5 text-blue-500" />
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {fileName ? `Replace: ${fileName}` : 'Upload Diagram or Scientific Visual'}
              </span>
              <span className="text-[11px] text-slate-500">PNG, JPEG, or WebP · up to 4 MB</span>
              <input
                type="file"
                aria-label="Upload diagram or scientific illustration"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  void handleFileSelected(file);
                }}
                className="hidden"
              />
            </label>

            {previewUrl && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950/30 p-2">
                <img
                  src={previewUrl}
                  alt="Uploaded diagram preview"
                  className="max-h-48 w-full object-contain rounded"
                />
              </div>
            )}
          </div>

          <div className="md:col-span-7 space-y-3">
            <div>
              <label htmlFor="vision-focus-prompt" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Interpretation Focus (optional)
              </label>
              <textarea
                id="vision-focus-prompt"
                rows={3}
                value={focusPrompt}
                onChange={(e) => setFocusPrompt(e.target.value)}
                placeholder="e.g. Identify the axis units, trace signal flow between components, or test phase equilibrium interpretation."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={analyzing || !imageBase64}
                onClick={() => void handleAnalyze()}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {analyzing ? 'Interpreting Visual...' : 'Interpret & Generate Visual Quiz'}
              </button>

              {result && onInsertToNotes && (
                <button
                  type="button"
                  onClick={handleCopyInsightsToNotes}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <StickyNote className="w-3.5 h-3.5" />
                  Save to Quick Notes
                </button>
              )}
            </div>

            {notesSavedMsg && (
              <p className="text-xs text-emerald-600 dark:text-emerald-400">{notesSavedMsg}</p>
            )}

            {error && (
              <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}
          </div>
        </div>

        {result && (
          <div className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono-tabular font-semibold uppercase text-blue-600 dark:text-sky-400">
                {result.diagramType.replace(/_/g, ' ')} · Confidence: {result.confidenceLevel}
              </span>
              <span className="font-mono-tabular text-[11px] text-slate-500">{result.model}</span>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 p-3.5 space-y-2">
              <p className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5 text-blue-500" />
                Real-Time Schematic &amp; Chart Interpretation
              </p>
              <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{result.summary}</p>
              {result.detectedConcepts.length > 0 && (
                <p className="text-[11px] font-mono-tabular text-slate-500">
                  Concepts: {result.detectedConcepts.join(' · ')}
                </p>
              )}
            </div>

            {result.extractedElements.length > 0 && (
              <div className="space-y-2">
                <p className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-sky-500" />
                  Extracted Diagram Components &amp; Labels ({result.extractedElements.length})
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {result.extractedElements.map((el, idx) => (
                    <div key={`${el.label}-${idx}`} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 space-y-0.5">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {el.label} <span className="font-normal text-slate-500">({el.role})</span>
                      </p>
                      <p className="text-slate-600 dark:text-slate-400">{el.observation}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-800 dark:text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{result.uncertaintyNotice}</span>
            </div>

            {result.visualQuizComponents.length > 0 && (
              <div className="space-y-3">
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  Generated Visual Quiz Components ({result.visualQuizComponents.length})
                </p>
                {result.visualQuizComponents.map((comp, idx) => {
                  const chosen = selectedAnswers[comp.id] || '';
                  const checked = Boolean(checkedComponents[comp.id]);
                  const isCorrect = chosen === comp.correctAnswer;
                  return (
                    <div key={comp.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono-tabular text-[11px] text-blue-600 dark:text-sky-400">
                          Visual Component #{idx + 1} · {comp.cognitiveLevel} · {comp.difficulty}
                        </span>
                        <span className="text-[11px] text-slate-500">Cue: {comp.visualCue}</span>
                      </div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{comp.title}</p>

                      <div className="space-y-1.5">
                        {comp.options.map((opt) => (
                          <label
                            key={opt.id}
                            className={`flex items-center gap-2 rounded-lg border p-2.5 cursor-pointer ${
                              chosen === opt.id
                                ? 'border-blue-600 bg-blue-500/10 text-slate-900 dark:text-white'
                                : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <input
                              type="radio"
                              name={`vision-${comp.id}`}
                              value={opt.id}
                              checked={chosen === opt.id}
                              onChange={() => {
                                setSelectedAnswers((prev) => ({ ...prev, [comp.id]: opt.id }));
                                setCheckedComponents((prev) => ({ ...prev, [comp.id]: false }));
                              }}
                              className="accent-blue-600"
                            />
                            <span className="font-mono-tabular uppercase text-[11px] text-slate-400">{opt.id}.</span>
                            <span>{opt.text}</span>
                          </label>
                        ))}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <button
                          type="button"
                          disabled={!chosen}
                          onClick={() => setCheckedComponents((prev) => ({ ...prev, [comp.id]: true }))}
                          className="rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          Check Visual Understanding
                        </button>
                      </div>

                      {checked && (
                        <div
                          className={`rounded-lg border p-3 space-y-1 ${
                            isCorrect
                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                              : 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          <p className="font-semibold flex items-center gap-1.5">
                            {isCorrect ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                            {isCorrect ? 'Correct interpretation!' : `Expected option ${comp.correctAnswer.toUpperCase()}`}
                          </p>
                          <p>{comp.explanation}</p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
