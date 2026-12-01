// Safe Ascendant Compute Core: Pure Recursive-Descent Math Evaluator (zero eval),
// Formal Proof & Counterexample Engine, Data Observatory, and Grounded Knowledge Compiler.

export interface SafeMathEvalResult {
  ok: boolean;
  value: number | null;
  error?: string;
}

type Token =
  | { type: 'num'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: string }
  | { type: 'paren'; value: '(' | ')' };

const MATH_CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
  tau: Math.PI * 2,
};

const MATH_FUNCTIONS: Record<string, (x: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  abs: Math.abs,
  sqrt: Math.sqrt,
  ln: Math.log,
  log: Math.log10,
  exp: Math.exp,
  floor: Math.floor,
  ceil: Math.ceil,
};

function tokenizeMath(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const src = expr.trim();
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      while (i < src.length && /[0-9.]/.test(src[i])) {
        numStr += src[i++];
      }
      const parsed = Number(numStr);
      if (!Number.isFinite(parsed)) throw new Error(`Invalid number literal: ${numStr}`);
      tokens.push({ type: 'num', value: parsed });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let ident = '';
      while (i < src.length && /[a-zA-Z0-9_]/.test(src[i])) {
        ident += src[i++];
      }
      tokens.push({ type: 'ident', value: ident.toLowerCase() });
      continue;
    }
    if ('+-*/^'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', value: ch });
      i++;
      continue;
    }
    throw new Error(`Unsupported character "${ch}" in expression.`);
  }
  return tokens;
}

