import type { AttemptAnalysis, QuestionRecord, SubmittedResponseMap } from '../types/quiz';

export function formatExportAnswer(q: QuestionRecord, val: unknown, isOfficialKey: boolean): string {
  if (val === undefined || val === null || val === '') {
    return isOfficialKey ? 'N/A' : 'No response';
  }
  if (q.type === 'numeric') {
    if (typeof val === 'object' && val !== null && 'value' in val) {
      const obj = val as { value: unknown; tolerance?: unknown };
      const tol = Number(obj.tolerance ?? 0);
      return tol > 0 ? `${obj.value} (±${tol})` : String(obj.value);
    }
    return String(val);
  }
  if (q.type === 'true_false') {
    const s = String(val).toLowerCase();
    return s === 'true' ? 'True' : s === 'false' ? 'False' : String(val);
  }
  if (Array.isArray(val)) {
    return val
      .map((item) => {
        const opt = q.options.find((o) => o.id === String(item));
        return opt ? `${opt.id.toUpperCase()}. ${opt.text}` : String(item);
      })
      .join(', ');
  }
  if (typeof val === 'object') {
    return Object.entries(val as Record<string, unknown>)
      .map(([k, v]) => `${k} -> ${v}`)
      .join('; ');
  }
  const opt = q.options.find((o) => o.id === String(val));
  if (opt) {
    return `${opt.id.toUpperCase()}. ${opt.text}`;
  }
  return String(val);
}

export function buildStudyNotesMarkdown(params: {
  quizTitle: string;
  category: string;
  recipientName: string;
  percentage: number;
  questions: QuestionRecord[];
  answers: SubmittedResponseMap;
  analysis: AttemptAnalysis;
  showAnswers: boolean;
  submittedAt: string | null;
}): string {
  const {
    quizTitle,
    category,
    recipientName,
    percentage,
    questions,
    answers,
    analysis,
    showAnswers,
    submittedAt,
  } = params;

  const evalMap = new Map(analysis.evaluations.map((ev) => [ev.questionId, ev]));
  const missedQuestions = questions.filter((q) => {
    const ev = evalMap.get(q.id);
    return !ev || !ev.isCorrect;
  });

  const dateStr = submittedAt ? new Date(submittedAt).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);

  const lines: string[] = [
    `# Study Guide: ${quizTitle}`,
    '',
    `- **Learner:** ${recipientName}`,
    `- **Category:** ${category}`,
    `- **Score:** ${percentage}% (${analysis.earnedMarks} / ${analysis.totalMarks} marks)`,
    `- **Date:** ${dateStr}`,
    '',
  ];

  if (analysis.recommendations.length > 0) {
    lines.push('## Diagnostic Focus Areas', '');
    for (const rec of analysis.recommendations) {
      lines.push(`- ${rec}`);
    }
    lines.push('');
  }

  lines.push(`## Missed & Review Questions (${missedQuestions.length})`, '');

  if (missedQuestions.length === 0) {
    lines.push('All questions were answered correctly on this attempt. Great mastery!');
    lines.push('');
  } else {
    missedQuestions.forEach((q, idx) => {
      const ev = evalMap.get(q.id);
      const userAns = formatExportAnswer(q, answers[q.id], false);
      const officialAns = showAnswers
        ? formatExportAnswer(q, q.correctAnswer, true)
        : 'Hidden by assessment policy';
      lines.push(`### ${idx + 1}. ${q.title}`);
      lines.push(`- **Topic:** ${q.topic} | **Difficulty:** ${q.difficulty} | **Points:** ${ev?.earnedMarks ?? 0} / ${ev?.maxMarks ?? q.marks}`);
      lines.push(`- **Your Response:** ${userAns}`);
      lines.push(`- **Official Answer:** ${officialAns}`);
      if (showAnswers && q.explanation) {
        lines.push(`- **Explanation:** ${q.explanation}`);
      }
      lines.push('');
    });
  }

  return lines.join('\n');
}

export function escapeCsvCell(raw: unknown): string {
  let s = String(raw ?? '');
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

export function buildResultsCsv(params: {
  attemptId: string;
  quizTitle: string;
  category: string;
  recipientName: string;
  percentage: number;
  earnedMarks: number;
  totalMarks: number;
  passed: boolean;
  timeTakenSec: number;
  submittedAt: string | null;
  questions: QuestionRecord[];
  answers: SubmittedResponseMap;
  analysis: AttemptAnalysis;
  showAnswers: boolean;
}): string {
  const {
    attemptId,
    quizTitle,
    category,
    recipientName,
    percentage,
    earnedMarks,
    totalMarks,
    passed,
    timeTakenSec,
    submittedAt,
    questions,
    answers,
    analysis,
    showAnswers,
  } = params;

  const evalMap = new Map(analysis.evaluations.map((ev) => [ev.questionId, ev]));

  const rows: string[] = [];
  rows.push(['Metric', 'Value'].map(escapeCsvCell).join(','));
  rows.push(['Attempt ID', attemptId].map(escapeCsvCell).join(','));
  rows.push(['Learner', recipientName].map(escapeCsvCell).join(','));
  rows.push(['Quiz Title', quizTitle].map(escapeCsvCell).join(','));
  rows.push(['Category', category].map(escapeCsvCell).join(','));
  rows.push(['Score (%)', percentage].map(escapeCsvCell).join(','));
  rows.push(['Earned Marks', `${earnedMarks}/${totalMarks}`].map(escapeCsvCell).join(','));
  rows.push(['Status', passed ? 'Passed' : 'Needs Review'].map(escapeCsvCell).join(','));
  rows.push(['Time Taken (sec)', timeTakenSec].map(escapeCsvCell).join(','));
  rows.push(['Submitted At', submittedAt || ''].map(escapeCsvCell).join(','));
  rows.push('');

  rows.push(
    [
      'Question #',
      'Topic',
      'Difficulty',
      'Prompt',
      'Your Response',
      'Official Answer',
      'Outcome',
      'Earned Marks',
      'Max Marks',
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  questions.forEach((q, idx) => {
    const ev = evalMap.get(q.id);
    const outcome = ev?.isCorrect
      ? 'Correct'
      : ev?.isPartial
        ? 'Partial Credit'
        : ev?.isAnswered
          ? 'Incorrect'
          : 'Unanswered';

    rows.push(
      [
        idx + 1,
        q.topic,
        q.difficulty,
        q.title,
        formatExportAnswer(q, answers[q.id], false),
        showAnswers ? formatExportAnswer(q, q.correctAnswer, true) : 'Hidden',
        outcome,
        ev?.earnedMarks ?? 0,
        ev?.maxMarks ?? q.marks,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  });

  return rows.join('\n');
}
