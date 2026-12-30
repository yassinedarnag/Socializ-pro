import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  getPermissionsForRole,
  hasAtLeastRole,
  hasPermission,
  normalizeWorkspaceRole,
} from './rbac.ts';

describe('middleware/rbac', () => {
  it('normalizes unknown roles to least-privileged viewer', () => {
    assert.equal(normalizeWorkspaceRole('ADMIN'), 'admin');
    assert.equal(normalizeWorkspaceRole('cfo'), 'cfo');
    assert.equal(normalizeWorkspaceRole('super_hacker'), 'viewer');
    assert.equal(normalizeWorkspaceRole(undefined), 'viewer');
  });

  it('enforces role hierarchy accurately', () => {
    assert.equal(hasAtLeastRole('owner', 'admin'), true);
    assert.equal(hasAtLeastRole('admin', 'cfo'), true);
    assert.equal(hasAtLeastRole('cfo', 'manager'), true);
    assert.equal(hasAtLeastRole('editor', 'manager'), false);
    assert.equal(hasAtLeastRole('viewer', 'editor'), false);
  });

  it('grants scoped permissions per role', () => {
    assert.equal(hasPermission('owner', 'workspace:delete'), true);
    assert.equal(hasPermission('admin', 'workspace:delete'), false);
    assert.equal(hasPermission('admin', 'members:manage'), true);
    assert.equal(hasPermission('cfo', 'finance:approve'), true);
    assert.equal(hasPermission('cfo', 'members:manage'), false);
    assert.equal(hasPermission('manager', 'agents:manage'), true);
    assert.equal(hasPermission('editor', 'knowledge:write'), true);
    assert.equal(hasPermission('editor', 'guardrails:manage'), false);
    assert.equal(hasPermission('viewer', 'workspace:read'), true);
    assert.equal(hasPermission('viewer', 'agents:execute'), false);

    // Ensure returned permission arrays are defensive copies
    const perms = getPermissionsForRole('viewer');
    perms.push('workspace:delete');
    assert.equal(hasPermission('viewer', 'workspace:delete'), false);
  });
});