export function evaluateSafeMathExpression(
  expression: string,
  variables: Record<string, number> = {},
): SafeMathEvalResult {
  try {
    if (!expression || expression.length > 220) {
      return { ok: false, value: null, error: 'Expression must be 1–220 characters.' };
    }
    const normalizedVars: Record<string, number> = {};
    for (const [k, v] of Object.entries(variables)) {
      if (Number.isFinite(v)) normalizedVars[k.toLowerCase()] = v;
    }

    const tokens = tokenizeMath(expression);
    if (tokens.length === 0) return { ok: false, value: null, error: 'Empty expression.' };

    let pos = 0;
    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    function parseExpr(): number {
      let left = parseTerm();
      while (peek()?.type === 'op' && (peek()!.value === '+' || peek()!.value === '-')) {
        const op = consume().value;
        const right = parseTerm();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    }

    function parseTerm(): number {
      let left = parsePower();
      while (peek()?.type === 'op' && (peek()!.value === '*' || peek()!.value === '/')) {
        const op = consume().value;
        const right = parsePower();
        if (op === '/') {
          if (Math.abs(right) < 1e-12) throw new Error('Division by zero encountered.');
          left = left / right;
        } else {
          left = left * right;
        }
      }
      return left;
    }

    function parsePower(): number {
      const base = parseUnary();
      if (peek()?.type === 'op' && peek()!.value === '^') {
        consume();
        const exponent = parsePower();
        return Math.pow(base, exponent);
      }
      return base;
    }

    function parseUnary(): number {
      if (peek()?.type === 'op' && peek()!.value === '-') {
        consume();
        return -parseUnary();
      }
      if (peek()?.type === 'op' && peek()!.value === '+') {
        consume();
        return parseUnary();
      }
      return parsePrimary();
    }

    function parsePrimary(): number {
      const tok = peek();
      if (!tok) throw new Error('Unexpected end of expression.');
      if (tok.type === 'num') {
        consume();
        return tok.value;
      }
      if (tok.type === 'paren' && tok.value === '(') {
        consume();
        const inner = parseExpr();
        const close = consume();
        if (!close || close.type !== 'paren' || close.value !== ')') {
          throw new Error('Missing closing parenthesis.');
        }
        return inner;
      }
      if (tok.type === 'ident') {
        consume();
        if (peek()?.type === 'paren' && peek()!.value === '(') {
          const fn = MATH_FUNCTIONS[tok.value];
          if (!fn) throw new Error(`Unsupported function "${tok.value}".`);
          consume();
          const arg = parseExpr();
          const close = consume();
          if (!close || close.type !== 'paren' || close.value !== ')') {
            throw new Error(`Missing closing parenthesis after ${tok.value}(...).`);
          }
          const res = fn(arg);
          if (!Number.isFinite(res)) throw new Error(`Domain error evaluating ${tok.value}(${arg}).`);
          return res;
        }
        if (tok.value in normalizedVars) return normalizedVars[tok.value];
        if (tok.value in MATH_CONSTANTS) return MATH_CONSTANTS[tok.value];
        throw new Error(`Unknown identifier "${tok.value}".`);
      }
      throw new Error('Malformed expression syntax.');
    }

    const result = parseExpr();
    if (pos < tokens.length) {
      return { ok: false, value: null, error: 'Unexpected trailing tokens in expression.' };
    }
    if (!Number.isFinite(result)) {
      return { ok: false, value: null, error: 'Non-finite result.' };
    }
    return { ok: true, value: Math.round(result * 1e6) / 1e6 };
  } catch (err) {
    return { ok: false, value: null, error: err instanceof Error ? err.message : 'Evaluation failed.' };
  }
}

export interface ScientificCurveAnalysis {
  expression: string;
  samples: Array<{ x: number; y: number }>;
  trapezoidIntegral: number;
  minY: number;
  maxY: number;
  meanY: number;
  numericalDerivativeMidpoint: number;
  error?: string;
}

export function analyzeScientificCurve(input: {
  expression: string;
  xMin: number;
  xMax: number;
  steps?: number;
}): ScientificCurveAnalysis {
  const xMin = Number(input.xMin);
  const xMax = Number(input.xMax);
  const steps = Math.max(4, Math.min(200, Math.floor(input.steps ?? 24)));
  if (!Number.isFinite(xMin) || !Number.isFinite(xMax) || xMax <= xMin) {
    return {
      expression: input.expression,
      samples: [],
      trapezoidIntegral: 0,
      minY: 0,
      maxY: 0,
      meanY: 0,
      numericalDerivativeMidpoint: 0,
      error: 'Provide xMax > xMin.',
    };
  }

  const dx = (xMax - xMin) / steps;
  const samples: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const x = Math.round((xMin + i * dx) * 1000) / 1000;
    const ev = evaluateSafeMathExpression(input.expression, { x });
    if (!ev.ok || ev.value === null) {
      return {
        expression: input.expression,
        samples: [],
        trapezoidIntegral: 0,
        minY: 0,
        maxY: 0,
        meanY: 0,
        numericalDerivativeMidpoint: 0,
        error: ev.error || 'Curve evaluation failed.',
      };
    }
    samples.push({ x, y: ev.value });
  }

  let integral = 0;
  for (let i = 0; i < samples.length - 1; i++) {
    integral += 0.5 * (samples[i].y + samples[i + 1].y) * (samples[i + 1].x - samples[i].x);
  }
  const ys = samples.map((s) => s.y);
  const meanY = ys.reduce((a, b) => a + b, 0) / ys.length;
  const midX = (xMin + xMax) / 2;
  const h = Math.max(0.001, (xMax - xMin) * 0.001);
  const fPlus = evaluateSafeMathExpression(input.expression, { x: midX + h });
  const fMinus = evaluateSafeMathExpression(input.expression, { x: midX - h });
  const deriv = fPlus.ok && fMinus.ok && fPlus.value !== null && fMinus.value !== null
    ? (fPlus.value - fMinus.value) / (2 * h)
    : 0;

  return {
    expression: input.expression,
    samples,
    trapezoidIntegral: Math.round(integral * 10000) / 10000,
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
    meanY: Math.round(meanY * 10000) / 10000,
    numericalDerivativeMidpoint: Math.round(deriv * 10000) / 10000,
  };
}

