import crypto from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Response } from 'express';
import { ROLE_LABEL, roleCan, type CustomerPermission, type CustomerRole } from '../config/customerRoles.ts';
import { isPlatformStaffRole } from '../config/features.ts';
import { db } from '../db/index.ts';
import { auditLogs, workspaces } from '../db/schema.ts';
import type { AuthRequest } from '../middleware/auth.ts';
import { ensureWorkspaceSubscription } from '../services/saasPlatformService.ts';
import { getWorkspaceRole } from '../services/teamService.ts';
import { evaluateEntitlement } from '../utils/saasGrowthEngine.ts';

export interface RouteHelpers {
  writeAudit: (workspaceId: string, req: AuthRequest, action: string, entityType: string, entityId: string, details: string) => Promise<void>;
}

/** With several permissions, one of them is enough. */
type Needed = CustomerPermission | readonly CustomerPermission[];

const lastNoted = new Map<string, number>();

/**
 * The owner of the platform may look into a customer's business to help, but not change anything there.
 * The visit is written into the history of that business, at most once an hour.
 */
async function supportRole(req: AuthRequest, workspaceId: string): Promise<CustomerRole | null> {
  if (req.method !== 'GET' || !isPlatformStaffRole(req.user?.role)) return null;
  const [ws] = await db.select({ id: workspaces.id }).from(workspaces).where(and(eq(workspaces.id, workspaceId), eq(workspaces.type, 'customer_workspace'))).limit(1);
  if (!ws) return null;
  const key = `${req.user!.uid}:${workspaceId}`;
  if (Date.now() - (lastNoted.get(key) ?? 0) > 3_600_000) {
    lastNoted.set(key, Date.now()); // before the write: one page sends many requests at once
    try {
      // Another server may have written it already.
      const [noted] = await db.select({ id: auditLogs.id }).from(auditLogs).where(and(eq(auditLogs.workspaceId, workspaceId), eq(auditLogs.action, 'customer.support_viewed'), eq(auditLogs.actorUid, req.user!.uid), sql`${auditLogs.createdAt} > now()::timestamp - interval '1 hour'`)).limit(1);
      if (!noted) await db.insert(auditLogs).values({ id: `aud-${crypto.randomUUID().slice(0, 18)}`, workspaceId, actorUid: req.user!.uid, actorName: 'Platform support', action: 'customer.support_viewed', entityType: 'workspace', entityId: workspaceId, details: 'Looked at this business to help. Nothing can be changed this way.' });
    } catch (err) {
      lastNoted.delete(key);
      throw err;
    }
  }
  return 'viewer';
}

/** Checks that the caller belongs to the workspace and that their role allows this. Sends the error itself. */
export async function requireWs(req: AuthRequest, res: Response, workspaceId: string, permission: Needed): Promise<CustomerRole | null> {
  if (!workspaceId) {
    res.status(400).json({ error: 'workspaceId is required.' });
    return null;
  }
  const role = req.user?.uid ? ((await getWorkspaceRole(workspaceId, req.user.uid)) ?? (await supportRole(req, workspaceId))) : null;
  if (!role) {
    res.status(403).json({ error: 'You do not have access to this workspace.', code: 'NO_WORKSPACE_ACCESS' });
    return null;
  }
  if (!roleCan(role, permission)) {
    res.status(403).json({ error: `Your role (${ROLE_LABEL[role]}) does not allow this. Ask the workspace owner.`, code: 'ROLE_NOT_ALLOWED' });
    return null;
  }
  return role;
}

/** As requireWs, plus a live trial or paid plan. Used by everything that costs money to run. */
export async function requirePaidWs(req: AuthRequest, res: Response, workspaceId: string, permission: Needed): Promise<CustomerRole | null> {
  const role = await requireWs(req, res, workspaceId, permission);
  if (!role) return null;
  const entitlement = evaluateEntitlement(await ensureWorkspaceSubscription(workspaceId));
  if (!entitlement.ok) {
    res.status(402).json({ error: entitlement.reason, code: 'PLAN_REQUIRED' });
    return null;
  }
  return role;
}

export function sendError(res: Response, err: unknown, fallback: string) {
  const status = (err as { statusCode?: number }).statusCode;
  if (!status) console.error(fallback, err);
  return res.status(status ?? 500).json({ error: status && err instanceof Error ? err.message : fallback });
}

/** Wraps a route: finds the workspace, checks access, and turns errors into clean responses. */
export function workspaceRoute(
  permission: Needed,
  fn: (req: AuthRequest, res: Response, workspaceId: string, role: CustomerRole) => Promise<unknown>,
  opts: { paid?: boolean } = {},
) {
  return async (req: AuthRequest, res: Response) => {
    const workspaceId = String(req.body?.workspaceId || req.query.workspaceId || '').trim();
    try {
      const role = await (opts.paid ? requirePaidWs : requireWs)(req, res, workspaceId, permission);
      if (role) await fn(req, res, workspaceId, role);
    } catch (err) {
      sendError(res, err, 'Something went wrong. Please try again.');
    }
  };
}
