import { Play, RotateCcw, ShieldCheck, Terminal } from 'lucide-react';
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  CODING_CHALLENGES,
  buildSandboxedWorkerSource,
  tokenizeJsCode,
  type JsTokenKind,
} from '../lib/scienceSimulations';

interface CodeTestResult {
  label: string;
  passed: boolean;
  actual: unknown;
  expected: unknown;
  elapsedMs: number;
}

const TOKEN_COLOR_CLASS: Record<JsTokenKind, string> = {
  comment: 'text-slate-500 italic',
  string: 'text-emerald-300',
  number: 'text-amber-300',
  keyword: 'text-sky-400 font-semibold',
  builtin: 'text-cyan-300',
  operator: 'text-rose-300',
  plain: 'text-slate-100',
};

export function NexusProgrammingLab() {
  const [challengeId, setChallengeId] = useState<string>(CODING_CHALLENGES[0].id);
  const challenge = useMemo(
    () => CODING_CHALLENGES.find((c) => c.id === challengeId) || CODING_CHALLENGES[0],
    [challengeId],
  );
  const [code, setCode] = useState(challenge.starterCode);
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<CodeTestResult[]>([]);
  const [logs, setLogs] = useState<string[]>([]);
  const [execError, setExecError] = useState('');

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const highlightPreRef = useRef<HTMLPreElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);

  const tokens = useMemo(() => tokenizeJsCode(code), [code]);
  const lineCount = useMemo(() => Math.max(1, code.split('\n').length), [code]);

  const handleChallengeChange = (nextId: string) => {
    const next = CODING_CHALLENGES.find((c) => c.id === nextId) || CODING_CHALLENGES[0];
    setChallengeId(next.id);
    setCode(next.starterCode);
    setResults([]);
    setLogs([]);
    setExecError('');
  };

  const syncScroll = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    if (highlightPreRef.current) {
      highlightPreRef.current.scrollTop = ta.scrollTop;
      highlightPreRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
  };

  const runCode = () => {
    setRunning(true);
    setExecError('');
    setResults([]);
    setLogs([]);

    const source = buildSandboxedWorkerSource({
      userCode: code,
      functionName: challenge.functionName,
      testCases: challenge.testCases,
    });
    const blob = new Blob([source], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    const worker = new Worker(url);

    const timer = window.setTimeout(() => {
      worker.terminate();
      URL.revokeObjectURL(url);
      setExecError('Execution timed out after 1800ms inside isolated sandbox worker.');
      setRunning(false);
    }, 1800);

    worker.onmessage = (ev: MessageEvent) => {
      window.clearTimeout(timer);
      worker.terminate();
      URL.revokeObjectURL(url);
      const data = ev.data as {
        ok: boolean;
        error?: string;
        results: CodeTestResult[];
        logs: string[];
      };
      setLogs(Array.isArray(data.logs) ? data.logs : []);
      if (!data.ok) {
        setExecError(data.error || 'Execution failed.');
      } else {
        setResults(Array.isArray(data.results) ? data.results : []);
      }
      setRunning(false);
    };

    worker.onerror = (err) => {
      window.clearTimeout(timer);
      worker.terminate();
      URL.revokeObjectURL(url);
      setExecError(err.message || 'Sandbox runtime error.');
      setRunning(false);
    };

    worker.postMessage({ run: true });
  };

  const handleEditorKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      if (!running) runCode();
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const updated = `${code.slice(0, start)}  ${code.slice(end)}`;
      setCode(updated);
      window.requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.selectionStart = start + 2;
          textareaRef.current.selectionEnd = start + 2;
        }
      });
    }
  };

  const passedCount = results.filter((r) => r.passed).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Terminal className="w-4 h-4 text-blue-500" />
            Nexus Programming Lab (Isolated Web Worker Sandbox)
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Syntax-highlighted JavaScript editor executing inside an isolated Web Worker with network, storage, and worker-escape globals shadowed.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="w-3.5 h-3.5" />
            Hardened Worker
          </span>
          <select
            aria-label="Coding Challenge"
            value={challengeId}
            onChange={(e) => handleChallengeChange(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium"
          >
            {CODING_CHALLENGES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title} ({c.difficulty})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Challenge Quick Bar */}
      <div className="flex flex-wrap gap-1.5">
        {CODING_CHALLENGES.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => handleChallengeChange(c.id)}
            className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
              c.id === challenge.id
                ? 'border-blue-600 bg-blue-600 text-white'
                : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {c.functionName}()
          </button>
        ))}
      </div>

      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div>
          <span className="font-semibold text-slate-900 dark:text-slate-100">{challenge.title}:</span>{' '}
          <span className="text-slate-600 dark:text-slate-300">{challenge.description}</span>
        </div>
        <span className="text-[11px] font-mono-tabular text-slate-500">
          Hint: {challenge.complexityHint}
        </span>
      </div>

      {/* Editor + Output */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-7 flex flex-col space-y-2">
          <div className="relative flex rounded-lg border border-slate-300 dark:border-slate-800 bg-[#080d1a] overflow-hidden h-72">
            {/* Line Number Gutter */}
            <div
              ref={gutterRef}
              aria-hidden="true"
              className="w-10 shrink-0 select-none overflow-hidden border-r border-slate-800 bg-[#050912] py-3 px-2 text-right font-mono text-xs leading-6 text-slate-500"
            >
              {Array.from({ length: lineCount }, (_, idx) => (
                <div key={idx}>{idx + 1}</div>
              ))}
            </div>

            {/* Syntax Highlight Overlay + Transparent Textarea */}
            <div className="relative flex-1 overflow-hidden">
              <pre
                ref={highlightPreRef}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 m-0 overflow-hidden whitespace-pre p-3 font-mono text-xs leading-6"
              >
                <code>
                  {tokens.map((tok, i) => (
                    <span key={i} className={TOKEN_COLOR_CLASS[tok.kind]}>
                      {tok.value}
                    </span>
                  ))}
                  {code.endsWith('\n') ? ' ' : ''}
                </code>
              </pre>
              <textarea
                ref={textareaRef}
                aria-label="Sandboxed JavaScript Code Editor"
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                autoCorrect="off"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onScroll={syncScroll}
                onKeyDown={handleEditorKeyDown}
                className="relative z-10 h-full w-full resize-none overflow-auto bg-transparent p-3 font-mono text-xs leading-6 text-transparent caret-sky-400 focus:outline-none whitespace-pre"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={running}
                onClick={runCode}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
              >
                <Play className="w-3.5 h-3.5" />
                {running ? 'Running in Worker...' : 'Run Tests'}
              </button>
              <button
                type="button"
                onClick={() => handleChallengeChange(challenge.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Starter
              </button>
            </div>
            <span className="text-[11px] font-mono-tabular text-slate-500">
              Tab: indent · Ctrl/Cmd+Enter: run suite
            </span>
          </div>
        </div>

        <div className="lg:col-span-5 space-y-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 p-4 text-xs">
          <div className="flex items-center justify-between">
            <p className="font-semibold text-slate-800 dark:text-slate-200">Test Case Evaluation</p>
            {results.length > 0 && (
              <span
                className={`font-mono-tabular font-semibold ${
                  passedCount === results.length ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600'
                }`}
              >
                {passedCount}/{results.length} Passed
              </span>
            )}
          </div>

          {execError && (
            <p className="rounded border border-red-500/40 bg-red-500/10 p-2.5 text-red-700 dark:text-red-300 font-mono">
              {execError}
            </p>
          )}

          {results.length === 0 && !execError && (
            <p className="text-slate-500">
              Click <strong>Run Tests</strong> to execute your implementation against all {challenge.testCases.length} isolated test cases.
            </p>
          )}

          {results.map((r) => (
            <div
              key={r.label}
              className={`rounded-lg border p-2.5 space-y-1 ${
                r.passed
                  ? 'border-emerald-500/40 bg-emerald-500/10'
                  : 'border-red-500/40 bg-red-500/10'
              }`}
            >
              <div className="flex items-center justify-between font-semibold">
                <span>{r.label}</span>
                <span className="font-mono-tabular">
                  {r.passed ? 'PASS' : 'FAIL'} · {r.elapsedMs}ms
                </span>
              </div>
              <p className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                Expected: {JSON.stringify(r.expected)} | Got: {JSON.stringify(r.actual)}
              </p>
            </div>
          ))}

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1">
            <p className="font-semibold text-slate-700 dark:text-slate-300">Sandbox Console Output</p>
            {logs.length === 0 ? (
              <p className="text-[11px] text-slate-500 font-mono">No console.log() output captured.</p>
            ) : (
              <pre className="rounded bg-slate-900 text-slate-200 p-2 font-mono text-[11px] overflow-x-auto max-h-24">
                {logs.join('\n')}
              </pre>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