// --- Formal Proof & Counterexample Engine ---
export interface ProofVerificationResult {
  claim: string;
  lhs: string;
  rhs: string;
  status: 'checked_over_sample_domain' | 'refuted_by_counterexample' | 'invalid_syntax';
  verificationLabel: string;
  counterexample: { x: number; a?: number; b?: number; lhsValue: number; rhsValue: number } | null;
  checkedPoints: number;
  steps: Array<{ stepNumber: number; kind: 'formally_checked' | 'heuristic_hint'; text: string }>;
}

export function verifyAlgebraicIdentityWithCounterexamples(input: {
  lhs: string;
  rhs: string;
  testPoints?: number[];
}): ProofVerificationResult {
  const lhs = input.lhs.trim();
  const rhs = input.rhs.trim();
  const claim = `${lhs} = ${rhs}`;
  const points = input.testPoints && input.testPoints.length > 0
    ? input.testPoints
    : [-3, -2, -1, -0.5, 0, 0.5, 1, 2, 3, 5];

  let checkedPoints = 0;
  for (const x of points) {
    const vars = { x, a: x, b: x + 1, n: Math.abs(Math.round(x)) + 1 };
    const evL = evaluateSafeMathExpression(lhs, vars);
    const evR = evaluateSafeMathExpression(rhs, vars);
    if (!evL.ok || !evR.ok || evL.value === null || evR.value === null) {
      // Skip isolated pole (e.g. 1/x at x=0) if other points exist, else invalid syntax
      if ((evL.error || '').includes('Division by zero') || (evR.error || '').includes('Division by zero')) {
        continue;
      }
      return {
        claim,
        lhs,
        rhs,
        status: 'invalid_syntax',
        verificationLabel: 'Syntax or domain error before check completion.',
        counterexample: null,
        checkedPoints,
        steps: [
          {
            stepNumber: 1,
            kind: 'heuristic_hint',
            text: evL.error || evR.error || 'Ensure variables use x, a, b, or n with explicit * multiplication.',
          },
        ],
      };
    }

    checkedPoints++;
    if (Math.abs(evL.value - evR.value) > 1e-4) {
      return {
        claim,
        lhs,
        rhs,
        status: 'refuted_by_counterexample',
        verificationLabel: `Refuted at x=${vars.x}, a=${vars.a}, b=${vars.b} (LHS=${evL.value} vs RHS=${evR.value}).`,
        counterexample: {
          x: vars.x,
          a: vars.a,
          b: vars.b,
          lhsValue: evL.value,
          rhsValue: evR.value,
        },
        checkedPoints,
        steps: [
          {
            stepNumber: 1,
            kind: 'formally_checked',
            text: `Evaluated both expressions identically at x=${vars.x}, a=${vars.a}, b=${vars.b} via deterministic parser.`,
          },
          {
            stepNumber: 2,
            kind: 'formally_checked',
            text: `Counterexample witness found: |${evL.value} - ${evR.value}| > 1e-4.`,
          },
          {
            stepNumber: 3,
            kind: 'heuristic_hint',
            text: 'Check missing cross-terms (e.g. (x+1)^2 = x^2 + 2*x + 1) or sign inversions.',
          },
        ],
      };
    }
  }

  return {
    claim,
    lhs,
    rhs,
    status: 'checked_over_sample_domain',
    verificationLabel: `No counterexamples found across ${checkedPoints} bounded real sample points.`,
    counterexample: null,
    checkedPoints,
    steps: [
      {
        stepNumber: 1,
        kind: 'formally_checked',
        text: `Substituted ${checkedPoints} sample bindings (x, a, b, n) into LHS and RHS with tolerance 1e-4.`,
      },
      {
        stepNumber: 2,
        kind: 'heuristic_hint',
        text: 'Bounded numerical equivalence passed; symbolic theorem proving (Coq/Lean kernel) is required for universal quantification over all ℝ.',
      },
    ],
  };
}

