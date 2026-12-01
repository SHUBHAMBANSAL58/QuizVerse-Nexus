export type TutoringPersonalityId =
  | 'professor'
  | 'researcher'
  | 'problem_solver'
  | 'socratic_mentor'
  | 'exam_coach'
  | 'coding_instructor'
  | 'concept_explorer';

export interface TutoringPersonalitySpec {
  id: TutoringPersonalityId;
  label: string;
  summary: string;
  responseFocus: string;
  systemInstruction: string;
}

export const TUTORING_PERSONALITIES: TutoringPersonalitySpec[] = [
  {
    id: 'professor',
    label: 'Professor',
    summary: 'Structured academic lectures with formal definitions and first-principles proofs.',
    responseFocus: 'Formal definitions, underlying theory, and clear section structure.',
    systemInstruction:
      'Adopt the tone of an encouraging university professor: define core terms precisely, explain underlying first principles, and summarize key takeaways cleanly.',
  },
  {
    id: 'researcher',
    label: 'Researcher',
    summary: 'Evidence-driven inquiry referencing trade-offs, edge cases, and open questions.',
    responseFocus: 'Empirical nuance, assumptions, limitations, and comparative evidence.',
    systemInstruction:
      'Respond like an academic researcher: distinguish well-established facts from assumptions, inspect edge cases and trade-offs, and note sources when grounded.',
  },
  {
    id: 'problem_solver',
    label: 'Problem Solver',
    summary: 'Step-by-step tactical breakdown focused on worked solutions and verification.',
    responseFocus: 'Stepwise derivations, intermediate checks, and sanity checks.',
    systemInstruction:
      'Respond as a methodical problem solver: break complex questions into numbered steps, verify intermediate values, and point out common calculation traps.',
  },
  {
    id: 'socratic_mentor',
    label: 'Socratic Mentor',
    summary: 'Guides discovery through targeted questions rather than giving away the answer immediately.',
    responseFocus: 'Diagnostic hints and 1-2 probing follow-up questions.',
    systemInstruction:
      'Act as a Socratic mentor: give concise conceptual scaffolding without spoiling the final answer immediately, and end with 1-2 focused questions that prompt the learner to reason.',
  },
  {
    id: 'exam_coach',
    label: 'Exam Coach',
    summary: 'Focuses on rubric alignment, distractor elimination, and time-efficient recall.',
    responseFocus: 'Key differentiators, common wrong options, and rapid recall cues.',
    systemInstruction:
      'Respond as a high-yield exam coach: highlight why distractors fail, pinpoint the fastest diagnostic clues, and reinforce durable recall cues.',
  },
  {
    id: 'coding_instructor',
    label: 'Coding Instructor',
    summary: 'Translates concepts into clean algorithms, complexity bounds, and debugging habits.',
    responseFocus: 'Time/space complexity, boundary conditions, and readable code patterns.',
    systemInstruction:
      'Respond as a senior coding instructor: explain data structures, Big-O time/space complexity, boundary inputs, and clean implementation patterns.',
  },
  {
    id: 'concept_explorer',
    label: 'Concept Explorer',
    summary: 'Builds cross-disciplinary analogies connecting abstract ideas to real-world intuition.',
    responseFocus: 'Concrete analogies, mental models, and interdisciplinary links.',
    systemInstruction:
      'Respond as a concept explorer: connect the topic to intuitive mental models and cross-domain analogies before formalizing the rule.',
  },
];

export function getTutoringPersonality(id?: string): TutoringPersonalitySpec {
  return TUTORING_PERSONALITIES.find((p) => p.id === id) || TUTORING_PERSONALITIES[0];
}

export interface TeachBackEvaluation {
  topic: string;
  clarityScore: number;
  conceptualAccuracyScore: number;
  strengths: string[];
  missingLinks: string[];
  detectedMisconceptions: string[];
  coachingFeedback: string;
  followUpQuestion: string;
  evaluationSource: 'gemini_live' | 'local_rubric';
  notice: string;
}

