import { Router, type Response } from 'express';
import { rateLimit, requireAuth, type AuthedRequest } from '../auth';
import { analyzeEducationalImage } from '../aiService';
import { isFeatureEnabled } from '../observability';
import { parseStudyDocument } from '../../src/lib/documentParser';

const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export function createMultimodalRouter(): Router {
  const router = Router();

  router.post('/multimodal/parse-document', requireAuth, (req: AuthedRequest, res: Response) => {
    if (!isFeatureEnabled('multimodal_vision_enabled')) {
      return res.status(403).json({ error: 'Document & Vision Intelligence is currently disabled by administrator.' });
    }

    const fileName = String(req.body?.fileName || 'study-notes.txt').trim().slice(0, 140);
    let rawText = typeof req.body?.text === 'string' ? req.body.text : '';

    if (!rawText && typeof req.body?.base64Content === 'string' && req.body.base64Content.trim()) {
      const b64 = req.body.base64Content.trim();
      if (b64.length > 1_800_000) {
        return res.status(400).json({ error: 'Document must be smaller than 1.3 MB.' });
      }
      rawText = Buffer.from(b64, 'base64').toString('utf8');
    }

    if (!rawText.trim()) {
      return res.status(400).json({ error: 'Provide document text or upload a supported file (.txt, .md, .csv, text-based .pdf).' });
    }

    if (rawText.length > 250_000) {
      rawText = rawText.slice(0, 250_000);
    }

    const parsed = parseStudyDocument(rawText, fileName);
    res.json({ document: parsed });
  });

  router.post(
    '/multimodal/vision-analyze',
    requireAuth,
    rateLimit('ai', 10, 60_000),
    async (req: AuthedRequest, res: Response) => {
      if (!isFeatureEnabled('multimodal_vision_enabled')) {
        return res.status(403).json({ error: 'Document & Vision Intelligence is currently disabled by administrator.' });
      }

      const imageBase64 = String(req.body?.imageBase64 || '').trim();
      const mimeType = String(req.body?.mimeType || 'image/png').trim().toLowerCase();
      const topicHint = String(req.body?.topicHint || '').trim().slice(0, 120);
      const focusPrompt = String(req.body?.focusPrompt || '').trim().slice(0, 300);

      if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
        return res.status(400).json({ error: 'Unsupported image MIME type. Use PNG, JPEG, or WebP.' });
      }
      if (!imageBase64 || imageBase64.length > 5_600_000) {
        return res.status(400).json({ error: 'Provide a valid image under 4 MB.' });
      }

      try {
        const analysis = await analyzeEducationalImage({
          imageBase64,
          mimeType,
          topicHint,
          focusPrompt,
          userId: req.user!.id,
        });
        res.json({ analysis });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Vision analysis failed.';
        if (msg === 'GEMINI_API_KEY_NOT_CONFIGURED') {
          return res.status(503).json({
            error: 'Gemini AI key is not configured on the server. Add GEMINI_API_KEY in Settings -> Secrets to analyze images.',
          });
        }
        res.status(502).json({ error: `Vision analysis error: ${msg}` });
      }
    },
  );

  return router;
}