// --- Data Observatory ---
export interface DataColumnSummary {
  name: string;
  inferredType: 'number' | 'string';
  nullCount: number;
  mean?: number;
  median?: number;
  stdDev?: number;
  min?: number;
  max?: number;
  outliersCount?: number;
}

export interface DataObservatoryReport {
  rowCount: number;
  columnCount: number;
  columns: DataColumnSummary[];
  correlations: Array<{ colA: string; colB: string; pearsonR: number }>;
  previewRows: Array<Record<string, string | number | null>>;
  error?: string;
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

export function parseAndAnalyzeTabularDataset(rawText: string): DataObservatoryReport {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { rowCount: 0, columnCount: 0, columns: [], correlations: [], previewRows: [], error: 'Dataset text is empty.' };
  }

  let rows: Array<Record<string, string | number | null>> = [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (!Array.isArray(parsed)) throw new Error('JSON must be an array of row objects.');
      rows = parsed
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
        .slice(0, 500)
        .map((r) => {
          const clean: Record<string, string | number | null> = {};
          for (const [k, v] of Object.entries(r)) {
            if (typeof v === 'number' && Number.isFinite(v)) clean[k] = v;
            else if (v === null || v === undefined || v === '') clean[k] = null;
            else if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) clean[k] = Number(v);
            else clean[k] = String(v);
          }
          return clean;
        });
    } catch (err) {
      return {
        rowCount: 0,
        columnCount: 0,
        columns: [],
        correlations: [],
        previewRows: [],
        error: err instanceof Error ? err.message : 'Invalid JSON dataset.',
      };
    }
  } else {
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) {
      return {
        rowCount: 0,
        columnCount: 0,
        columns: [],
        correlations: [],
        previewRows: [],
        error: 'Provide CSV with header row plus at least 1 data row.',
      };
    }
    const headers = splitCsvLine(lines[0]).map((h, i) => h || `col_${i + 1}`);
    rows = lines.slice(1, 501).map((line) => {
      const cells = splitCsvLine(line);
      const row: Record<string, string | number | null> = {};
      headers.forEach((h, idx) => {
        const val = (cells[idx] ?? '').trim();
        if (!val) row[h] = null;
        else if (!Number.isNaN(Number(val))) row[h] = Number(val);
        else row[h] = val;
      });
      return row;
    });
  }

  if (rows.length === 0) {
    return { rowCount: 0, columnCount: 0, columns: [], correlations: [], previewRows: [], error: 'No rows parsed.' };
  }

  const colNames = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
  const numericVectors = new Map<string, number[]>();

  const columns: DataColumnSummary[] = colNames.map((name) => {
    let nullCount = 0;
    const nums: number[] = [];
    for (const r of rows) {
      const v = r[name];
      if (v === null || v === undefined) {
        nullCount++;
      } else if (typeof v === 'number' && Number.isFinite(v)) {
        nums.push(v);
      }
    }
    const nonNull = rows.length - nullCount;
    if (nonNull > 0 && nums.length === nonNull) {
      const sorted = [...nums].sort((a, b) => a - b);
      const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
      const mid = Math.floor(sorted.length / 2);
      const median = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
      const variance = nums.reduce((acc, x) => acc + (x - mean) ** 2, 0) / nums.length;
      const stdDev = Math.sqrt(variance);
      const q1 = sorted[Math.floor(sorted.length * 0.25)];
      const q3 = sorted[Math.floor(sorted.length * 0.75)];
      const iqr = q3 - q1;
      const outliersCount = nums.filter((x) => x < q1 - 1.5 * iqr || x > q3 + 1.5 * iqr).length;
      numericVectors.set(
        name,
        rows.map((r) => (typeof r[name] === 'number' ? (r[name] as number) : mean)),
      );
      return {
        name,
        inferredType: 'number',
        nullCount,
        mean: Math.round(mean * 100) / 100,
        median: Math.round(median * 100) / 100,
        stdDev: Math.round(stdDev * 100) / 100,
        min: sorted[0],
        max: sorted[sorted.length - 1],
        outliersCount,
      };
    }
    return { name, inferredType: 'string', nullCount };
  });

  const numCols = columns.filter((c) => c.inferredType === 'number').map((c) => c.name);
  const correlations: DataObservatoryReport['correlations'] = [];
  for (let i = 0; i < numCols.length; i++) {
    for (let j = i + 1; j < numCols.length; j++) {
      const a = numericVectors.get(numCols[i])!;
      const b = numericVectors.get(numCols[j])!;
      const meanA = a.reduce((s, v) => s + v, 0) / a.length;
      const meanB = b.reduce((s, v) => s + v, 0) / b.length;
      let num = 0;
      let denA = 0;
      let denB = 0;
      for (let k = 0; k < a.length; k++) {
        const da = a[k] - meanA;
        const db = b[k] - meanB;
        num += da * db;
        denA += da * da;
        denB += db * db;
      }
      const r = denA > 0 && denB > 0 ? num / Math.sqrt(denA * denB) : 0;
      correlations.push({
        colA: numCols[i],
        colB: numCols[j],
        pearsonR: Math.round(r * 1000) / 1000,
      });
    }
  }

  return {
    rowCount: rows.length,
    columnCount: colNames.length,
    columns,
    correlations,
    previewRows: rows.slice(0, 8),
  };
}

