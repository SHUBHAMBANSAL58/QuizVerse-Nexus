import {
  ArrowDown,
  ArrowUp,
  Download,
  FileCode2,
  Play,
  Plus,
  RotateCcw,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import {
  addNotebookCell,
  createNotebookFromTemplate,
  exportNotebookAsIpynb,
  moveNotebookCell,
  NOTEBOOK_TEMPLATES,
  parseIpynbFile,
  parsePlotPayloads,
  removeNotebookCell,
  type NotebookCell,
  type NotebookPlotPayload,
} from '../lib/scientificNotebook';

type KernelStatus = 'idle' | 'loading' | 'ready' | 'running' | 'error';

function SafeVectorPlot({ plot }: { plot: NotebookPlotPayload }) {
  const width = 560;
  const height = 250;
  const padL = 48;
  const padR = 18;
  const padT = 22;
  const padB = 36;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const { minX, maxX, minY, maxY } = useMemo(() => {
    const allPts = plot.series.flatMap((s) => s.points);
    if (allPts.length === 0) return { minX: 0, maxX: 1, minY: 0, maxY: 1 };
    let loX = Infinity;
    let hiX = -Infinity;
    let loY = Infinity;
    let hiY = -Infinity;
    for (const pt of allPts) {
      if (pt.x < loX) loX = pt.x;
      if (pt.x > hiX) hiX = pt.x;
      if (pt.y < loY) loY = pt.y;
      if (pt.y > hiY) hiY = pt.y;
    }
    if (plot.kind === 'bar') {
      loY = Math.min(0, loY);
    }
    if (hiX === loX) {
      loX -= 1;
      hiX += 1;
    }
    if (hiY === loY) {
      loY -= 1;
      hiY += 1;
    }
    const yPad = (hiY - loY) * 0.08;
    return { minX: loX, maxX: hiX, minY: loY - yPad, maxY: hiY + yPad };
  }, [plot]);

  const mapX = (x: number) => padL + ((x - minX) / (maxX - minX)) * innerW;
  const mapY = (y: number) => padT + innerH - ((y - minY) / (maxY - minY)) * innerH;

  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => minX + t * (maxX - minX));
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => minY + t * (maxY - minY));

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950 p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-100">{plot.title}</p>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300">
          {plot.series.map((s) => (
            <span key={s.name} className="inline-flex items-center gap-1.5">
              <span className="inline-block w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: s.color }} />
              {s.name}
            </span>
          ))}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto max-h-64 block"
        role="img"
        aria-label={plot.title}
      >
        {/* Grid lines */}
        {yTicks.map((yt, i) => {
          const yPx = mapY(yt);
          return (
            <g key={`y-${i}`}>
              <line x1={padL} y1={yPx} x2={width - padR} y2={yPx} stroke="#1E293B" strokeDasharray="3 3" />
              <text x={padL - 6} y={yPx + 3} textAnchor="end" fontSize="10" fill="#94A3B8">
                {yt.toFixed(2)}
              </text>
            </g>
          );
        })}
        {xTicks.map((xt, i) => {
          const xPx = mapX(xt);
          return (
            <g key={`x-${i}`}>
              <line x1={xPx} y1={padT} x2={xPx} y2={height - padB} stroke="#1E293B" strokeDasharray="3 3" />
              <text x={xPx} y={height - padB + 14} textAnchor="middle" fontSize="10" fill="#94A3B8">
                {xt.toFixed(1)}
              </text>
            </g>
          );
        })}

        {/* Axes */}
        <line x1={padL} y1={padT} x2={padL} y2={height - padB} stroke="#475569" strokeWidth="1.2" />
        <line x1={padL} y1={height - padB} x2={width - padR} y2={height - padB} stroke="#475569" strokeWidth="1.2" />

        {/* Data Series */}
        {plot.series.map((s) => {
          if (plot.kind === 'bar') {
            const barW = Math.max(8, Math.min(34, innerW / Math.max(1, s.points.length * 1.8)));
            const baseY = mapY(Math.max(minY, 0));
            return (
              <g key={s.name}>
                {s.points.map((pt, pIdx) => {
                  const cx = mapX(pt.x);
                  const cy = mapY(pt.y);
                  const h = Math.max(1, Math.abs(baseY - cy));
                  return (
                    <rect
                      key={pIdx}
                      x={cx - barW / 2}
                      y={Math.min(cy, baseY)}
                      width={barW}
                      height={h}
                      rx={2}
                      fill={s.color}
                      fillOpacity={0.85}
                    />
                  );
                })}
              </g>
            );
          }

          if (plot.kind === 'scatter') {
            return (
              <g key={s.name}>
                {s.points.map((pt, pIdx) => (
                  <circle key={pIdx} cx={mapX(pt.x)} cy={mapY(pt.y)} r={3.5} fill={s.color} />
                ))}
              </g>
            );
          }

          const d = s.points
            .map((pt, pIdx) => `${pIdx === 0 ? 'M' : 'L'} ${mapX(pt.x).toFixed(2)} ${mapY(pt.y).toFixed(2)}`)
            .join(' ');
          return (
            <g key={s.name}>
              <path d={d} fill="none" stroke={s.color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              {s.points.length <= 40 &&
                s.points.map((pt, pIdx) => (
                  <circle key={pIdx} cx={mapX(pt.x)} cy={mapY(pt.y)} r={2.4} fill={s.color} />
                ))}
            </g>
          );
        })}

        <text x={width / 2} y={height - 6} textAnchor="middle" fontSize="10" fill="#CBD5E1">
          {plot.xLabel}
        </text>
      </svg>
    </div>
  );
}

