import { Router, type Response } from 'express';
import { logAudit, requireRole, type AuthedRequest } from '../auth';
import {
  getFeatureFlags,
  getObservabilitySummary,
  setFeatureFlag,
} from '../observability';

export function createObservabilityRouter(): Router {
  const router = Router();

  router.get('/observability/summary', requireRole('admin'), (_req: AuthedRequest, res: Response) => {
    res.json(getObservabilitySummary());
  });

  router.get('/feature-flags', (_req: AuthedRequest, res: Response) => {
    const flags = getFeatureFlags().reduce<Record<string, boolean>>((acc, item) => {
      acc[item.key] = item.enabled;
      return acc;
    }, {});
    res.json({ flags });
  });

  router.patch('/admin/feature-flags/:key', requireRole('admin'), (req: AuthedRequest, res: Response) => {
    const key = String(req.params.key || '').trim();
    if (!key) return res.status(400).json({ error: 'Feature flag key is required.' });
    if (typeof req.body?.enabled !== 'boolean') {
      return res.status(400).json({ error: 'Provide boolean field "enabled".' });
    }
    const updated = setFeatureFlag(key, req.body.enabled, req.user!.id);
    if (!updated) {
      return res.status(404).json({ error: 'Feature flag not found.' });
    }
    logAudit(req.user!.id, 'feature_flag.update', 'feature_flag', key, { enabled: updated.enabled });
    res.json({ flag: updated });
  });

  return router;
}
