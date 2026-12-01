import type { AttemptSummary, QuestionRecord, QuizRecord } from '../types/quiz';

export interface XapiStatement {
  id: string;
  version: '1.0.3';
  timestamp: string;
  actor: {
    objectType: 'Agent';
    name: string;
    mbox: string;
  };
  verb: {
    id: string;
    display: Record<string, string>;
  };
  object: {
    objectType: 'Activity';
    id: string;
    definition: {
      name: Record<string, string>;
      description: Record<string, string>;
      type: string;
      moreInfo?: string;
    };
  };
  result?: {
    score?: {
      scaled: number;
      raw: number;
      min: number;
      max: number;
    };
    success?: boolean;
    completion?: boolean;
    duration?: string;
  };
  context?: {
    platform: string;
    extensions?: Record<string, unknown>;
  };
}

function toIsoDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return mins > 0 ? `PT${mins}M${secs}S` : `PT${secs}S`;
}

export function buildQuizXapiStatements(params: {
  quiz: QuizRecord;
  questions: QuestionRecord[];
  actorName: string;
  actorEmail: string;
  originUrl?: string;
}): XapiStatement[] {
  const baseUrl = (params.originUrl || 'https://quizverse-nexus.app').replace(/\/+$/, '');
  const now = new Date().toISOString();
  const safeEmail = params.actorEmail.includes('@') ? params.actorEmail : 'learner@quizverse-nexus.local';

  const quizStatement: XapiStatement = {
    id: `xapi-qz-${params.quiz.id}`,
    version: '1.0.3',
    timestamp: params.quiz.updatedAt || now,
    actor: {
      objectType: 'Agent',
      name: params.actorName || 'QuizVerse Author',
      mbox: `mailto:${safeEmail}`,
    },
    verb: {
      id: 'http://adlnet.gov/expapi/verbs/authored',
      display: { 'en-US': 'authored' },
    },
    object: {
      objectType: 'Activity',
      id: `${baseUrl}/quizzes/${params.quiz.id}`,
      definition: {
        name: { 'en-US': params.quiz.title },
        description: { 'en-US': params.quiz.description || params.quiz.category },
        type: 'http://adlnet.gov/expapi/activities/assessment',
      },
    },
    context: {
      platform: 'QuizVerse Nexus',
      extensions: {
        'https://quizverse-nexus.app/xapi/category': params.quiz.category,
        'https://quizverse-nexus.app/xapi/difficulty': params.quiz.difficulty,
        'https://quizverse-nexus.app/xapi/questionCount': params.questions.length,
        'https://quizverse-nexus.app/xapi/passingScorePct': params.quiz.passingScore,
      },
    },
  };

  const itemStatements: XapiStatement[] = params.questions.map((q) => ({
    id: `xapi-q-${q.id}`,
    version: '1.0.3',
    timestamp: now,
    actor: quizStatement.actor,
    verb: {
      id: 'http://adlnet.gov/expapi/verbs/initialized',
      display: { 'en-US': 'defined' },
    },
    object: {
      objectType: 'Activity',
      id: `${baseUrl}/quizzes/${params.quiz.id}/questions/${q.id}`,
      definition: {
        name: { 'en-US': q.title },
        description: { 'en-US': q.learningObjective || q.topic },
        type: 'http://adlnet.gov/expapi/activities/cmi.interaction',
      },
    },
    context: {
      platform: 'QuizVerse Nexus',
      extensions: {
        'https://quizverse-nexus.app/xapi/questionType': q.type,
        'https://quizverse-nexus.app/xapi/cognitiveLevel': q.cognitiveLevel || 'understand',
        'https://quizverse-nexus.app/xapi/topic': q.topic,
        'https://quizverse-nexus.app/xapi/marks': q.marks,
      },
    },
  }));

  return [quizStatement, ...itemStatements];
}

