import type { TopicBreakdown } from '../types/quiz';

export interface MasteryCardData {
  recipientName: string;
  quizTitle: string;
  category: string;
  percentage: number;
  earnedMarks: number;
  totalMarks: number;
  gradeLabel: string;
  passed: boolean;
  correctCount: number;
  incorrectCount: number;
  timeTakenSec: number;
  certificateCode: string | null;
  topicBreakdown: TopicBreakdown[];
  submittedAt: string | null;
}

export function buildShareUrl(origin: string, shareToken: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const cleanToken = shareToken.trim();
  if (!cleanOrigin || !cleanToken) {
    throw new Error('Valid origin and share token are required.');
  }
  const url = new URL(cleanOrigin);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Unsupported share URL protocol.');
  }
  url.pathname = '/';
  url.search = `?share=${encodeURIComponent(cleanToken)}`;
  return url.toString();
}

export function buildSocialShareLinks(opts: {
  url: string;
  quizTitle: string;
  percentage: number;
  passed: boolean;
  gradeLabel: string;
}): { shareText: string; xUrl: string; linkedInUrl: string } {
  const statusPhrase = opts.passed
    ? `earned ${opts.percentage}% (${opts.gradeLabel}) on`
    : `scored ${opts.percentage}% on`;
  const shareText = `I just ${statusPhrase} "${opts.quizTitle}" on QuizVerse Nexus!`;

  const xParams = new URLSearchParams({
    text: shareText,
    url: opts.url,
  });

  const linkedInParams = new URLSearchParams({
    url: opts.url,
  });

  return {
    shareText,
    xUrl: `https://twitter.com/intent/tweet?${xParams.toString()}`,
    linkedInUrl: `https://www.linkedin.com/sharing/share-offsite/?${linkedInParams.toString()}`,
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 4 && ctx.measureText(`${trimmed}...`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed.trimEnd()}...`;
}

export async function renderMasteryCardDataUrl(data: MasteryCardData): Promise<string> {
  if (typeof document === 'undefined') {
    throw new Error('Canvas rendering is only available in browser contexts.');
  }
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to initialize 2D canvas context.');
  }

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, 1200, 630);
  bg.addColorStop(0, '#060913');
  bg.addColorStop(0.55, '#0B1429');
  bg.addColorStop(1, '#101C36');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1200, 630);

  // Subtle architectural grid dots
  ctx.fillStyle = 'rgba(148, 163, 184, 0.1)';
  for (let gx = 48; gx < 1200; gx += 48) {
    for (let gy = 48; gy < 630; gy += 48) {
      ctx.beginPath();
      ctx.arc(gx, gy, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Main outer card
  drawRoundedRect(ctx, 40, 36, 1120, 558, 24);
  ctx.fillStyle = 'rgba(11, 17, 32, 0.92)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = data.passed ? 'rgba(56, 189, 248, 0.45)' : 'rgba(245, 158, 11, 0.45)';
  ctx.stroke();

  // Top accent ribbon
  drawRoundedRect(ctx, 40, 36, 1120, 10, 6);
  const accent = ctx.createLinearGradient(40, 0, 1160, 0);
  accent.addColorStop(0, '#2563EB');
  accent.addColorStop(1, data.passed ? '#10B981' : '#F59E0B');
  ctx.fillStyle = accent;
  ctx.fill();

  // Brand Header
  ctx.fillStyle = '#38BDF8';
  ctx.font = '700 20px "Outfit", system-ui, sans-serif';
  ctx.fillText('QUIZVERSE NEXUS', 84, 98);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`${data.category} · Verified Assessment Mastery`, 84, 128);

  // Status badge on top-right
  const badgeText = data.passed ? `PASSED · ${data.gradeLabel.toUpperCase()}` : 'ASSESSMENT COMPLETED';
  ctx.font = '700 16px "Plus Jakarta Sans", system-ui, sans-serif';
  const badgeWidth = ctx.measureText(badgeText).width + 40;
  drawRoundedRect(ctx, 1116 - badgeWidth, 74, badgeWidth, 42, 10);
  ctx.fillStyle = data.passed ? 'rgba(16, 185, 129, 0.16)' : 'rgba(245, 158, 11, 0.16)';
  ctx.fill();
  ctx.strokeStyle = data.passed ? 'rgba(16, 185, 129, 0.5)' : 'rgba(245, 158, 11, 0.5)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = data.passed ? '#34D399' : '#FBBF24';
  ctx.fillText(badgeText, 1116 - badgeWidth + 20, 101);

  // Recipient & Quiz Title
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '500 20px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`Awarded to ${truncateText(ctx, data.recipientName, 620)}`, 84, 194);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 38px "Outfit", system-ui, sans-serif';
  ctx.fillText(truncateText(ctx, data.quizTitle, 720), 84, 246);

  // Score Dial on Right
  const cx = 965;
  const cy = 275;
  const radius = 104;

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.lineWidth = 18;
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.55)';
  ctx.stroke();

  const pctClamped = Math.max(0, Math.min(100, data.percentage));
  const startAngle = -Math.PI / 2;
  const endAngle = startAngle + (Math.PI * 2 * pctClamped) / 100;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, startAngle, endAngle);
  ctx.lineWidth = 18;
  ctx.lineCap = 'round';
  ctx.strokeStyle = data.passed ? '#10B981' : '#3B82F6';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 46px "JetBrains Mono", monospace';
  ctx.fillText(`${Math.round(pctClamped)}%`, cx, cy + 12);
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 15px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('MASTERY SCORE', cx, cy + 40);
  ctx.textAlign = 'left';

  // Metrics Grid on Left
  const stats = [
    { label: 'MARKS EARNED', value: `${data.earnedMarks} / ${data.totalMarks}` },
    { label: 'CORRECT ANSWERS', value: `${data.correctCount}` },
    { label: 'TIME TAKEN', value: `${data.timeTakenSec}s` },
  ];
  stats.forEach((st, idx) => {
    const sx = 84 + idx * 238;
    const sy = 288;
    drawRoundedRect(ctx, sx, sy, 218, 92, 14);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.7)';
    ctx.stroke();

    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 13px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(st.label, sx + 20, sy + 32);

    ctx.fillStyle = '#F8FAFC';
    ctx.font = '700 26px "JetBrains Mono", monospace';
    ctx.fillText(st.value, sx + 20, sy + 68);
  });

  // Topic Mastery Bars (up to 3 topics)
  const topics = data.topicBreakdown.slice(0, 3);
  if (topics.length > 0) {
    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 14px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('TOPIC MASTERY BREAKDOWN', 84, 422);

    topics.forEach((tb, idx) => {
      const tx = 84 + idx * 346;
      const ty = 442;
      const barW = 310;

      ctx.fillStyle = '#E2E8F0';
      ctx.font = '600 15px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(truncateText(ctx, tb.topic, 235), tx, ty + 14);

      ctx.fillStyle = '#38BDF8';
      ctx.font = '600 15px "JetBrains Mono", monospace';
      ctx.fillText(`${tb.accuracyPct}%`, tx + barW - 44, ty + 14);

      drawRoundedRect(ctx, tx, ty + 28, barW, 10, 5);
      ctx.fillStyle = '#1E293B';
      ctx.fill();

      const fillW = Math.max(8, (barW * Math.max(0, Math.min(100, tb.accuracyPct))) / 100);
      drawRoundedRect(ctx, tx, ty + 28, fillW, 10, 5);
      ctx.fillStyle = '#2563EB';
      ctx.fill();
    });
  }

  // Footer
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.7)';
  ctx.beginPath();
  ctx.moveTo(84, 520);
  ctx.lineTo(1116, 520);
  ctx.stroke();

  const dateStr = new Date(data.submittedAt || Date.now()).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 15px "JetBrains Mono", monospace';
  ctx.fillText(
    data.certificateCode
      ? `Credential ID: ${data.certificateCode} · Issued ${dateStr}`
      : `Completed ${dateStr} · QuizVerse Nexus Verified Result`,
    84,
    556,
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = '#60A5FA';
  ctx.font = '600 15px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Create. Challenge. Compete. Master.', 1116, 556);
  ctx.textAlign = 'left';

  return canvas.toDataURL('image/png');
}
