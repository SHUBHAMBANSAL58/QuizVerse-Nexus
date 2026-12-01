export interface NotebookPlotSeries {
  name: string;
  color: string;
  points: Array<{ x: number; y: number }>;
}

export interface NotebookPlotPayload {
  id: string;
  kind: 'line' | 'bar' | 'scatter' | 'png_base64';
  title: string;
  xLabel: string;
  yLabel: string;
  series: NotebookPlotSeries[];
  pngBase64?: string;
}

export interface NotebookCell {
  id: string;
  kind: 'code' | 'markdown';
  source: string;
  executionCount: number | null;
  status: 'idle' | 'queued' | 'running' | 'ok' | 'error';
  stdout: string;
  stderr: string;
  plots: NotebookPlotPayload[];
  durationMs: number | null;
}

export interface NotebookTemplate {
  id: string;
  title: string;
  subtitle: string;
  cells: Array<{ kind: 'code' | 'markdown'; source: string }>;
}

const VALID_HEX_RE = /^#[0-9a-fA-F]{6}$/;
const SAFE_BASE64_RE = /^[A-Za-z0-9+/=\s]+$/;

export const NOTEBOOK_TEMPLATES: NotebookTemplate[] = [
  {
    id: 'irt_psychometrics',
    title: '2PL Item Characteristic Curves (IRT)',
    subtitle: 'Compute logistic response probabilities P(theta) and Fisher Item Information across ability logits.',
    cells: [
      {
        kind: 'markdown',
        source: '# 2PL Item Response Theory Calibration\nExplore how item slope `a` (discrimination) and threshold `b` (difficulty) shape probability and Fisher information curves.',
      },
      {
        kind: 'code',
        source: `import math

def p_2pl(theta, a, b):
    return 1.0 / (1.0 + math.exp(-a * (theta - b)))

thetas = [round(-3.0 + i * 0.25, 2) for i in range(25)]
easy_item = [{"x": t, "y": round(p_2pl(t, a=1.1, b=-0.9), 4)} for t in thetas]
hard_item = [{"x": t, "y": round(p_2pl(t, a=2.1, b=0.8), 4)} for t in thetas]
info_hard = [
    {"x": t, "y": round((2.1 ** 2) * p_2pl(t, 2.1, 0.8) * (1 - p_2pl(t, 2.1, 0.8)), 4)}
    for t in thetas
]

print(f"Peak Fisher Info (a=2.1, b=0.8): {max(pt['y'] for pt in info_hard):.3f}")
qvn_plot(
    title="2PL Item Characteristic & Information Curves",
    x_label="Ability (theta logits)",
    y_label="Probability / Fisher Info",
    kind="line",
    series=[
        {"name": "Item 1 P(theta) [a=1.1, b=-0.9]", "color": "#38BDF8", "points": easy_item},
        {"name": "Item 2 P(theta) [a=2.1, b=0.8]", "color": "#10B981", "points": hard_item},
        {"name": "Item 2 Fisher Info I(theta)", "color": "#F59E0B", "points": info_hard},
    ],
)`,
      },
    ],
  },
  {
    id: 'cohort_zscores',
    title: 'Cohort Score Distribution & Z-Scores',
    subtitle: 'Analyze assessment sample percentiles, standard deviation, and binned mastery histogram.',
    cells: [
      {
        kind: 'markdown',
        source: '# Cohort Mastery Histogram & Z-Score Summary\nCompute central tendency, sample dispersion, and score bucket counts directly in Python.',
      },
      {
        kind: 'code',
        source: `import statistics

scores = [54, 61, 63, 68, 72, 74, 75, 78, 79, 81, 83, 85, 88, 91, 94, 96]
mean = statistics.mean(scores)
stdev = statistics.stdev(scores)

bins = [(50, 60), (60, 70), (70, 80), (80, 90), (90, 100)]
hist = [
    {"x": lo + 5, "y": sum(1 for s in scores if lo <= s < hi or (hi == 100 and s == 100))}
    for lo, hi in bins
]

print(f"N={len(scores)} | Mean={mean:.2f}% | SD={stdev:.2f}% | Median={statistics.median(scores):.1f}%")
print("Top score z-score:", round((max(scores) - mean) / stdev, 3))

qvn_plot(
    title="Cohort Assessment Score Bins",
    x_label="Score Midpoint (%)",
    y_label="Learner Count",
    kind="bar",
    series=[{"name": "Cohort Frequency", "color": "#6366F1", "points": hist}],
)`,
      },
    ],
  },
  {
    id: 'matplotlib_oscillator',
    title: 'Damped Oscillator (Matplotlib)',
    subtitle: 'Integrate a damped harmonic oscillator in Python and render both vector and Matplotlib PNG plots.',
    cells: [
      {
        kind: 'markdown',
        source: '# Damped Harmonic Oscillator (Matplotlib)\nExecutes real `matplotlib.pyplot` inside Pyodide WebAssembly and captures PNG output safely.',
      },
      {
        kind: 'code',
        source: `import math
import matplotlib.pyplot as plt

ts = [i * 0.1 for i in range(80)]
xs = [math.exp(-0.22 * t) * math.cos(3.2 * t) for t in ts]

plt.figure(figsize=(6.4, 3.2), dpi=120)
plt.plot(ts, xs, color="#38BDF8", linewidth=2, label="x(t) = e^(-0.22t) cos(3.2t)")
plt.axhline(0, color="#64748B", linewidth=0.8, linestyle="--")
plt.title("Underdamped Harmonic Response")
plt.xlabel("Time (s)")
plt.ylabel("Displacement (m)")
plt.legend(loc="upper right", fontsize=8)
plt.grid(alpha=0.25)
plt.tight_layout()

print(f"Final displacement at t={ts[-1]:.1f}s: {xs[-1]:.4f} m")`,
      },
    ],
  },
];

