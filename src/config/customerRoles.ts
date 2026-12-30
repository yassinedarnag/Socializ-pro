/** Who may do what in a customer workspace. Shared by the server (which enforces it) and the interface. */
export const CUSTOMER_PERMISSIONS = [
  'view', // see every page, including leads and sales
  'content', // write and edit posts that are not approved, comment
  'approve', // approve, schedule and publish posts, share the approval link
  'leads', // add, change and win leads
  'results', // goals, sales, campaigns, actions, reviews
  'settings', // brand kit, connected accounts
  'team', // invite and remove people
  'billing', // plan and payment
] as const;
export type CustomerPermission = (typeof CUSTOMER_PERMISSIONS)[number];

export type CustomerRole = 'owner' | 'admin' | 'manager' | 'editor' | 'viewer';
export const INVITABLE_ROLES = ['admin', 'manager', 'editor', 'viewer'] as const;

const MANAGER: CustomerPermission[] = ['view', 'content', 'approve', 'leads', 'results', 'settings'];
const ROLE_PERMISSIONS: Record<CustomerRole, readonly CustomerPermission[]> = {
  owner: CUSTOMER_PERMISSIONS,
  admin: [...MANAGER, 'team'],
  manager: MANAGER,
  editor: ['view', 'content'],
  viewer: ['view'],
};

export const ROLE_SUMMARY: Record<CustomerRole, string> = {
  owner: 'Everything, including the plan and payment',
  admin: 'Everything a manager can do, plus the team',
  manager: 'All marketing work: posts, approval, leads, sales and brand',
  editor: 'Write posts and comment. Someone else approves',
  viewer: 'Look, but not change anything',
};

export const roleCan = (role: CustomerRole, permission: CustomerPermission): boolean => ROLE_PERMISSIONS[role].includes(permission);

/** Unknown or outdated role names get the least access. */
export function toCustomerRole(raw: string): CustomerRole {
  return (INVITABLE_ROLES as readonly string[]).includes(raw) ? (raw as CustomerRole) : 'viewer';
}
