import type { Response } from 'express';
import type { AuthRequest } from '../middleware/auth.ts';
import { ensureWorkspaceSubscription } from '../services/saasPlatformService.ts';
import { evaluateEntitlement } from '../utils/saasGrowthEngine.ts';

export interface RouteHelpers {
  verifyWorkspaceAccess: (req: AuthRequest, workspaceId: string) => Promise<boolean>;
  writeAudit: (workspaceId: string, req: AuthRequest, action: string, entityType: string, entityId: string, details: string) => Promise<void>;
}

/** Access checks shared by all customer modules. */
export function createWorkspaceGuards(helpers: RouteHelpers) {
  const requireWs = async (req: AuthRequest, res: Response, workspaceId: string): Promise<boolean> => {
    if (!workspaceId) {
      res.status(400).json({ error: 'workspaceId is required.' });
      return false;
    }
    if (!(await helpers.verifyWorkspaceAccess(req, workspaceId))) {
      res.status(403).json({ error: 'Forbidden: workspace access denied.' });
      return false;
    }
    return true;
  };

  /** Workspace access plus a live trial or paid plan. Used by everything that costs money to run. */
  const requirePaidWs = async (req: AuthRequest, res: Response, workspaceId: string): Promise<boolean> => {
    if (!(await requireWs(req, res, workspaceId))) return false;
    const entitlement = evaluateEntitlement(await ensureWorkspaceSubscription(workspaceId));
    if (!entitlement.ok) {
      res.status(402).json({ error: entitlement.reason, code: 'PLAN_REQUIRED' });
      return false;
    }
    return true;
  };

  return { requireWs, requirePaidWs };
}

export function sendError(res: Response, err: unknown, fallback: string) {
  const status = (err as { statusCode?: number }).statusCode;
  if (!status) console.error(fallback, err);
  return res.status(status ?? 500).json({ error: status && err instanceof Error ? err.message : fallback });
}
