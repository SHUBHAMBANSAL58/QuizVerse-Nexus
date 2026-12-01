export type BloomCognitiveLevel =
  | 'remember'
  | 'understand'
  | 'apply'
  | 'analyze'
  | 'evaluate'
  | 'create';

export const BLOOM_COGNITIVE_LEVELS: Array<{
  id: BloomCognitiveLevel;
  label: string;
  actionVerbs: string[];
  description: string;
}> = [
  {
    id: 'remember',
    label: 'Remember (Recall)',
    actionVerbs: ['define', 'identify', 'list', 'name', 'recall', 'state'],
    description: 'Retrieve facts, definitions, and fundamental terminology.',
  },
  {
    id: 'understand',
    label: 'Understand (Comprehend)',
    actionVerbs: ['classify', 'describe', 'explain', 'summarize', 'interpret', 'paraphrase'],
    description: 'Explain concepts, relationships, and underlying principles.',
  },
  {
    id: 'apply',
    label: 'Apply (Execute)',
    actionVerbs: ['calculate', 'compute', 'demonstrate', 'solve', 'use', 'implement'],
    description: 'Use procedures, formulas, or rules in a concrete scenario.',
  },
  {
    id: 'analyze',
    label: 'Analyze (Differentiate)',
    actionVerbs: ['analyze', 'compare', 'contrast', 'differentiate', 'examine', 'trace'],
    description: 'Break systems into parts and diagnose cause-effect relationships.',
  },
  {
    id: 'evaluate',
    label: 'Evaluate (Critique)',
    actionVerbs: ['assess', 'critique', 'justify', 'select', 'verify', 'prioritize'],
    description: 'Judge trade-offs, validity, or optimality against criteria.',
  },
  {
    id: 'create',
    label: 'Create (Synthesize)',
    actionVerbs: ['architect', 'design', 'formulate', 'propose', 'construct', 'synthesize'],
    description: 'Combine components to design novel architectures or solutions.',
  },
];

export interface BiasVettingResult {
  passed: boolean;
  status: 'vetted_clean' | 'advisory_warning' | 'rejected_bias';
  biasScore: number;
  clarityScore: number;
  flags: string[];
  warnings: string[];
}

interface BiasPatternRule {
  pattern: RegExp;
  severity: 'reject' | 'warn';
  message: string;
}

const BIAS_AND_CLARITY_RULES: BiasPatternRule[] = [
  {
    pattern: /\b(women|men|boys|girls|males|females)\s+(naturally|inherently|always|never|are better at|are worse at|cannot)\b/i,
    severity: 'reject',
    message: 'Gender-stereotyping generalization detected.',
  },
  {
    pattern: /\b(inferior|superior)\s+(race|ethnicity|nationality|gender|religion|culture)\b/i,
    severity: 'reject',
    message: 'Exclusionary demographic hierarchy language detected.',
  },
  {
    pattern: /\b(only\s+native\s+speakers|real\s+men|typical\s+woman|old\s+people\s+can't|young\s+people\s+always)\b/i,
    severity: 'reject',
    message: 'Demographic or age/linguistic stereotype detected.',
  },
  {
    pattern: /\b(crippled|retarded|crazy|insane\s+user|dumb\s+student)\b/i,
    severity: 'reject',
    message: 'Ableist or derogatory framing detected; use neutral technical terminology.',
  },
  {
    pattern: /\b(he\/she|mankind|manpower|chairman)\b/i,
    severity: 'warn',
    message: 'Prefer gender-neutral phrasing (e.g., "they", "humanity", "workforce", "chairperson").',
  },
  {
    pattern: /\b(obviously|clearly|trivial|everyone\s+knows|any\s+beginner\s+knows)\b/i,
    severity: 'warn',
    message: 'Condescending or presupposing phrasing ("obviously"/"everyone knows") can discourage learners.',
  },
  {
    pattern: /\bnot\b[^.?!]{0,30}\b(never|none|neither|without|except)\b/i,
    severity: 'warn',
    message: 'Double-negative construction detected; rephrase positively to prevent reading ambiguity.',
  },
  {
    pattern: /\b(ballpark|home\s+run|slam\s+dunk|touchdown|batting\s+average)\b/i,
    severity: 'warn',
    message: 'Region-specific sports idiom detected; replace with universal domain language.',
  },
];

export function vetQuestionForBiasAndClarity(input: {
  title: string;
  description?: string;
  options?: Array<{ id?: string; text: string }>;
  explanation?: string;
  learningObjective?: string;
}): BiasVettingResult {
  const combinedParts = [
    input.title || '',
    input.description || '',
    input.explanation || '',
    input.learningObjective || '',
    ...(input.options || []).map((o) => o.text || ''),
  ];
  const combined = combinedParts.join(' ').trim();

  const flags: string[] = [];
  const warnings: string[] = [];
  let biasPenalty = 0;
  let clarityPenalty = 0;

  for (const rule of BIAS_AND_CLARITY_RULES) {
    if (rule.pattern.test(combined)) {
      if (rule.severity === 'reject') {
        flags.push(rule.message);
        biasPenalty += 45;
      } else {
        warnings.push(rule.message);
        clarityPenalty += 12;
        biasPenalty += 8;
      }
    }
  }

  // Check for "all of the above" / "none of the above" ambiguity when paired with other traps
  const optionTexts = (input.options || []).map((o) => (o.text || '').trim().toLowerCase());
  if (optionTexts.some((t) => t === 'all of the above' || t === 'none of the above')) {
    warnings.push('Avoid "All/None of the above" when possible; prefer distinct, testable distractors.');
    clarityPenalty += 8;
  }

  // Check duplicate options
  const nonEmptyOpts = optionTexts.filter(Boolean);
  if (nonEmptyOpts.length >= 2 && new Set(nonEmptyOpts).size < nonEmptyOpts.length) {
    warnings.push('Duplicate option text detected across answer choices.');
    clarityPenalty += 20;
  }

  const titleTrim = (input.title || '').trim();
  if (titleTrim.length < 10) {
    warnings.push('Question stem is very short and may lack sufficient context.');
    clarityPenalty += 15;
  }

  const biasScore = Math.max(0, Math.min(100, 100 - biasPenalty));
  const clarityScore = Math.max(0, Math.min(100, 100 - clarityPenalty));
  const passed = flags.length === 0 && biasScore >= 70;

  const status: BiasVettingResult['status'] =
    flags.length > 0 ? 'rejected_bias' : warnings.length > 0 ? 'advisory_warning' : 'vetted_clean';

  return {
    passed,
    status,
    biasScore,
    clarityScore,
    flags,
    warnings,
  };
}
