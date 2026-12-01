import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCertificateFilename, createCertificatePdfBytes } from './certificatePdf';
import { buildShareUrl, buildSocialShareLinks } from './shareResult';

test('buildShareUrl builds valid HTTPS share URL and rejects unsafe schemes', () => {
  const url = buildShareUrl('https://quizverse.example.com/', 'shr-abc123def456');
  assert.equal(url, 'https://quizverse.example.com/?share=shr-abc123def456');

  assert.throws(() => buildShareUrl('javascript:alert(1)', 'shr-1234'));
  assert.throws(() => buildShareUrl('https://quizverse.example.com', ''));
});

test('buildSocialShareLinks encodes title, score, and share URL for X and LinkedIn', () => {
  const shareUrl = 'https://quizverse.example.com/?share=shr-deadbeef01';
  const links = buildSocialShareLinks({
    url: shareUrl,
    quizTitle: 'Distributed Systems & Consensus',
    percentage: 92,
    passed: true,
    gradeLabel: 'Distinction',
  });

  assert.ok(links.shareText.includes('92%'));
  assert.ok(links.shareText.includes('Distinction'));
  assert.ok(links.xUrl.startsWith('https://twitter.com/intent/tweet?'));
  assert.ok(links.xUrl.includes(encodeURIComponent(shareUrl)));
  assert.ok(links.linkedInUrl.startsWith('https://www.linkedin.com/sharing/share-offsite/?'));
  assert.ok(links.linkedInUrl.includes(encodeURIComponent(shareUrl)));
});

test('buildCertificateFilename sanitizes quiz titles and falls back cleanly when no cert code', () => {
  const passedName = buildCertificateFilename({
    attemptId: 'att-123456789',
    quizTitle: 'Quantum Mechanics & Wave-Particle Foundations!',
    certificateCode: 'QVN-9F8E7D6C',
  });
  assert.equal(passedName, 'QuizVerse-Certificate-QVN-9F8E7D6C-quantum-mechanics-wave-particle-foun.pdf');

  const recordName = buildCertificateFilename({
    attemptId: 'att-123456789',
    quizTitle: 'Security Basics',
    certificateCode: null,
  });
  assert.equal(recordName, 'QuizVerse-Certificate-REC-ATT-1234-security-basics.pdf');
});

test('createCertificatePdfBytes generates a valid styled PDF binary containing result metadata', () => {
  const pdfBytes = createCertificatePdfBytes({
    attemptId: 'att-987654321',
    recipientName: 'Ada Lovelace',
    quizTitle: 'Distributed Systems & Consensus Architecture',
    category: 'Computer Science',
    percentage: 95,
    earnedMarks: 19,
    totalMarks: 20,
    correctCount: 5,
    incorrectCount: 0,
    unansweredCount: 0,
    timeTakenSec: 84,
    gradeLabel: 'Mastery Distinction',
    passed: true,
    certificateCode: 'QVN-CAFE1234',
    submittedAt: '2026-11-25T15:00:00.000Z',
    topicBreakdown: [
      {
        topic: 'Distributed Consensus',
        earnedMarks: 10,
        totalMarks: 10,
        correctCount: 3,
        questionCount: 3,
        accuracyPct: 100,
      },
      {
        topic: 'Logical Time',
        earnedMarks: 9,
        totalMarks: 10,
        correctCount: 2,
        questionCount: 2,
        accuracyPct: 90,
      },
    ],
  });

  assert.ok(pdfBytes instanceof Uint8Array);
  assert.ok(pdfBytes.byteLength > 2000, `Expected PDF > 2000 bytes, got ${pdfBytes.byteLength}`);

  const pdfText = new TextDecoder('latin1').decode(pdfBytes);
  assert.ok(pdfText.startsWith('%PDF-'), 'PDF binary must start with %PDF- header');
  assert.ok(pdfText.includes('Ada Lovelace'));
  assert.ok(pdfText.includes('QVN-CAFE1234'));
  assert.ok(pdfText.includes('Certificate of Assessment Mastery'));
  assert.ok(pdfText.includes('QUIZVERSE NEXUS'));

  // Non-passed assessment produces honest completion record PDF
  const completionPdfBytes = createCertificatePdfBytes({
    attemptId: 'att-incomplete1',
    recipientName: 'Grace Hopper',
    quizTitle: 'Applied Calculus',
    category: 'Mathematics',
    percentage: 40,
    earnedMarks: 4,
    totalMarks: 10,
    correctCount: 2,
    incorrectCount: 2,
    unansweredCount: 0,
    timeTakenSec: 65,
    gradeLabel: 'Developing',
    passed: false,
    certificateCode: null,
    submittedAt: '2026-11-25T15:00:00.000Z',
    topicBreakdown: [],
  });
  const completionText = new TextDecoder('latin1').decode(completionPdfBytes);
  assert.ok(completionText.startsWith('%PDF-'));
  assert.ok(completionText.includes('Certificate of Assessment Completion'));
  assert.ok(completionText.includes('Grace Hopper'));
});