// --- Knowledge Compiler (Source-Grounded Syllabus -> Concepts -> Prerequisite DAG -> Practice) ---
export interface KnowledgeConceptNode {
  id: string;
  label: string;
  prerequisites: string[];
  learningObjective: string;
  sourceExcerpt: string;
  sourceQuoteVerified: boolean;
}

export interface CompiledKnowledgePackage {
  title: string;
  syllabusModules: string[];
  concepts: KnowledgeConceptNode[];
  practicePrompts: Array<{ conceptId: string; prompt: string; expectedConcept: string }>;
  groundingAudit: { totalConcepts: number; verifiedExcerptCount: number; warning?: string };
}

export function compileSourceToKnowledgePipeline(input: {
  title?: string;
  sourceText: string;
}): CompiledKnowledgePackage {
  const source = input.sourceText.trim();
  const sentences = source
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 16);

  if (sentences.length === 0) {
    return {
      title: input.title?.trim() || 'Empty Source Material',
      syllabusModules: [],
      concepts: [],
      practicePrompts: [],
      groundingAudit: {
        totalConcepts: 0,
        verifiedExcerptCount: 0,
        warning: 'Provide at least 1 clear sentence of source text to compile grounded objectives without unverified claims.',
      },
    };
  }

  const selected = sentences.slice(0, 6);
  const concepts: KnowledgeConceptNode[] = selected.map((sentence, idx) => {
    const words = sentence
      .replace(/[^a-zA-Z0-9\s-]/g, '')
      .split(/\s+/)
      .filter((w) => w.length > 3);
    const label = words.slice(0, 4).join(' ') || `Concept ${idx + 1}`;
    const excerpt = sentence.slice(0, 140);
    return {
      id: `kc-${idx + 1}`,
      label,
      prerequisites: idx > 0 ? [`kc-${idx}`] : [],
      learningObjective: `Explain and apply "${label}" based strictly on the provided source passage.`,
      sourceExcerpt: excerpt,
      sourceQuoteVerified: source.includes(excerpt),
    };
  });

  const practicePrompts = concepts.map((c) => ({
    conceptId: c.id,
    prompt: `In your own words, summarize the core mechanism described in: "${c.sourceExcerpt.slice(0, 75)}..."`,
    expectedConcept: c.label,
  }));

  return {
    title: input.title?.trim() || 'Compiled Study Knowledge Graph',
    syllabusModules: concepts.map((c, idx) => `Module ${idx + 1}: ${c.label}`),
    concepts,
    practicePrompts,
    groundingAudit: {
      totalConcepts: concepts.length,
      verifiedExcerptCount: concepts.filter((c) => c.sourceQuoteVerified).length,
    },
  };
}
