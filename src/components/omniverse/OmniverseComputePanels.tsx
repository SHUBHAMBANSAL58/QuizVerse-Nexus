import {
  BookOpen,
  Calculator,
  CheckCircle2,
  Database,
  GitBranch,
  Play,
  ShieldAlert,
  StepForward,
  Terminal,
} from 'lucide-react';
import { useState } from 'react';
import {
  analyzeScientificCurve,
  compileSourceToKnowledgePipeline,
  parseAndAnalyzeTabularDataset,
  verifyAlgebraicIdentityWithCounterexamples,
} from '../../lib/ascendantCompute';
import {
  createSampleVisualWorkflow,
  executeVisualWorkflowStepwise,
  traceAlgorithmExecution,
  validateVisualWorkflowGraph,
  type VisualProgramGraph,
} from '../../lib/omniverseCharactersAndVisualProg';
import type { User } from '../../types/quiz';
import { apiFetch } from '../../utils/api';

interface OmniverseComputePanelsProps {
  section: 'compute' | 'visual_code';
  user: User | null;
  onRequireAuth: () => void;
  onStateMutated?: () => void;
}

const DEFAULT_CSV = `experiment,voltage_v,current_ma,temp_c
Run_A,2.5,12.4,28.1
Run_B,5.0,24.8,31.4
Run_C,7.5,37.1,35.8
Run_D,10.0,49.9,41.2
Run_E,12.5,62.0,47.5`;

const DEFAULT_SOURCE_TEXT =
  'Quorum consensus protocols require a majority intersection between write and read replica sets so stale reads are prevented. Under an asynchronous network partition, CAP guarantees force a choice between linearizable consistency and continuous availability. Explicit vector clocks establish causal ordering without relying on synchronized physical wall clocks.';

