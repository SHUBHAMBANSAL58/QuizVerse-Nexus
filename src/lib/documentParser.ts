export interface ParsedDocumentSection {
  id: string;
  heading: string;
  content: string;
  sourceRef: string;
  wordCount: number;
}

export interface ParsedDocumentResult {
  title: string;
  format: 'markdown' | 'csv' | 'pdf_text' | 'plain_text';
  charCount: number;
  wordCount: number;
  sections: ParsedDocumentSection[];
  detectedTopics: string[];
  warnings: string[];
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'are', 'was', 'were',
  'have', 'has', 'had', 'not', 'but', 'can', 'will', 'all', 'any', 'each', 'which',
  'when', 'where', 'what', 'how', 'why', 'who', 'use', 'using', 'used', 'more', 'most',
  'such', 'than', 'then', 'only', 'also', 'between', 'through', 'about', 'under', 'over',
]);

function extractPdfReadableText(raw: string): { text: string; scannedWarning: boolean } {
  // Extract text strings inside PDF text-showing operators: (...) Tj or [(...)] TJ
  const matches: string[] = [];
  const parenRegex = /\(([^()\\]{2,}|(?:\\.|[^()\\]){2,})\)/g;
  let m: RegExpExecArray | null;
  while ((m = parenRegex.exec(raw)) !== null) {
    const cleaned = m[1]
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, ' ')
      .replace(/\\t/g, ' ')
      .replace(/\\\(/g, '(')
      .replace(/\\\)/g, ')')
      .replace(/\\\\/g, '\\')
      .replace(/[^\x20-\x7E\n]/g, ' ')
      .trim();
    if (cleaned.length >= 2 && /[a-zA-Z0-9]/.test(cleaned)) {
      matches.push(cleaned);
    }
  }
  const joined = matches.join(' ').replace(/\s{2,}/g, ' ').trim();
  return {
    text: joined,
    scannedWarning: joined.length < 40,
  };
}

function parseCsvToSections(raw: string, baseTitle: string): ParsedDocumentSection[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const header = lines[0];
  const rows = lines.slice(1, 121);
  const sections: ParsedDocumentSection[] = [];
  const chunkSize = 15;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const slice = rows.slice(i, i + chunkSize);
    const content = [`Columns: ${header}`, ...slice].join('\n');
    const idx = sections.length + 1;
    sections.push({
      id: `sec-${idx}`,
      heading: `${baseTitle} (Rows ${i + 1}–${i + slice.length})`,
      content,
      sourceRef: `[CSV Rows ${i + 1}-${i + slice.length}]`,
      wordCount: content.split(/\s+/).filter(Boolean).length,
    });
  }
  if (sections.length === 0) {
    sections.push({
      id: 'sec-1',
      heading: `${baseTitle} (Header)`,
      content: header,
      sourceRef: '[CSV Header]',
      wordCount: header.split(/\s+/).filter(Boolean).length,
    });
  }
  return sections;
}

function detectKeyTopics(text: string): string[] {
  const counts = new Map<string, number>();
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 4 && !STOP_WORDS.has(t) && !/^\d+$/.test(t));

  for (const t of tokens) {
    counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([word]) => word.charAt(0).toUpperCase() + word.slice(1));
}

export function parseStudyDocument(
  rawInput: string,
  fileName = 'study-notes.txt',
): ParsedDocumentResult {
  const warnings: string[] = [];
  const lowerName = fileName.toLowerCase();
  let format: ParsedDocumentResult['format'] = 'plain_text';
  let text = String(rawInput || '').replace(/\r\n/g, '\n');

  if (lowerName.endsWith('.pdf') || text.trimStart().startsWith('%PDF-')) {
    format = 'pdf_text';
    const pdfRes = extractPdfReadableText(text);
    text = pdfRes.text;
    if (pdfRes.scannedWarning) {
      warnings.push(
        'Limited selectable text found in this PDF. For scanned or image-heavy PDFs, paste key excerpts or upload a page screenshot in Vision Analysis.',
      );
    }
  } else if (lowerName.endsWith('.csv')) {
    format = 'csv';
  } else if (lowerName.endsWith('.md') || /^#{1,3}\s+/m.test(text)) {
    format = 'markdown';
  }

  // Strip control characters except newlines and tabs
  text = text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').trim();
  const baseTitle = fileName.replace(/\.[^.]+$/, '') || 'Study Document';

  if (!text) {
    return {
      title: baseTitle,
      format,
      charCount: 0,
      wordCount: 0,
      sections: [],
      detectedTopics: [],
      warnings: warnings.length > 0 ? warnings : ['Document contains no readable text.'],
    };
  }

  let sections: ParsedDocumentSection[] = [];

  if (format === 'csv') {
    sections = parseCsvToSections(text, baseTitle);
  } else if (format === 'markdown') {
    const lines = text.split('\n');
    let currentHeading = baseTitle;
    let buffer: string[] = [];

    const flush = () => {
      const content = buffer.join('\n').trim();
      if (!content) return;
      const idx = sections.length + 1;
      sections.push({
        id: `sec-${idx}`,
        heading: currentHeading,
        content: content.slice(0, 2200),
        sourceRef: `[Section ${idx}: ${currentHeading}]`,
        wordCount: content.split(/\s+/).filter(Boolean).length,
      });
    };

    for (const line of lines) {
      const hMatch = line.match(/^#{1,3}\s+(.+)$/);
      if (hMatch) {
        flush();
        currentHeading = hMatch[1].trim().slice(0, 90);
        buffer = [];
      } else {
        buffer.push(line);
      }
    }
    flush();
  }

  if (sections.length === 0) {
    // Chunk plain text cleanly into ~1200-char segments on paragraph boundaries
    const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    let current = '';
    for (const para of paragraphs) {
      if (current.length + para.length + 2 > 1200 && current.length > 0) {
        const idx = sections.length + 1;
        sections.push({
          id: `sec-${idx}`,
          heading: `${baseTitle} — Part ${idx}`,
          content: current,
          sourceRef: `[Part ${idx}: ${baseTitle}]`,
          wordCount: current.split(/\s+/).filter(Boolean).length,
        });
        current = para;
      } else {
        current = current ? `${current}\n\n${para}` : para;
      }
    }
    if (current) {
      const idx = sections.length + 1;
      sections.push({
        id: `sec-${idx}`,
        heading: `${baseTitle} — Part ${idx}`,
        content: current.slice(0, 2200),
        sourceRef: `[Part ${idx}: ${baseTitle}]`,
        wordCount: current.split(/\s+/).filter(Boolean).length,
      });
    }
  }

  const boundedSections = sections.slice(0, 12);
  if (sections.length > 12) {
    warnings.push(`Document truncated to first 12 sections (of ${sections.length}) for focused generation.`);
  }

  const wordCount = text.split(/\s+/).filter(Boolean).length;
  return {
    title: baseTitle,
    format,
    charCount: text.length,
    wordCount,
    sections: boundedSections,
    detectedTopics: detectKeyTopics(text),
    warnings,
  };
}
