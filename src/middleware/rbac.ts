import type { NextFunction, Request, Response } from 'express';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { workspaceMembers, workspaces } from '../db/schema.ts';
import type { WorkspacePermission, WorkspaceRole } from '../types/api.ts';

export const ROLE_HIERARCHY: Record<WorkspaceRole, number> = {
  owner: 100,
  admin: 80,
  cfo: 70,
  manager: 60,
  editor: 40,
  viewer: 10,
};

export const ROLE_PERMISSIONS: Record<WorkspaceRole, ReadonlyArray<WorkspacePermission>> = {
  owner: [
    'workspace:read',
    'workspace:write',
    'workspace:delete',
    'finance:read',
    'finance:write',
    'finance:approve',
    'agents:read',
    'agents:manage',
    'agents:execute',
    'knowledge:read',
    'knowledge:write',
    'members:read',
    'members:manage',
    'guardrails:manage',
    'training:manage',
    'compliance:export',
    'compliance:purge',
    'webhooks:manage',
    'jobs:manage',
    'analytics:read',
  ],
  admin: [
    'workspace:read',
    'workspace:write',
    'finance:read',
    'finance:write',
    'finance:approve',
    'agents:read',
    'agents:manage',
    'agents:execute',
    'knowledge:read',
    'knowledge:write',
    'members:read',
    'members:manage',
    'guardrails:manage',
    'training:manage',
    'compliance:export',
    'compliance:purge',
    'webhooks:manage',
    'jobs:manage',
    'analytics:read',
  ],
  cfo: [
    'workspace:read',
    'finance:read',
    'finance:write',
    'finance:approve',
    'agents:read',
    'agents:execute',
    'knowledge:read',
    'members:read',
    'compliance:export',
    'analytics:read',
  ],
  manager: [
    'workspace:read',
    'workspace:write',
    'finance:read',
    'agents:read',
    'agents:manage',
    'agents:execute',
    'knowledge:read',
    'knowledge:write',
    'members:read',
    'jobs:manage',
    'analytics:read',
  ],
  editor: [
    'workspace:read',
    'agents:read',
    'agents:execute',
    'knowledge:read',
    'knowledge:write',
    'analytics:read',
  ],
  viewer: [
    'workspace:read',
    'agents:read',
    'knowledge:read',
    'analytics:read',
  ],
};

export function normalizeWorkspaceRole(raw: string | null | undefined): WorkspaceRole {
  const lower = String(raw || '').trim().toLowerCase();
  if (lower in ROLE_PERMISSIONS) return lower as WorkspaceRole;
  return 'viewer';
}

export function getPermissionsForRole(role: WorkspaceRole): WorkspacePermission[] {
  return [...ROLE_PERMISSIONS[role]];
}

export function hasPermission(role: WorkspaceRole, permission: WorkspacePermission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function hasAtLeastRole(role: WorkspaceRole, minRole: WorkspaceRole): boolean {
  return ROLE_HIERARCHY[role] >= ROLE_HIERARCHY[minRole];
}

export interface ResolvedWorkspaceAccess {
  workspaceId: string;
  role: WorkspaceRole;
  isOwner: boolean;
  permissions: WorkspacePermission[];
}

/**
 * Resolves the caller's role & permissions inside a workspace.
 * Checks direct workspace ownership first, then active membership in workspace_members.
 */
export async function resolveWorkspaceAccess(
  workspaceId: string,
  user: { uid?: string; email?: string } | undefined,
): Promise<ResolvedWorkspaceAccess | null> {
  if (!workspaceId || !user?.uid) return null;

  const [ws] = await db
    .select({ id: workspaces.id, ownerUid: workspaces.ownerUid })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);

  if (!ws) return null;

  if (ws.ownerUid === user.uid) {
    return {
      workspaceId,
      role: 'owner',
      isOwner: true,
      permissions: getPermissionsForRole('owner'),
    };
  }

  const email = (user.email || '').trim().toLowerCase();
  if (!email) return null;

  const [member] = await db
    .select({ role: workspaceMembers.role, status: workspaceMembers.status })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.email, email)))
    .limit(1);

  if (!member || member.status !== 'active') return null;

  const role = normalizeWorkspaceRole(member.role);
  return {
    workspaceId,
    role,
    isOwner: false,
    permissions: getPermissionsForRole(role),
  };
}

/**
 * Express middleware enforcing a required workspace permission.
 * Extracts workspaceId from body, query, or params.
 */
export function requirePermission(permission: WorkspacePermission) {
  return async (
    req: Request & { user?: { uid?: string; email?: string }; workspaceAccess?: ResolvedWorkspaceAccess },
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const workspaceId = String(
        (req.body as Record<string, unknown> | undefined)?.workspaceId ||
          req.query.workspaceId ||
          req.params.workspaceId ||
          '',
      ).trim();

      if (!workspaceId) {
        res.status(400).json({ error: 'workspaceId is required.', code: 'MISSING_WORKSPACE_ID' });
        return;
      }

      const access = await resolveWorkspaceAccess(workspaceId, req.user);
      if (!access) {
        res.status(403).json({ error: 'Forbidden: workspace access denied.', code: 'FORBIDDEN' });
        return;
      }

      if (!hasPermission(access.role, permission)) {
        res.status(403).json({
          error: `Forbidden: role "${access.role}" lacks permission "${permission}".`,
          code: 'INSUFFICIENT_PERMISSION',
        });
        return;
      }

      req.workspaceAccess = access;
      next();
    } catch (err) {
      next(err);
    }
  };
}