function renderInlineMarkdown(text: string) {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, i) =>
    part.startsWith('`') && part.endsWith('`') && part.length > 2 ? (
      <code
        key={i}
        className="rounded bg-slate-200/80 dark:bg-slate-800 px-1 py-0.5 font-mono-tabular text-[11px] text-blue-700 dark:text-sky-300"
      >
        {part.slice(1, -1)}
      </code>
    ) : (
      <span key={i}>{part}</span>
    ),
  );
}

function SafeMarkdownView({ source }: { source: string }) {
  const lines = source.split('\n');
  return (
    <div className="space-y-1.5 text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return null;
        if (trimmed.startsWith('### ')) {
          return (
            <h4 key={idx} className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              {renderInlineMarkdown(trimmed.slice(4))}
            </h4>
          );
        }
        if (trimmed.startsWith('## ')) {
          return (
            <h3 key={idx} className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              {renderInlineMarkdown(trimmed.slice(3))}
            </h3>
          );
        }
        if (trimmed.startsWith('# ')) {
          return (
            <h2 key={idx} className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              {renderInlineMarkdown(trimmed.slice(2))}
            </h2>
          );
        }
        return <p key={idx}>{renderInlineMarkdown(trimmed)}</p>;
      })}
    </div>
  );
}

export function ScientificComputingStudio() {
  const [templateId, setTemplateId] = useState(NOTEBOOK_TEMPLATES[0].id);
  const [cells, setCells] = useState<NotebookCell[]>(() => createNotebookFromTemplate(NOTEBOOK_TEMPLATES[0].id));
  const [editingMarkdownId, setEditingMarkdownId] = useState<string | null>(null);
  const [kernelStatus, setKernelStatus] = useState<KernelStatus>('idle');
  const [kernelMessage, setKernelMessage] = useState('Click Run on any cell to initialize Pyodide (Python 3.12 WASM)');
  const [execCounter, setExecCounter] = useState(1);
  const [importError, setImportError] = useState('');

  const workerRef = useRef<Worker | null>(null);
  const execCounterRef = useRef(1);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const queueResolversRef = useRef<Map<string, () => void>>(new Map());

  const spawnWorker = useCallback(() => {
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
    if (typeof Worker === 'undefined') {
      setKernelStatus('error');
      setKernelMessage('Web Workers are unavailable in this browser environment.');
      return null;
    }

    const w = new Worker('/pyodide-worker.js');
    w.onmessage = (event) => {
      const msg = event.data as Record<string, unknown>;
      if (msg.type === 'status') {
        setKernelStatus((msg.status as KernelStatus) || 'ready');
        setKernelMessage(String(msg.message || ''));
      } else if (msg.type === 'reset_ok') {
        setKernelStatus('ready');
        setKernelMessage('Python 3.12 (Pyodide WASM) namespace cleared');
      } else if (msg.type === 'result') {
        const cellId = String(msg.id || '');
        const ok = Boolean(msg.ok);
        const stdout = String(msg.stdout || '');
        const stderr = String(msg.stderr || '');
        const durationMs = typeof msg.durationMs === 'number' ? msg.durationMs : null;
        const safePlots = parsePlotPayloads(msg.plots);
        const currentCount = execCounterRef.current++;
        setExecCounter(currentCount + 1);

        setCells((prev) =>
          prev.map((c) =>
            c.id === cellId
              ? {
                  ...c,
                  status: ok ? 'ok' : 'error',
                  executionCount: currentCount,
                  stdout,
                  stderr,
                  plots: safePlots,
                  durationMs,
                }
              : c,
          ),
        );

        const resolver = queueResolversRef.current.get(cellId);
        if (resolver) {
          queueResolversRef.current.delete(cellId);
          resolver();
        }
      }
    };
    w.onerror = () => {
      setKernelStatus('error');
      setKernelMessage('Pyodide Web Worker encountered an unexpected error.');
    };
    workerRef.current = w;
    return w;
  }, []);

  useEffect(() => {
    return () => {
      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
      }
    };
  }, []);

  const runCell = useCallback(
    (cell: NotebookCell): Promise<void> => {
      if (cell.kind === 'markdown') {
        setEditingMarkdownId(null);
        return Promise.resolve();
      }
      const w = workerRef.current || spawnWorker();
      if (!w) return Promise.resolve();

      setCells((prev) =>
        prev.map((c) =>
          c.id === cell.id
            ? { ...c, status: 'running', stdout: '', stderr: '', plots: [] }
            : c,
        ),
      );

      return new Promise<void>((resolve) => {
        queueResolversRef.current.set(cell.id, resolve);
        w.postMessage({ type: 'execute', id: cell.id, code: cell.source });
      });
    },
    [spawnWorker],
  );

  const handleRunAll = async () => {
    for (const cell of cells) {
      if (cell.kind === 'code') {
        // sequential kernel execution matching Jupyter notebooks
        await runCell(cell);
      }
    }
  };

  const handleRestartKernel = () => {
    queueResolversRef.current.clear();
    execCounterRef.current = 1;
    setExecCounter(1);
    const w = spawnWorker();
    if (w) {
      setKernelStatus('loading');
      setKernelMessage('Restarting Pyodide Python 3.12 kernel...');
      w.postMessage({ type: 'init' });
    }
    setCells((prev) =>
      prev.map((c) => ({
        ...c,
        status: 'idle',
        executionCount: null,
        stdout: '',
        stderr: '',
        plots: [],
        durationMs: null,
      })),
    );
  };

  const handleTemplateSelect = (nextTplId: string) => {
    setTemplateId(nextTplId);
    setCells(createNotebookFromTemplate(nextTplId));
    setEditingMarkdownId(null);
    setImportError('');
  };

  const handleExportIpynb = () => {
    const tpl = NOTEBOOK_TEMPLATES.find((t) => t.id === templateId);
    const json = exportNotebookAsIpynb(tpl?.title || 'Research Notebook', cells);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${templateId || 'scientific-notebook'}.ipynb`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportIpynb = async (e: ChangeEvent<HTMLInputElement>) => {
    setImportError('');
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseIpynbFile(text);
      if (!parsed.ok) {
        setImportError(parsed.error);
        return;
      }
      setCells(parsed.cells);
    } catch {
      setImportError('Unable to read selected .ipynb file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleEditorKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>, cell: NotebookCell) => {
    if (e.key === 'Enter' && e.shiftKey) {
      e.preventDefault();
      void runCell(cell);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const next = `${cell.source.slice(0, start)}  ${cell.source.slice(end)}`;
      setCells((prev) => prev.map((c) => (c.id === cell.id ? { ...c, source: next } : c)));
      window.requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + 2;
      });
    }
  };

  const statusTone =
    kernelStatus === 'ready'
      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
      : kernelStatus === 'error'
        ? 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
        : kernelStatus === 'loading' || kernelStatus === 'running'
          ? 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-sky-300'
          : 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300';

  return (
    <section
      aria-label="Scientific Computing Studio (Pyodide)"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-6 space-y-5"
    >
      {/* Header & Kernel Toolbar */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold text-blue-600 dark:text-sky-400">
            JupyterLite-Style Browser Kernel · Isolated Web Worker
          </p>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Terminal className="w-5 h-5 text-blue-600 dark:text-sky-400" />
            Scientific Computing Studio (Pyodide)
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Execute Python code blocks via WebAssembly, plot quantitative curves with <code className="font-mono-tabular">qvn_plot(...)</code> or <code className="font-mono-tabular">matplotlib</code>, and import/export <code className="font-mono-tabular">.ipynb</code> notebooks.
          </p>
        </div>

        <div className={`rounded-lg border px-3 py-1.5 text-xs font-mono-tabular ${statusTone}`}>
          {kernelMessage}
        </div>
      </div>

      {/* Notebook Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="sci-template-select" className="text-xs font-medium text-slate-500">
            Notebook
          </label>
          <select
            id="sci-template-select"
            value={templateId}
            onChange={(e) => handleTemplateSelect(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100"
          >
            {NOTEBOOK_TEMPLATES.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {tpl.title}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void handleRunAll()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            Run All Cells
          </button>

          <button
            type="button"
            onClick={handleRestartKernel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restart Kernel
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCells((prev) => addNotebookCell(prev, 'code'))}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Plus className="w-3.5 h-3.5" />
            Code Cell
          </button>
          <button
            type="button"
            onClick={() => setCells((prev) => addNotebookCell(prev, 'markdown'))}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <FileCode2 className="w-3.5 h-3.5" />
            Markdown
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".ipynb,application/json"
            className="hidden"
            onChange={(e) => void handleImportIpynb(e)}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Upload className="w-3.5 h-3.5" />
            Import .ipynb
          </button>
          <button
            type="button"
            onClick={handleExportIpynb}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Download className="w-3.5 h-3.5" />
            Export .ipynb
          </button>
        </div>
      </div>

      {importError && (
        <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
          {importError}
        </div>
      )}

      {/* Notebook Cells */}
      <div className="space-y-4">
        {cells.map((cell, idx) => {
          const isEditingMd = cell.kind === 'markdown' && editingMarkdownId === cell.id;
          return (
            <div
              key={cell.id}
              data-testid={`notebook-cell-${idx + 1}`}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 overflow-hidden"
            >
              {/* Cell Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-3 py-2 bg-slate-100/80 dark:bg-slate-900">
                <div className="flex items-center gap-2 font-mono-tabular text-xs">
                  <span className="font-semibold text-blue-600 dark:text-sky-400">
                    {cell.kind === 'markdown'
                      ? 'MD'
                      : cell.status === 'running'
                        ? 'In [*]'
                        : cell.executionCount !== null
                          ? `In [${cell.executionCount}]`
                          : 'In [ ]'}
                  </span>
                  <span className="text-slate-500">Cell {idx + 1}</span>
                  {cell.durationMs !== null && (
                    <span className="text-slate-400">· {cell.durationMs}ms</span>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  {cell.kind === 'code' ? (
                    <button
                      type="button"
                      aria-label={`Run cell ${idx + 1}`}
                      onClick={() => void runCell(cell)}
                      disabled={cell.status === 'running'}
                      className="inline-flex items-center gap-1 rounded bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-2.5 py-1 text-[11px] font-semibold text-white"
                    >
                      <Play className="w-3 h-3" />
                      Run
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label={isEditingMd ? `Preview markdown cell ${idx + 1}` : `Edit markdown cell ${idx + 1}`}
                      onClick={() => setEditingMarkdownId(isEditingMd ? null : cell.id)}
                      className="rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold"
                    >
                      {isEditingMd ? 'Render' : 'Edit'}
                    </button>
                  )}

                  <button
                    type="button"
                    aria-label={`Move cell ${idx + 1} up`}
                    disabled={idx === 0}
                    onClick={() => setCells((prev) => moveNotebookCell(prev, cell.id, 'up'))}
                    className="p-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move cell ${idx + 1} down`}
                    disabled={idx === cells.length - 1}
                    onClick={() => setCells((prev) => moveNotebookCell(prev, cell.id, 'down'))}
                    className="p-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete cell ${idx + 1}`}
                    disabled={cells.length <= 1}
                    onClick={() => setCells((prev) => removeNotebookCell(prev, cell.id))}
                    className="p-1 rounded border border-slate-300 dark:border-slate-700 text-red-500 disabled:opacity-40"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {/* Cell Body */}
              <div className="p-3 space-y-3">
                {cell.kind === 'markdown' && !isEditingMd ? (
                  <SafeMarkdownView source={cell.source} />
                ) : (
                  <textarea
                    rows={Math.max(3, Math.min(10, cell.source.split('\n').length))}
                    aria-label={cell.kind === 'code' ? `Python code cell ${idx + 1}` : `Markdown source cell ${idx + 1}`}
                    value={cell.source}
                    onKeyDown={(e) => cell.kind === 'code' && handleEditorKeyDown(e, cell)}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCells((prev) => prev.map((c) => (c.id === cell.id ? { ...c, source: val } : c)));
                    }}
                    spellCheck={false}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#060913] p-3 font-mono-tabular text-xs text-slate-900 dark:text-slate-100 leading-relaxed focus:border-blue-500 focus:outline-none"
                  />
                )}

                {/* Cell Output */}
                {cell.kind === 'code' && (cell.stdout || cell.stderr || cell.plots.length > 0) && (
                  <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-3">
                    {cell.stdout && (
                      <pre
                        data-testid={`cell-stdout-${idx + 1}`}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-900 px-3 py-2 font-mono-tabular text-xs text-emerald-300 whitespace-pre-wrap overflow-x-auto"
                      >
                        {cell.stdout}
                      </pre>
                    )}

                    {cell.stderr && (
                      <pre
                        role="alert"
                        className="rounded-lg border border-red-500/40 bg-red-950/60 px-3 py-2 font-mono-tabular text-xs text-red-300 whitespace-pre-wrap overflow-x-auto"
                      >
                        {cell.stderr}
                      </pre>
                    )}

                    {cell.plots.map((plot) =>
                      plot.kind === 'png_base64' && plot.pngBase64 ? (
                        <div
                          key={plot.id}
                          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-3 space-y-2"
                        >
                          <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">{plot.title}</p>
                          <img
                            src={`data:image/png;base64,${plot.pngBase64}`}
                            alt={plot.title}
                            className="max-w-full h-auto rounded border border-slate-200 dark:border-slate-800"
                          />
                        </div>
                      ) : (
                        <SafeVectorPlot key={plot.id} plot={plot} />
                      ),
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <p className="text-[11px] text-slate-500">
        Tip: Press <kbd className="rounded border border-slate-300 dark:border-slate-700 px-1 font-mono-tabular">Shift + Enter</kbd> inside any Python cell to run it. Execution counter next: [{execCounter}].
      </p>
    </section>
  );
}
