import type { EarnedBadgeShowcaseItem } from '../lib/achievementsCatalog';

export interface BadgeSnapshotInput {
  badge: EarnedBadgeShowcaseItem;
  recipientName: string;
}

export function buildBadgeShareText(badge: EarnedBadgeShowcaseItem, recipientName?: string): {
  headline: string;
  caption: string;
  xUrl: string;
  linkedInUrl: string;
} {
  const who = recipientName?.trim() || 'I';
  const verb = who === 'I' ? 'unlocked' : `${who} unlocked`;
  const headline = `${badge.title} (${badge.rarity.toUpperCase()} Badge)`;
  const caption =
    who === 'I'
      ? `I just ${verb} the "${badge.title}" (${badge.rarity}) achievement on QuizVerse Nexus! ${badge.description}`
      : `${verb} the "${badge.title}" (${badge.rarity}) achievement on QuizVerse Nexus! ${badge.description}`;

  const appUrl =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://quizversenexus.app';

  const xParams = new URLSearchParams({
    text: caption,
    url: appUrl,
  });
  const linkedInParams = new URLSearchParams({
    url: appUrl,
  });

  return {
    headline,
    caption,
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

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

const RARITY_ACCENT: Record<EarnedBadgeShowcaseItem['rarity'], { primary: string; secondary: string; label: string }> = {
  common: { primary: '#38BDF8', secondary: '#0EA5E9', label: 'COMMON MILESTONE' },
  rare: { primary: '#34D399', secondary: '#10B981', label: 'RARE ACHIEVEMENT' },
  epic: { primary: '#A78BFA', secondary: '#8B5CF6', label: 'EPIC MASTERY' },
  legendary: { primary: '#FBBF24', secondary: '#F59E0B', label: 'LEGENDARY HONOR' },
};

/**
 * Generates a social-media-ready 1200x630 PNG achievement badge card via HTML5 Canvas.
 */
export async function renderAchievementSnapshotDataUrl({
  badge,
  recipientName,
}: BadgeSnapshotInput): Promise<string> {
  if (typeof document === 'undefined') {
    throw new Error('Achievement snapshot rendering is only available in browser contexts.');
  }
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to initialize 2D canvas context.');
  }

  const theme = RARITY_ACCENT[badge.rarity] || RARITY_ACCENT.rare;

  const bg = ctx.createLinearGradient(0, 0, 1200, 630);
  bg.addColorStop(0, '#050812');
  bg.addColorStop(0.55, '#0B1326');
  bg.addColorStop(1, '#111C38');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1200, 630);

  // Subtle architectural grid dots
  ctx.fillStyle = 'rgba(148, 163, 184, 0.09)';
  for (let gx = 48; gx < 1200; gx += 48) {
    for (let gy = 48; gy < 630; gy += 48) {
      ctx.beginPath();
      ctx.arc(gx, gy, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Outer card frame
  drawRoundedRect(ctx, 44, 40, 1112, 550, 24);
  ctx.fillStyle = 'rgba(11, 17, 32, 0.94)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = theme.primary;
  ctx.stroke();

  // Top accent ribbon
  drawRoundedRect(ctx, 44, 40, 1112, 10, 6);
  const accent = ctx.createLinearGradient(44, 0, 1156, 0);
  accent.addColorStop(0, '#2563EB');
  accent.addColorStop(1, theme.primary);
  ctx.fillStyle = accent;
  ctx.fill();

  // Brand header
  ctx.fillStyle = '#38BDF8';
  ctx.font = '700 20px "Outfit", system-ui, sans-serif';
  ctx.fillText('QUIZVERSE NEXUS', 90, 104);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`Achievement Showcase · ${badge.category.toUpperCase()}`, 90, 134);

  // Rarity label top-right
  ctx.font = '700 16px "JetBrains Mono", monospace';
  const rarityWidth = ctx.measureText(theme.label).width + 38;
  drawRoundedRect(ctx, 1110 - rarityWidth, 80, rarityWidth, 40, 10);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
  ctx.fill();
  ctx.strokeStyle = theme.primary;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = theme.primary;
  ctx.fillText(theme.label, 1110 - rarityWidth + 19, 106);

  // Emblem seal on right
  const cx = 965;
  const cy = 292;
  ctx.beginPath();
  ctx.arc(cx, cy, 112, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = theme.primary;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 92, 0, Math.PI * 2);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = theme.primary;
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.fillText(badge.rarity.toUpperCase(), cx, cy - 10);
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 28px "Outfit", system-ui, sans-serif';
  ctx.fillText('UNLOCKED', cx, cy + 26);
  ctx.textAlign = 'left';

  // Recipient & Badge Title
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '500 20px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`Awarded to ${(recipientName || 'QuizVerse Scholar').slice(0, 48)}`, 90, 210);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 44px "Outfit", system-ui, sans-serif';
  ctx.fillText(badge.title, 90, 268, 710);

  // Description lines
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '400 22px "Plus Jakarta Sans", system-ui, sans-serif';
  const descLines = wrapTextLines(ctx, badge.howAchieved, 690, 3);
  descLines.forEach((line, idx) => {
    ctx.fillText(line, 90, 324 + idx * 34);
  });

  // Criteria box
  drawRoundedRect(ctx, 90, 442, 700, 62, 12);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.8)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 14px "JetBrains Mono", monospace';
  ctx.fillText(`CRITERIA: ${badge.criteriaLabel.toUpperCase()}`, 112, 479);

  // Footer
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.7)';
  ctx.beginPath();
  ctx.moveTo(90, 528);
  ctx.lineTo(1110, 528);
  ctx.stroke();

  const dateStr = badge.awardedAt
    ? new Date(badge.awardedAt).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : new Date().toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 15px "JetBrains Mono", monospace';
  ctx.fillText(`Verified Milestone · Earned ${dateStr}`, 90, 560);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#60A5FA';
  ctx.font = '600 15px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Create. Challenge. Compete. Master.', 1110, 560);
  ctx.textAlign = 'left';

  return canvas.toDataURL('image/png');
}
