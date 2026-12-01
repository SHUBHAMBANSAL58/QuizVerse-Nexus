import { jsPDF } from 'jspdf';
import type { TopicBreakdown } from '../types/quiz';

export interface CertificatePdfInput {
  attemptId: string;
  recipientName: string;
  quizTitle: string;
  category: string;
  percentage: number;
  earnedMarks: number;
  totalMarks: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  timeTakenSec: number;
  gradeLabel: string;
  passed: boolean;
  certificateCode: string | null;
  submittedAt: string | null;
  topicBreakdown: TopicBreakdown[];
}

export function buildCertificateFilename(input: Pick<CertificatePdfInput, 'certificateCode' | 'quizTitle' | 'attemptId'>): string {
  const slug = input.quizTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  const code = (input.certificateCode || `REC-${input.attemptId.slice(0, 8).toUpperCase()}`).replace(
    /[^A-Za-z0-9_-]/g,
    '',
  );
  return `QuizVerse-Certificate-${code}-${slug || 'assessment'}.pdf`;
}

export function buildCertificatePdfDocument(
  input: CertificatePdfInput,
  emblemDataUrl?: string | null,
): jsPDF {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'pt',
    format: 'a4',
    compress: false,
  });

  const pageW = doc.internal.pageSize.getWidth(); // ~841.89
  const pageH = doc.internal.pageSize.getHeight(); // ~595.28

  // Base paper background
  doc.setFillColor(248, 250, 252); // #F8FAFC
  doc.rect(0, 0, pageW, pageH, 'F');

  // Outer architectural dark navy frame
  doc.setDrawColor(15, 23, 42); // #0F172A
  doc.setLineWidth(4);
  doc.rect(24, 24, pageW - 48, pageH - 48);

  // Inner metallic accent border
  doc.setDrawColor(input.passed ? 37 : 100, input.passed ? 99 : 116, input.passed ? 235 : 139);
  doc.setLineWidth(1.5);
  doc.rect(34, 34, pageW - 68, pageH - 68);

  // Top Header Banner
  doc.setFillColor(11, 17, 32); // #0B1120
  doc.rect(34, 34, pageW - 68, 86, 'F');

  // Gold accent line under header
  doc.setFillColor(input.passed ? 37 : 217, input.passed ? 99 : 119, input.passed ? 235 : 6);
  doc.rect(34, 120, pageW - 68, 4, 'F');

  // Header Brand & Credential Classification
  doc.setTextColor(56, 189, 248); // #38BDF8
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('QUIZVERSE NEXUS', 60, 72);

  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(
    input.passed
      ? 'OFFICIAL VERIFIED MASTERY CREDENTIAL'
      : 'ASSESSMENT COMPLETION & PERFORMANCE RECORD',
    60,
    92,
  );

  // Top-right badge pill
  const badgeLabel = input.passed
    ? `PASSED · ${input.gradeLabel.toUpperCase()}`
    : `COMPLETED · ${input.percentage}%`;
  doc.setFillColor(input.passed ? 16 : 245, input.passed ? 185 : 158, input.passed ? 129 : 11);
  doc.roundedRect(pageW - 230, 56, 170, 32, 6, 6, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(badgeLabel, pageW - 145, 76, { align: 'center' });

  // Main Certificate Title
  doc.setTextColor(15, 23, 42);
  doc.setFont('times', 'bold');
  doc.setFontSize(28);
  doc.text(
    input.passed ? 'Certificate of Assessment Mastery' : 'Certificate of Assessment Completion',
    pageW / 2,
    166,
    { align: 'center' },
  );

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text('This document certifies that', pageW / 2, 192, { align: 'center' });

  // Recipient Name
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(26);
  const recipientLines = doc.splitTextToSize(input.recipientName, 620) as string[];
  doc.text(recipientLines[0] || 'Participant', pageW / 2, 226, { align: 'center' });

  // Underline beneath recipient name
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(1);
  doc.line(pageW / 2 - 210, 236, pageW / 2 + 210, 236);

  // Assessment Description
  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text(
    input.passed
      ? 'has successfully met all evaluation criteria and passed the verified assessment:'
      : 'has completed the proctored evaluation record for the assessment:',
    pageW / 2,
    258,
    { align: 'center' },
  );

  doc.setTextColor(30, 58, 138); // #1E3A8A
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  const titleLines = doc.splitTextToSize(`${input.quizTitle} (${input.category})`, 660) as string[];
  doc.text(titleLines.slice(0, 2), pageW / 2, 282, { align: 'center' });

  // 4-Metric Summary Strip
  const metricTop = titleLines.length > 1 ? 316 : 306;
  const boxW = 166;
  const boxGap = 16;
  const startX = (pageW - (boxW * 4 + boxGap * 3)) / 2;

  const metrics = [
    { label: 'FINAL SCORE', value: `${input.percentage}%` },
    { label: 'MARKS EARNED', value: `${input.earnedMarks} / ${input.totalMarks}` },
    { label: 'ACCURACY', value: `${input.correctCount} Correct / ${input.incorrectCount} Missed` },
    { label: 'COMPLETION TIME', value: `${input.timeTakenSec} sec` },
  ];

  metrics.forEach((m, i) => {
    const mx = startX + i * (boxW + boxGap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(1);
    doc.roundedRect(mx, metricTop, boxW, 56, 6, 6, 'FD');

    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(m.label, mx + boxW / 2, metricTop + 20, { align: 'center' });

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(m.value, mx + boxW / 2, metricTop + 41, { align: 'center' });
  });

  // Topic Mastery Breakdown Row (up to 3 topics)
  const topics = input.topicBreakdown.slice(0, 3);
  const topicTop = metricTop + 74;
  if (topics.length > 0) {
    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text('TOPIC PROFICIENCY SNAPSHOT', startX, topicTop);

    const tWidth = 224;
    const tGap = 18;
    topics.forEach((tb, idx) => {
      const tx = startX + idx * (tWidth + tGap);
      const ty = topicTop + 10;
      doc.setFillColor(241, 245, 249);
      doc.roundedRect(tx, ty, tWidth, 34, 4, 4, 'F');

      doc.setTextColor(30, 41, 59);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      const topicName = tb.topic.length > 26 ? `${tb.topic.slice(0, 24)}..` : tb.topic;
      doc.text(topicName, tx + 10, ty + 14);

      doc.setTextColor(37, 99, 235);
      doc.text(`${tb.accuracyPct}%`, tx + tWidth - 10, ty + 14, { align: 'right' });

      // Bar track
      doc.setFillColor(203, 213, 225);
      doc.roundedRect(tx + 10, ty + 21, tWidth - 20, 6, 3, 3, 'F');
      // Bar fill
      const fillW = Math.max(4, ((tWidth - 20) * Math.max(0, Math.min(100, tb.accuracyPct))) / 100);
      doc.setFillColor(37, 99, 235);
      doc.roundedRect(tx + 10, ty + 21, fillW, 6, 3, 3, 'F');
    });
  }

  // Footer Verification & Crest Section
  const footerY = pageH - 108;
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(1);
  doc.line(60, footerY, pageW - 60, footerY);

  // Crest Emblem (either real JPEG image data URL or crisp vector seal)
  const sealX = 96;
  const sealY = footerY + 42;
  if (emblemDataUrl) {
    try {
      doc.addImage(emblemDataUrl, 'JPEG', 64, footerY + 12, 58, 58);
    } catch {
      drawVectorSeal(doc, sealX, sealY, input.passed);
    }
  } else {
    drawVectorSeal(doc, sealX, sealY, input.passed);
  }

  const issueDate = new Date(input.submittedAt || Date.now()).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const verificationId = input.certificateCode || `SCORE-${input.attemptId.slice(0, 8).toUpperCase()}`;

  doc.setTextColor(15, 23, 42);
  doc.setFont('courier', 'bold');
  doc.setFontSize(10);
  doc.text(`Verification ID: ${verificationId}`, 136, footerY + 26);

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`Issued on ${issueDate} · QuizVerse Nexus Assessment Engine`, 136, footerY + 43);

  doc.setTextColor(100, 116, 139);
  doc.setFontSize(8);
  doc.text(
    'Internal QuizVerse Nexus completion credential verifying platform results; does not confer external accreditation.',
    136,
    footerY + 60,
  );

  // Right-side Signature Block
  doc.setDrawColor(100, 116, 139);
  doc.line(pageW - 240, footerY + 42, pageW - 64, footerY + 42);
  doc.setTextColor(15, 23, 42);
  doc.setFont('times', 'italic');
  doc.setFontSize(14);
  doc.text('Dr. Elena Vance', pageW - 152, footerY + 34, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('CHIEF CURRICULUM ARCHITECT', pageW - 152, footerY + 55, { align: 'center' });

  doc.setProperties({
    title: `${input.quizTitle} - QuizVerse Nexus Certificate`,
    subject: `Score ${input.percentage}% (${verificationId})`,
    author: 'QuizVerse Nexus',
    creator: 'QuizVerse Nexus Assessment Engine',
  });

  return doc;
}

function drawVectorSeal(doc: jsPDF, cx: number, cy: number, passed: boolean) {
  doc.setFillColor(passed ? 37 : 100, passed ? 99 : 116, passed ? 235 : 139);
  doc.circle(cx, cy, 26, 'F');
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(1.5);
  doc.circle(cx, cy, 21, 'S');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('QVN', cx, cy - 1, { align: 'center' });
  doc.setFontSize(6.5);
  doc.text(passed ? 'VERIFIED' : 'RECORD', cx, cy + 9, { align: 'center' });
}

export function createCertificatePdfBytes(input: CertificatePdfInput, emblemDataUrl?: string | null): Uint8Array {
  const doc = buildCertificatePdfDocument(input, emblemDataUrl);
  const ab = doc.output('arraybuffer');
  return new Uint8Array(ab);
}

async function loadImageAsJpegDataUrl(url: string): Promise<string | null> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || 256;
        canvas.height = img.naturalHeight || 256;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0);
        resolve(canvas.toDataURL('image/jpeg', 0.9));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export async function downloadCertificatePdf(
  input: CertificatePdfInput,
  emblemUrl = '/src/assets/images/certificate_emblem_1795526152626.jpg',
): Promise<string> {
  const emblemDataUrl = await loadImageAsJpegDataUrl(emblemUrl);
  const doc = buildCertificatePdfDocument(input, emblemDataUrl);
  const filename = buildCertificateFilename(input);
  doc.save(filename);
  return filename;
}
