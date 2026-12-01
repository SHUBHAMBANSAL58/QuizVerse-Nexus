export type SkillForgeKind =
  | 'assessment_template'
  | 'interactive_visualizer'
  | 'study_widget'
  | 'data_chart'
  | 'simulation_preset';

export type SkillForgeStage =
  | 'specification'
  | 'validated'
  | 'sandbox'
  | 'published'
  | 'rejected';

export interface ForgedSkillField {
  key: string;
  label: string;
  defaultValue: string;
  type: 'text' | 'number' | 'checkbox';
}

export interface ForgedSkillArtifactSpec {
  widgetType: 'checklist' | 'formula_explorer' | 'comparison_matrix' | 'quiz_template';
  heading: string;
  instructions: string;
  fields: ForgedSkillField[];
  formulaExpression?: string;
  rubricRows?: Array<{ criterion: string; weightPct: number; target: string }>;
  checklistItems?: string[];
}

export interface SkillValidationReport {
  passed: boolean;
  sandboxSafe: boolean;
  blockedPatterns: string[];
  checks: string[];
}

const UNSAFE_PATTERNS: Array<{ rx: RegExp; label: string }> = [
  { rx: /<\s*script/i, label: '<script> tag blocked' },
  { rx: /\beval\s*\(/i, label: 'eval() invocation blocked' },
  { rx: /\bFunction\s*\(/i, label: 'Function constructor blocked' },
  { rx: /javascript:/i, label: 'javascript: URI blocked' },
  { rx: /\bon[a-z]+\s*=/i, label: 'inline DOM event handler blocked' },
  { rx: /\bprocess\.env\b/i, label: 'server environment access blocked' },
  { rx: /\bchild_process\b/i, label: 'OS shell process access blocked' },
];

export function sanitizeSkillText(input: string, maxLen = 240): string {
  return String(input || '')
    .replace(/<[^>]*>/g, '')
    .trim()
    .slice(0, maxLen);
}

export function validateForgedSkillSpec(
  rawTextPayload: string,
  spec: ForgedSkillArtifactSpec,
): SkillValidationReport {
  const blockedPatterns: string[] = [];
  const checks: string[] = [];

  for (const rule of UNSAFE_PATTERNS) {
    if (rule.rx.test(rawTextPayload) || rule.rx.test(JSON.stringify(spec))) {
      blockedPatterns.push(rule.label);
    }
  }
  checks.push('Static unsafe script / eval / shell scanner checked');

  if (!spec.heading || spec.heading.length < 3) {
    blockedPatterns.push('Heading must be at least 3 characters.');
  } else {
    checks.push('Structured declarative schema verified');
  }

  if (spec.fields.length === 0 && (!spec.checklistItems || spec.checklistItems.length === 0)) {
    blockedPatterns.push('Skill must declare at least one interactive field or checklist step.');
  } else {
    checks.push('Interactive widget fields validated');
  }

  return {
    passed: blockedPatterns.length === 0,
    sandboxSafe: blockedPatterns.length === 0,
    blockedPatterns,
    checks,
  };
}

export function generateSkillFromRequest(params: {
  requestPrompt: string;
  kind?: SkillForgeKind;
  name?: string;
}): {
  name: string;
  description: string;
  kind: SkillForgeKind;
  stage: SkillForgeStage;
  spec: ForgedSkillArtifactSpec;
  validationReport: SkillValidationReport;
} {
  const raw = String(params.requestPrompt || '').trim();
  const cleanPrompt = sanitizeSkillText(raw, 180) || 'Interactive Learning Utility';
  const kind: SkillForgeKind = params.kind || detectKindFromPrompt(cleanPrompt);
  const name = sanitizeSkillText(params.name || cleanPrompt, 64) || 'Forged Study Tool';

  let spec: ForgedSkillArtifactSpec;
  if (/kinetic|physics|ohm|voltage|velocity|formula|calculator/i.test(cleanPrompt) || kind === 'simulation_preset') {
    const isOhm = /ohm|volt|circuit|resistan/i.test(cleanPrompt);
    spec = {
      widgetType: 'formula_explorer',
      heading: isOhm ? 'Ohm Law Voltage Explorer' : 'Kinematic Energy Explorer',
      instructions: isOhm
        ? 'Adjust current (I) and resistance (R) to verify V = I * R deterministically.'
        : 'Adjust mass (kg) and velocity (m/s) to inspect kinetic energy (0.5 * m * v^2).',
      fields: isOhm
        ? [
            { key: 'a', label: 'Current I (Amperes)', defaultValue: '2.5', type: 'number' },
            { key: 'b', label: 'Resistance R (Ohms)', defaultValue: '12', type: 'number' },
          ]
        : [
            { key: 'a', label: 'Mass m (kg)', defaultValue: '4', type: 'number' },
            { key: 'b', label: 'Velocity v (m/s)', defaultValue: '6', type: 'number' },
          ],
      formulaExpression: isOhm ? 'a * b' : '0.5 * a * b * b',
    };
  } else if (kind === 'assessment_template' || /rubric|exam|grade|template/i.test(cleanPrompt)) {
    spec = {
      widgetType: 'comparison_matrix',
      heading: `${name} Rubric Template`,
      instructions: 'Evaluate conceptual accuracy, derivation clarity, and edge-case reasoning.',
      fields: [
        { key: 'topic', label: 'Subject Topic', defaultValue: cleanPrompt, type: 'text' },
      ],
      rubricRows: [
        { criterion: 'Core Concept Accuracy', weightPct: 40, target: 'Exact terminology & zero factual errors' },
        { criterion: 'Stepwise Derivation', weightPct: 35, target: 'Justifies intermediate transformations clearly' },
        { criterion: 'Boundary & Edge Cases', weightPct: 25, target: 'Identifies constraints and counterexamples' },
      ],
    };
  } else {
    spec = {
      widgetType: 'checklist',
      heading: `${name} Study Protocol`,
      instructions: 'Track active mastery milestones cleanly inside the sandbox.',
      fields: [
        { key: 'focus', label: 'Target Concept', defaultValue: cleanPrompt, type: 'text' },
      ],
      checklistItems: [
        `Summarize core invariant for "${cleanPrompt.slice(0, 48)}" in your own words`,
        'Work through one concrete numeric or code example without hints',
        'Verify final solution against an independent countercheck',
      ],
    };
  }

  const validationReport = validateForgedSkillSpec(raw, spec);
  return {
    name,
    description: `Declarative sandbox widget synthesized for: ${cleanPrompt}`,
    kind,
    stage: validationReport.passed ? 'sandbox' : 'rejected',
    spec,
    validationReport,
  };
}

function detectKindFromPrompt(prompt: string): SkillForgeKind {
  const lower = prompt.toLowerCase();
  if (/rubric|exam|quiz|template/.test(lower)) return 'assessment_template';
  if (/chart|metric|compare/.test(lower)) return 'data_chart';
  if (/physics|ohm|formula|simul/.test(lower)) return 'simulation_preset';
  if (/visual|graph|diagram/.test(lower)) return 'interactive_visualizer';
  return 'study_widget';
}

export function evaluateDeclarativeFormulaWidget(
  formulaExpression: string | undefined,
  a: number,
  b: number,
): { ok: boolean; value: number | null; unitNote: string } {
  const safeA = Number.isFinite(a) ? a : 0;
  const safeB = Number.isFinite(b) ? b : 0;
  if (formulaExpression === 'a * b') {
    return { ok: true, value: Number((safeA * safeB).toFixed(4)), unitNote: 'Product (V = I · R)' };
  }
  if (formulaExpression === '0.5 * a * b * b') {
    return { ok: true, value: Number((0.5 * safeA * safeB * safeB).toFixed(4)), unitNote: 'Joules (0.5 · m · v²)' };
  }
  return { ok: true, value: Number((safeA + safeB).toFixed(4)), unitNote: 'Sum' };
}