export function buildAttemptXapiStatement(params: {
  attempt: AttemptSummary;
  learnerName: string;
  learnerEmail: string;
  originUrl?: string;
}): XapiStatement {
  const baseUrl = (params.originUrl || 'https://quizverse-nexus.app').replace(/\/+$/, '');
  const safeEmail = params.learnerEmail.includes('@') ? params.learnerEmail : 'learner@quizverse-nexus.local';
  const scaled = Math.max(0, Math.min(1, Number((params.attempt.percentage / 100).toFixed(4))));

  return {
    id: `xapi-att-${params.attempt.id}`,
    version: '1.0.3',
    timestamp: params.attempt.submittedAt || params.attempt.startedAt,
    actor: {
      objectType: 'Agent',
      name: params.learnerName || 'Learner',
      mbox: `mailto:${safeEmail}`,
    },
    verb: {
      id: params.attempt.passed
        ? 'http://adlnet.gov/expapi/verbs/passed'
        : 'http://adlnet.gov/expapi/verbs/completed',
      display: { 'en-US': params.attempt.passed ? 'passed' : 'completed' },
    },
    object: {
      objectType: 'Activity',
      id: `${baseUrl}/quizzes/${params.attempt.quizId}`,
      definition: {
        name: { 'en-US': params.attempt.quizTitle },
        description: { 'en-US': `Category: ${params.attempt.category}` },
        type: 'http://adlnet.gov/expapi/activities/assessment',
      },
    },
    result: {
      score: {
        scaled,
        raw: params.attempt.earnedMarks,
        min: 0,
        max: params.attempt.totalMarks,
      },
      success: Boolean(params.attempt.passed),
      completion: params.attempt.status === 'submitted',
      duration: toIsoDuration(params.attempt.timeTakenSec),
    },
    context: {
      platform: 'QuizVerse Nexus',
      extensions: {
        'https://quizverse-nexus.app/xapi/attemptId': params.attempt.id,
        'https://quizverse-nexus.app/xapi/certificateCode': params.attempt.certificateCode || null,
      },
    },
  };
}

export function isPrivateOrBlockedIpv4(host: string): boolean {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return false;
  const octets = match.slice(1).map((n) => Number(n));
  if (octets.some((o) => Number.isNaN(o) || o < 0 || o > 255)) return true;
  const [a, b] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function extractMappedIpv4FromIpv6(host: string): string | null {
  const lower = host.toLowerCase();
  const dottedMatch = /(?:^|:)ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i.exec(lower);
  if (dottedMatch) return dottedMatch[1];

  const hexMatch = /^(?:::ffff:|0:0:0:0:0:ffff:)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(lower);
  if (hexMatch) {
    const hi = parseInt(hexMatch[1], 16);
    const lo = parseInt(hexMatch[2], 16);
    if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
      return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    }
  }
  return null;
}

export function isPrivateOrBlockedIpAddress(ip: string): boolean {
  const host = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (isPrivateOrBlockedIpv4(host)) return true;
  const mapped = extractMappedIpv4FromIpv6(host);
  if (mapped && isPrivateOrBlockedIpv4(mapped)) return true;
  if (
    host === '::1' ||
    host === '::' ||
    host === '0:0:0:0:0:0:0:1' ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('64:ff9b:') ||
    host.startsWith('2002:') ||
    host.startsWith('::ffff:')
  ) {
    return true;
  }
  return false;
}

/**
 * Validates outbound webhook URLs against SSRF targets:
 * requires https:// (or http:// only for public non-private hosts), rejects credentials,
 * localhost, .local/.internal domains, IPv6 loopback/ULA/link-local/NAT64/mapped-IPv4, and RFC1918/metadata IPv4 ranges.
 */
export function validatePublicWebhookUrl(rawUrl: string): { valid: boolean; normalizedUrl?: string; reason?: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, reason: 'Webhook URL is required.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Webhook URL must be a valid absolute URL.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, reason: 'Webhook URL must use https:// or http://.' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'Webhook URL cannot contain embedded credentials.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    return { valid: false, reason: 'Webhook hostname is missing.' };
  }

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return { valid: false, reason: 'Localhost and internal metadata hostnames are blocked.' };
  }

  if (isPrivateOrBlockedIpAddress(host)) {
    return { valid: false, reason: 'Private, loopback, and link-local IP addresses are blocked.' };
  }

  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host) || /^0[0-7]+\./.test(host)) {
    return { valid: false, reason: 'Numeric/octal/hexadecimal IP literals are blocked.' };
  }

  return { valid: true, normalizedUrl: parsed.toString() };
}

