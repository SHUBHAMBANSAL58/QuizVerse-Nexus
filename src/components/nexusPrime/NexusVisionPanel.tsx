import { Camera, CheckCircle2, Eye, Sparkles, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../utils/api';

interface ExtractedElement {
  label: string;
  role: string;
  observation: string;
}

interface VisualQuizComponent {
  id: string;
  title: string;
  visualCue: string;
  cognitiveLevel: string;
  options: Array<{ id: string; text: string }>;
  correctAnswer: string;
  explanation: string;
  difficulty: 'beginner' | 'intermediate' | 'advanced';
}

interface VisionAnalysisResponse {
  diagramType: string;
  summary: string;
  extractedElements: ExtractedElement[];
  detectedConcepts: string[];
  confidenceLevel: 'high' | 'medium' | 'low';
  uncertaintyNotice: string;
  requiresUserConfirmation: boolean;
  visualQuizComponents: VisualQuizComponent[];
  model: string;
}

interface NexusVisionPanelProps {
  visionAllowed: boolean;
  onDraftQuizCreated?: (quizId: string) => void;
}

export function NexusVisionPanel({ visionAllowed, onDraftQuizCreated }: NexusVisionPanelProps) {
  const [previewDataUrl, setPreviewDataUrl] = useState('');
  const [mimeType, setMimeType] = useState('image/png');
  const [topicHint, setTopicHint] = useState('');
  const [focusPrompt, setFocusPrompt] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [savingQuiz, setSavingQuiz] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [confirmedExtraction, setConfirmedExtraction] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [result, setResult] = useState<VisionAnalysisResponse | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const handleFileSelect = (file: File | null) => {
    if (!file) return;
    setErrorMsg('');
    setSuccessMsg('');
    setResult(null);
    const reader = new FileReader();
    reader.onload = () => {
      setPreviewDataUrl(String(reader.result || ''));
      setMimeType(file.type || 'image/png');
    };
    reader.readAsDataURL(file);
  };

  const handleOpenCamera = async () => {
    if (!visionAllowed) {
      setErrorMsg('Enable "Vision & Camera Analysis" permission in Memory & Permissions first.');
      return;
    }
    setErrorMsg('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      streamRef.current = stream;
      setCameraOpen(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      }, 40);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Camera access was denied or unavailable.');
    }
  };

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      setPreviewDataUrl(canvas.toDataURL('image/jpeg', 0.9));
      setMimeType('image/jpeg');
      setResult(null);
    }
    stopCamera();
  };

  const handleAnalyze = async () => {
    if (!previewDataUrl) return;
    setAnalyzing(true);
    setErrorMsg('');
    setSuccessMsg('');
    setConfirmedExtraction(false);
    try {
      const base64 = previewDataUrl.includes(',') ? previewDataUrl.split(',')[1] : previewDataUrl;
      const res = await apiFetch<VisionAnalysisResponse>('/api/nexus-prime/vision/analyze', {
        method: 'POST',
        body: JSON.stringify({
          imageBase64: base64,
          mimeType,
          topicHint,
          focusPrompt,
        }),
      });
      setResult(res);
      if (!res.requiresUserConfirmation) {
        setConfirmedExtraction(true);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Vision analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSaveDraftQuiz = async () => {
    if (!result || result.visualQuizComponents.length === 0) return;
    setSavingQuiz(true);
    setErrorMsg('');
    try {
      const created = await apiFetch<{ quizId: string }>('/api/nexus-prime/vision/to-questions', {
        method: 'POST',
        body: JSON.stringify({
          title: `Visual Practice: ${topicHint || result.detectedConcepts[0] || result.diagramType}`,
          topic: topicHint || result.detectedConcepts[0] || 'Visual STEM',
          components: result.visualQuizComponents,
        }),
      });
      setSuccessMsg(`Created draft quiz (${created.quizId}) in Quiz Studio with verified answer keys.`);
      onDraftQuizCreated?.(created.quizId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save draft questions.');
    } finally {
      setSavingQuiz(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div>
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
            Multimodal Vision &amp; Diagram Lab
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Upload diagrams, charts, or capture a camera snapshot (strictly opt-in) to extract structured concepts &amp; practice items.
          </p>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div role="status" className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
          {successMsg}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
          <Upload className="w-3.5 h-3.5" />
          Upload Study Image
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => handleFileSelect(e.target.files?.[0] ?? null)}
          />
        </label>

        {!cameraOpen ? (
          <button
            type="button"
            onClick={() => void handleOpenCamera()}
            disabled={!visionAllowed}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <Camera className="w-3.5 h-3.5" />
            Camera Snapshot (Opt-In)
          </button>
        ) : (
          <button
            type="button"
            onClick={stopCamera}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/50 px-3 py-2 text-xs font-semibold text-red-600"
          >
            <X className="w-3.5 h-3.5" />
            Close Camera
          </button>
        )}
      </div>

      {cameraOpen && (
        <div className="rounded-lg border border-slate-300 dark:border-slate-700 bg-black p-2 space-y-2">
          <video ref={videoRef} muted playsInline className="w-full max-h-56 rounded object-contain" />
          <button
            type="button"
            onClick={handleCaptureFrame}
            className="rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-1.5 text-xs font-semibold text-white"
          >
            Capture Frame
          </button>
        </div>
      )}

      {previewDataUrl && (
        <div className="space-y-3">
          <img
            src={previewDataUrl}
            alt="Uploaded study visual preview"
            className="max-h-52 w-full rounded-lg border border-slate-200 dark:border-slate-800 object-contain bg-slate-950"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <input
              type="text"
              value={topicHint}
              onChange={(e) => setTopicHint(e.target.value)}
              placeholder="Subject context (e.g. Thermodynamics)"
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
            />
            <input
              type="text"
              value={focusPrompt}
              onChange={(e) => setFocusPrompt(e.target.value)}
              placeholder="Focus request (e.g. Check axis labels & peaks)"
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
            />
          </div>
          <button
            type="button"
            disabled={analyzing || !visionAllowed}
            onClick={() => void handleAnalyze()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
          >
            <Eye className="w-3.5 h-3.5" />
            {analyzing ? 'Analyzing Visual...' : 'Analyze with Nexus Vision'}
          </button>
        </div>
      )}

      {result && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-slate-900 dark:text-slate-100 capitalize">
              Type: {result.diagramType.replace(/_/g, ' ')}
            </span>
            <span className="font-mono-tabular text-[11px] text-blue-600 dark:text-sky-400">
              Confidence: {result.confidenceLevel} · Model: {result.model}
            </span>
          </div>

          <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{result.summary}</p>

          <div className="rounded border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-800 dark:text-amber-300">
            <strong>Uncertainty Check:</strong> {result.uncertaintyNotice}
          </div>

          {result.extractedElements.length > 0 && (
            <div className="space-y-1">
              <p className="font-semibold text-slate-700 dark:text-slate-200">Extracted Components</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {result.extractedElements.map((el, i) => (
                  <div key={i} className="rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-2">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      {el.label} <span className="text-[10px] text-slate-500">({el.role})</span>
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">{el.observation}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {result.requiresUserConfirmation && (
            <label className="flex items-center gap-2 pt-1 font-medium text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={confirmedExtraction}
                onChange={(e) => setConfirmedExtraction(e.target.checked)}
                className="rounded border-slate-400 accent-blue-600"
              />
              I verified the extracted diagram labels &amp; values against the source visual.
            </label>
          )}

          {result.visualQuizComponents.length > 0 && (
            <button
              type="button"
              disabled={!confirmedExtraction || savingQuiz}
              onClick={() => void handleSaveDraftQuiz()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-white"
            >
              {savingQuiz ? (
                <span>Creating Draft Quiz...</span>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <Sparkles className="w-3.5 h-3.5" />
                  Save {result.visualQuizComponents.length} Visual Question(s) to Studio Draft
                </>
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