export function OmniverseComputePanels({
  section,
  user,
  onRequireAuth,
  onStateMutated,
}: OmniverseComputePanelsProps) {
  // Scientific Compute & Curve
  const [expression, setExpression] = useState('x^2 + 2*sin(x)');
  const [xMin, setXMin] = useState(0);
  const [xMax, setXMax] = useState(4);
  const [curveResult, setCurveResult] = useState(() =>
    analyzeScientificCurve({ expression: 'x^2 + 2*sin(x)', xMin: 0, xMax: 4, steps: 24 }),
  );

  // Formal Proof & Counterexample Engine
  const [lhs, setLhs] = useState('(x + 1)^2');
  const [rhs, setRhs] = useState('x^2 + 1');
  const [proofResult, setProofResult] = useState(() =>
    verifyAlgebraicIdentityWithCounterexamples({ lhs: '(x + 1)^2', rhs: 'x^2 + 1' }),
  );

  // Data Observatory
  const [rawDataset, setRawDataset] = useState(DEFAULT_CSV);
  const [dataReport, setDataReport] = useState(() => parseAndAnalyzeTabularDataset(DEFAULT_CSV));

  // Knowledge Compiler
  const [kcTitle, setKcTitle] = useState('Distributed Consensus & Causality');
  const [kcText, setKcText] = useState(DEFAULT_SOURCE_TEXT);
  const [compiledKnowledge, setCompiledKnowledge] = useState(() =>
    compileSourceToKnowledgePipeline({ title: 'Distributed Consensus & Causality', sourceText: DEFAULT_SOURCE_TEXT }),
  );

  // Visual Programming & Algorithm Tracer
  const [graph, setGraph] = useState<VisualProgramGraph>(() => createSampleVisualWorkflow());
  const [velocityVal, setVelocityVal] = useState(12);
  const [thresholdVal, setThresholdVal] = useState(100);
  const [injectCycle, setInjectCycle] = useState(false);
  const [activeDebugStep, setActiveDebugStep] = useState<number>(0);
  const [wfSaveMsg, setWfSaveMsg] = useState('');

  const [algoChoice, setAlgoChoice] = useState<'binary_search' | 'fibonacci_recursive' | 'quicksort_partition'>('binary_search');
  const [algoParam, setAlgoParam] = useState(5);
  const [algoTrace, setAlgoTrace] = useState(() => traceAlgorithmExecution('binary_search', 5));
  const [algoStepIdx, setAlgoStepIdx] = useState(0);

  if (section === 'visual_code') {
    const activeGraph: VisualProgramGraph = {
      ...graph,
      nodes: graph.nodes.map((n) => {
        if (n.id === 'n-in') return { ...n, config: { ...n.config, value: velocityVal } };
        if (n.id === 'n-cond') return { ...n, config: { ...n.config, threshold: thresholdVal } };
        return n;
      }),
      edges: injectCycle
        ? [...graph.edges, { id: 'e-cycle', fromNodeId: 'n-math', toNodeId: 'n-in' }]
        : graph.edges,
    };

    const validation = validateVisualWorkflowGraph(activeGraph);
    const execution = executeVisualWorkflowStepwise(activeGraph);
    const currentAlgoFrame = algoTrace.frames[Math.min(algoStepIdx, Math.max(0, algoTrace.frames.length - 1))];

    const handlePersistWorkflow = async () => {
      if (!user) {
        onRequireAuth();
        return;
      }
      setWfSaveMsg('');
      try {
        await apiFetch('/api/omniverse/workflows/execute', {
          method: 'POST',
          body: JSON.stringify({ graph: activeGraph }),
        });
        setWfSaveMsg('Workflow trace saved to Time Machine history.');
        onStateMutated?.();
      } catch (err) {
        setWfSaveMsg(err instanceof Error ? err.message : 'Unable to save workflow.');
      }
    };

    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Typed Visual Programming & Step-Through Debugger */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                Visual Programming Node Studio
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Typed DAG validator &amp; step-through debugger with cycle detection.
              </p>
            </div>
            <GitBranch className="w-5 h-5 text-blue-600 dark:text-sky-400 shrink-0" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Velocity Input (m/s): <span className="font-mono-tabular font-bold">{velocityVal}</span>
              <input
                type="range"
                min={1}
                max={25}
                value={velocityVal}
                onChange={(e) => {
                  setVelocityVal(Number(e.target.value));
                  setActiveDebugStep(0);
                }}
                className="mt-1 w-full accent-blue-600"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Safety Gate Threshold (J): <span className="font-mono-tabular font-bold">{thresholdVal}</span>
              <input
                type="range"
                min={20}
                max={300}
                step={10}
                value={thresholdVal}
                onChange={(e) => {
                  setThresholdVal(Number(e.target.value));
                  setActiveDebugStep(0);
                }}
                className="mt-1 w-full accent-blue-600"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setInjectCycle((v) => !v)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                injectCycle
                  ? 'border-red-500 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                  : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              {injectCycle ? 'Remove Invalid Cycle Edge' : 'Test Cycle Validation'}
            </button>
            <button
              type="button"
              onClick={() =>
                setActiveDebugStep((prev) =>
                  execution.trace.length === 0 ? 0 : (prev + 1) % execution.trace.length,
                )
              }
              disabled={!execution.valid}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap"
            >
              <StepForward className="w-3.5 h-3.5" />
              <span>Step Debugger</span>
            </button>
            <button
              type="button"
              onClick={() => void handlePersistWorkflow()}
              disabled={!execution.valid}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              Save Execution
            </button>
          </div>

          {!validation.valid ? (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300 space-y-1">
              <p className="font-semibold flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                Graph Validation Blocked Execution
              </p>
              {validation.errors.map((err, idx) => (
                <p key={idx}>{err}</p>
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              {execution.trace.map((item, idx) => (
                <div
                  key={item.nodeId}
                  className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs transition-colors ${
                    idx === activeDebugStep
                      ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60'
                  }`}
                >
                  <div>
                    <span className="font-mono-tabular font-semibold text-blue-600 dark:text-sky-400">
                      Step {item.step} ·
                    </span>{' '}
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{item.label}</span>
                    <span className="ml-2 text-slate-500">({item.nodeType})</span>
                  </div>
                  <span className="font-mono-tabular font-bold text-slate-900 dark:text-slate-100">
                    {String(item.value)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {wfSaveMsg && <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">{wfSaveMsg}</p>}
        </section>

        {/* Code Universe: Deterministic Algorithm Execution Tracer */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                Code Universe Execution Tracer
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Deterministic call-stack frames, heap/pointer state, and complexity visualization.
              </p>
            </div>
            <Terminal className="w-5 h-5 text-blue-600 dark:text-sky-400 shrink-0" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Algorithm Preset
              <select
                value={algoChoice}
                onChange={(e) => {
                  const next = e.target.value as typeof algoChoice;
                  setAlgoChoice(next);
                  setAlgoTrace(traceAlgorithmExecution(next, algoParam));
                  setAlgoStepIdx(0);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="binary_search">Iterative Binary Search</option>
                <option value="fibonacci_recursive">Recursive Fibonacci Stack</option>
                <option value="quicksort_partition">Quicksort Lomuto Partition</option>
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Input Parameter: <span className="font-mono-tabular font-bold">{algoParam}</span>
              <input
                type="range"
                min={2}
                max={6}
                value={algoParam}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setAlgoParam(v);
                  setAlgoTrace(traceAlgorithmExecution(algoChoice, v));
                  setAlgoStepIdx(0);
                }}
                className="mt-2 w-full accent-blue-600"
              />
            </label>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 border-y border-slate-200 dark:border-slate-800 py-2">
            <span className="font-semibold text-slate-900 dark:text-slate-100">{algoTrace.algorithm}</span>
            <span className="font-mono-tabular">{algoTrace.complexity}</span>
          </div>

          {currentAlgoFrame && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-tabular text-xs font-bold text-blue-600 dark:text-sky-400">
                  Frame {currentAlgoFrame.step} of {algoTrace.frames.length}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAlgoStepIdx((i) => Math.max(0, i - 1))}
                    disabled={algoStepIdx === 0}
                    className="rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-medium disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    onClick={() => setAlgoStepIdx((i) => Math.min(algoTrace.frames.length - 1, i + 1))}
                    disabled={algoStepIdx >= algoTrace.frames.length - 1}
                    className="rounded bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-40"
                  >
                    Next Frame
                  </button>
                </div>
              </div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {currentAlgoFrame.lineDescription}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <p className="font-semibold text-slate-500 mb-1">Call Stack</p>
                  <div className="space-y-1 font-mono-tabular">
                    {currentAlgoFrame.callStack.map((fn, idx) => (
                      <div key={idx} className="rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-2 py-1">
                        {fn}
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="font-semibold text-slate-500 mb-1">Variables &amp; Memory</p>
                  <div className="rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2 font-mono-tabular space-y-1">
                    {Object.entries(currentAlgoFrame.variables).map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-2">
                        <span className="text-slate-500">{k}:</span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{String(v)}</span>
                      </div>
                    ))}
                    <p className="pt-1 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                      {currentAlgoFrame.memoryNote}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Scientific Computing Studio */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              Scientific Computing Engine
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Safe recursive-descent parser evaluating expressions, definite integrals, and derivatives without dynamic script execution.
            </p>
          </div>
          <Calculator className="w-5 h-5 text-blue-600 dark:text-sky-400 shrink-0" />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setCurveResult(analyzeScientificCurve({ expression, xMin, xMax, steps: 24 }));
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <label className="sm:col-span-2 block text-xs font-medium text-slate-700 dark:text-slate-300">
              f(x) Expression
              <input
                type="text"
                value={expression}
                onChange={(e) => setExpression(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono-tabular text-xs"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                xMin
                <input
                  type="number"
                  value={xMin}
                  onChange={(e) => setXMin(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 font-mono-tabular text-xs"
                />
              </label>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                xMax
                <input
                  type="number"
                  value={xMax}
                  onChange={(e) => setXMax(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 font-mono-tabular text-xs"
                />
              </label>
            </div>
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Integrate &amp; Analyze</span>
          </button>
        </form>

        {curveResult.error ? (
          <p className="text-xs text-red-600 dark:text-red-400">{curveResult.error}</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono-tabular">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5">
              <p className="text-slate-500">∫ f(x) dx</p>
              <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100">{curveResult.trapezoidIntegral}</p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5">
              <p className="text-slate-500">Midpoint df/dx</p>
              <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100">{curveResult.numericalDerivativeMidpoint}</p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5">
              <p className="text-slate-500">Range Min</p>
              <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100">{curveResult.minY}</p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5">
              <p className="text-slate-500">Range Max</p>
              <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100">{curveResult.maxY}</p>
            </div>
          </div>
        )}
      </section>

      {/* Formal Proof & Counterexample Engine */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              Formal Proof &amp; Counterexample Checker
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Distinguishes deterministic counterexample verification from heuristic hints.
            </p>
          </div>
          <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setProofResult(verifyAlgebraicIdentityWithCounterexamples({ lhs, rhs }));
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Left-Hand Side (LHS)
              <input
                type="text"
                value={lhs}
                onChange={(e) => setLhs(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono-tabular text-xs"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Right-Hand Side (RHS)
              <input
                type="text"
                value={rhs}
                onChange={(e) => setRhs(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono-tabular text-xs"
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              className="rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
            >
              Verify Claim
            </button>
            <button
              type="button"
              onClick={() => {
                setLhs('(x + 1)^2');
                setRhs('x^2 + 2*x + 1');
                setProofResult(verifyAlgebraicIdentityWithCounterexamples({ lhs: '(x + 1)^2', rhs: 'x^2 + 2*x + 1' }));
              }}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium"
            >
              Load Valid Identity
            </button>
          </div>
        </form>

        <div
          className={`rounded-lg border p-3 text-xs space-y-2 ${
            proofResult.status === 'refuted_by_counterexample'
              ? 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
              : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          <p className="font-semibold">{proofResult.verificationLabel}</p>
          <ul className="space-y-1">
            {proofResult.steps.map((st) => (
              <li key={st.stepNumber}>
                <span className="font-mono-tabular font-semibold">
                  [{st.kind === 'formally_checked' ? 'Formally Checked' : 'Heuristic Note'}]
                </span>{' '}
                {st.text}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Data Observatory */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              Data Observatory (CSV / JSON)
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Infer schema, summary distributions, IQR outliers, and Pearson correlations.
            </p>
          </div>
          <Database className="w-5 h-5 text-blue-600 dark:text-sky-400 shrink-0" />
        </div>

        <textarea
          rows={4}
          aria-label="Tabular CSV or JSON dataset"
          value={rawDataset}
          onChange={(e) => setRawDataset(e.target.value)}
          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 font-mono-tabular text-xs"
        />
        <button
          type="button"
          onClick={() => setDataReport(parseAndAnalyzeTabularDataset(rawDataset))}
          className="rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
        >
          Analyze Dataset
        </button>

        {dataReport.error ? (
          <p className="text-xs text-red-600 dark:text-red-400">{dataReport.error}</p>
        ) : (
          <div className="space-y-3 text-xs">
            <p className="text-slate-600 dark:text-slate-400">
              {dataReport.rowCount} rows · {dataReport.columnCount} columns ·{' '}
              {dataReport.correlations.map((c) => `${c.colA}↔${c.colB}: r=${c.pearsonR}`).join(' · ')}
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono-tabular border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-1.5 pr-3">Column</th>
                    <th className="py-1.5 pr-3">Type</th>
                    <th className="py-1.5 pr-3">Mean</th>
                    <th className="py-1.5 pr-3">StdDev</th>
                    <th className="py-1.5">Outliers</th>
                  </tr>
                </thead>
                <tbody>
                  {dataReport.columns.map((col) => (
                    <tr key={col.name} className="border-b border-slate-100 dark:border-slate-800/60">
                      <td className="py-1.5 pr-3 font-semibold">{col.name}</td>
                      <td className="py-1.5 pr-3">{col.inferredType}</td>
                      <td className="py-1.5 pr-3">{col.mean ?? '—'}</td>
                      <td className="py-1.5 pr-3">{col.stdDev ?? '—'}</td>
                      <td className="py-1.5">{col.outliersCount ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Knowledge Compiler */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              Grounded Knowledge Compiler
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Compiles source passages into a syllabus, prerequisite DAG, objectives, and verified source excerpts.
            </p>
          </div>
          <BookOpen className="w-5 h-5 text-blue-600 dark:text-sky-400 shrink-0" />
        </div>

        <input
          type="text"
          aria-label="Knowledge package title"
          value={kcTitle}
          onChange={(e) => setKcTitle(e.target.value)}
          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
        />
        <textarea
          rows={3}
          aria-label="Source text for knowledge compilation"
          value={kcText}
          onChange={(e) => setKcText(e.target.value)}
          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-xs"
        />
        <button
          type="button"
          onClick={() => setCompiledKnowledge(compileSourceToKnowledgePipeline({ title: kcTitle, sourceText: kcText }))}
          className="rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
        >
          Compile Knowledge Graph
        </button>

        <div className="space-y-2 text-xs">
          <p className="font-medium text-emerald-600 dark:text-emerald-400">
            Verified Source Excerpts: {compiledKnowledge.groundingAudit.verifiedExcerptCount}/
            {compiledKnowledge.groundingAudit.totalConcepts}
          </p>
          {compiledKnowledge.concepts.map((c) => (
            <div key={c.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-100">{c.label}</span>
                <span className="font-mono-tabular text-[11px] text-slate-500">
                  Prereq: {c.prerequisites.length > 0 ? c.prerequisites.join(', ') : 'Root'}
                </span>
              </div>
              <p className="text-slate-600 dark:text-slate-400">"{c.sourceExcerpt}"</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