export function parsePlotPayloads(rawPlots: unknown): NotebookPlotPayload[] {
  if (!Array.isArray(rawPlots)) return [];
  const valid: NotebookPlotPayload[] = [];
  rawPlots.slice(0, 12).forEach((item, idx) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return;
    const p = item as Record<string, unknown>;
    const kind = p.kind;
    if (kind === 'png_base64') {
      const b64 = typeof p.pngBase64 === 'string' ? p.pngBase64.replace(/\s+/g, '') : '';
      if (!b64 || !SAFE_BASE64_RE.test(b64) || b64.length > 2_000_000) return;
      valid.push({
        id: typeof p.id === 'string' ? p.id : `plot-${idx}`,
        kind: 'png_base64',
        title: typeof p.title === 'string' && p.title.trim() ? p.title.slice(0, 100) : 'Matplotlib Figure',
        xLabel: typeof p.xLabel === 'string' ? p.xLabel.slice(0, 60) : '',
        yLabel: typeof p.yLabel === 'string' ? p.yLabel.slice(0, 60) : '',
        series: [],
        pngBase64: b64,
      });
      return;
    }
    if (kind !== 'line' && kind !== 'bar' && kind !== 'scatter') return;
    const rawSeries = Array.isArray(p.series) ? p.series : [];
    const series: NotebookPlotSeries[] = [];
    rawSeries.slice(0, 8).forEach((s, sIdx) => {
      if (!s || typeof s !== 'object') return;
      const sr = s as Record<string, unknown>;
      const ptsRaw = Array.isArray(sr.points) ? sr.points : [];
      const points = ptsRaw
        .slice(0, 500)
        .filter((pt): pt is { x: number; y: number } => {
          if (!pt || typeof pt !== 'object') return false;
          const ptRec = pt as Record<string, unknown>;
          return (
            typeof ptRec.x === 'number' &&
            Number.isFinite(ptRec.x) &&
            typeof ptRec.y === 'number' &&
            Number.isFinite(ptRec.y)
          );
        })
        .map((pt) => ({ x: Number(pt.x), y: Number(pt.y) }));
      if (points.length === 0) return;
      series.push({
        name: typeof sr.name === 'string' && sr.name.trim() ? sr.name.slice(0, 80) : `Series ${sIdx + 1}`,
        color: typeof sr.color === 'string' && VALID_HEX_RE.test(sr.color) ? sr.color : '#38BDF8',
        points,
      });
    });
    if (series.length === 0) return;
    valid.push({
      id: typeof p.id === 'string' ? p.id : `plot-${idx}`,
      kind,
      title: typeof p.title === 'string' && p.title.trim() ? p.title.slice(0, 100) : 'Data Plot',
      xLabel: typeof p.xLabel === 'string' ? p.xLabel.slice(0, 60) : 'X',
      yLabel: typeof p.yLabel === 'string' ? p.yLabel.slice(0, 60) : 'Y',
      series,
    });
  });
  return valid;
}