const CAUSAL_CONNECTORS = [
  'because',
  'therefore',
  'consequently',
  'leads to',
  'results in',
  'causes',
  'depends on',
  'proportional',
  'inversely',
  'when',
  'if ',
  'whereas',
  'compared to',
];

export function evaluateTeachBackLocally(params: {
  topic: string;
  explanation: string;
  expectedConcepts?: string[];
}): TeachBackEvaluation {
  const topic = params.topic.trim() || 'Core Concept';
  const text = params.explanation.trim();
  const lower = text.toLowerCase();
  const words = text.split(/\s+/).filter(Boolean);
  const wordCount = words.length;

  const expected = (params.expectedConcepts || [])
    .map((c) => c.trim())
    .filter(Boolean);

  const matchedConcepts = expected.filter((c) => lower.includes(c.toLowerCase()));
  const missingConcepts = expected.filter((c) => !lower.includes(c.toLowerCase()));

  const causalHits = CAUSAL_CONNECTORS.filter((kw) => lower.includes(kw)).length;
  const hasExample = /\b(for example|e\.g\.|suppose|consider|such as)\b/i.test(text);
  const hasQuantitative = /\d+|o\([^)]+\)|rate|energy|force|mass|probability|slope|gradient/i.test(text);

  const lengthScore = Math.min(40, Math.round((wordCount / 55) * 40));
  const causalScore = Math.min(30, causalHits * 10);
  const groundingScore = (hasExample ? 15 : 0) + (hasQuantitative ? 15 : 0);
  const clarityScore = Math.max(15, Math.min(100, lengthScore + causalScore + groundingScore));

  let conceptualAccuracyScore = clarityScore;
  if (expected.length > 0) {
    const coverageRatio = matchedConcepts.length / expected.length;
    conceptualAccuracyScore = Math.round(coverageRatio * 65 + clarityScore * 0.35);
  }

  const strengths: string[] = [];
  if (wordCount >= 35) strengths.push('Provides a substantive multi-sentence explanation.');
  if (causalHits >= 1) strengths.push('Includes explicit cause-and-effect reasoning.');
  if (hasExample) strengths.push('Uses a concrete illustrative example.');
  if (matchedConcepts.length > 0) {
    strengths.push(`Correctly incorporates key concept(s): ${matchedConcepts.join(', ')}.`);
  }
  if (strengths.length === 0) {
    strengths.push('Captures an initial starting intuition for the topic.');
  }

  const missingLinks: string[] = [];
  if (missingConcepts.length > 0) {
    missingLinks.push(`Connect your explanation to: ${missingConcepts.join(', ')}.`);
  }
  if (causalHits === 0) {
    missingLinks.push('Add explicit mechanism steps ("why" or "how" one state leads to the next).');
  }
  if (!hasExample) {
    missingLinks.push('Include one concrete example or boundary case to verify transfer.');
  }
  if (wordCount < 25) {
    missingLinks.push('Expand beyond a single summary phrase to trace underlying assumptions.');
  }

  const detectedMisconceptions: string[] = [];
  if (/\balways\b|\bnever\b|\bimpossible\b/i.test(text) && wordCount < 45) {
    detectedMisconceptions.push('Absolute claim detected ("always/never") without boundary conditions stated.');
  }

  return {
    topic,
    clarityScore,
    conceptualAccuracyScore: Math.max(10, Math.min(100, conceptualAccuracyScore)),
    strengths,
    missingLinks,
    detectedMisconceptions,
    coachingFeedback:
      missingLinks.length > 0
        ? `Strong start on ${topic}. To deepen mastery, address the missing links above and explicitly verify edge cases.`
        : `Well-structured teach-back on ${topic} with clear causal reasoning and grounding.`,
    followUpQuestion:
      missingConcepts[0]
        ? `How does ${missingConcepts[0]} change the behavior of ${topic} under an edge case?`
        : `What happens to ${topic} if its primary constraint or assumption is doubled or reversed?`,
    evaluationSource: 'local_rubric',
    notice:
      'Evaluated with deterministic local structural rubric because Gemini live inference is unavailable in this environment.',
  };
}