export function createNotebookFromTemplate(templateId: string): NotebookCell[] {
  const tpl = NOTEBOOK_TEMPLATES.find((t) => t.id === templateId) || NOTEBOOK_TEMPLATES[0];
  return tpl.cells.map((c, idx) => ({
    id: `cell-${tpl.id}-${idx + 1}`,
    kind: c.kind,
    source: c.source,
    executionCount: null,
    status: 'idle',
    stdout: '',
    stderr: '',
    plots: [],
    durationMs: null,
  }));
}

export function addNotebookCell(
  cells: NotebookCell[],
  kind: 'code' | 'markdown',
  source = '',
): NotebookCell[] {
  const id = `cell-${Date.now().toString(36)}-${cells.length + 1}`;
  return [
    ...cells,
    {
      id,
      kind,
      source: source || (kind === 'code' ? '# Write Python analysis here\nprint("Ready")' : '## Notes\nWrite analytical notes here.'),
      executionCount: null,
      status: 'idle',
      stdout: '',
      stderr: '',
      plots: [],
      durationMs: null,
    },
  ];
}

export function moveNotebookCell(
  cells: NotebookCell[],
  cellId: string,
  direction: 'up' | 'down',
): NotebookCell[] {
  const idx = cells.findIndex((c) => c.id === cellId);
  if (idx === -1) return cells;
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= cells.length) return cells;
  const copy = [...cells];
  const tmp = copy[idx];
  copy[idx] = copy[swapIdx];
  copy[swapIdx] = tmp;
  return copy;
}

export function removeNotebookCell(cells: NotebookCell[], cellId: string): NotebookCell[] {
  if (cells.length <= 1) return cells;
  return cells.filter((c) => c.id !== cellId);
}

export function exportNotebookAsIpynb(title: string, cells: NotebookCell[]): string {
  const doc = {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {
      kernelspec: {
        display_name: 'Python (Pyodide)',
        language: 'python',
        name: 'python3',
      },
      title: title.slice(0, 120),
    },
    cells: cells.map((cell) => {
      const lines = cell.source.split('\n').map((l, idx, arr) => (idx < arr.length - 1 ? `${l}\n` : l));
      if (cell.kind === 'markdown') {
        return {
          cell_type: 'markdown',
          metadata: {},
          source: lines,
        };
      }
      const outputs: Array<Record<string, unknown>> = [];
      if (cell.stdout) {
        outputs.push({
          output_type: 'stream',
          name: 'stdout',
          text: cell.stdout.split('\n').map((l) => `${l}\n`),
        });
      }
      for (const plot of cell.plots) {
        if (plot.kind === 'png_base64' && plot.pngBase64) {
          outputs.push({
            output_type: 'display_data',
            data: { 'image/png': plot.pngBase64 },
            metadata: {},
          });
        }
      }
      return {
        cell_type: 'code',
        execution_count: cell.executionCount,
        metadata: {},
        source: lines,
        outputs,
      };
    }),
  };
  return JSON.stringify(doc, null, 2);
}

export function parseIpynbFile(
  rawJson: string,
): { ok: true; cells: NotebookCell[] } | { ok: false; error: string } {
  if (rawJson.length > 500_000) {
    return { ok: false, error: 'Notebook file exceeds maximum 500KB import size.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Invalid .ipynb JSON format.' };
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as { cells?: unknown }).cells)) {
    return { ok: false, error: 'Notebook JSON must contain a cells array.' };
  }
  const rawCells = (parsed as { cells: unknown[] }).cells.slice(0, 40);
  const imported: NotebookCell[] = [];
  rawCells.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return;
    const c = entry as Record<string, unknown>;
    const cellType = c.cell_type === 'markdown' ? 'markdown' : c.cell_type === 'code' ? 'code' : null;
    if (!cellType) return;
    const srcRaw = c.source;
    const source = Array.isArray(srcRaw)
      ? srcRaw.filter((s): s is string => typeof s === 'string').join('')
      : typeof srcRaw === 'string'
        ? srcRaw
        : '';
    imported.push({
      id: `imported-cell-${idx + 1}`,
      kind: cellType,
      source: source.slice(0, 20_000),
      executionCount: null,
      status: 'idle',
      stdout: '',
      stderr: '',
      plots: [],
      durationMs: null,
    });
  });
  if (imported.length === 0) {
    return { ok: false, error: 'No valid code or markdown cells found in notebook.' };
  }
  return { ok: true, cells: imported };
}
