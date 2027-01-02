/** Who may do what in a customer workspace. Shared by the server (which enforces it) and the interface. */
export const CUSTOMER_PERMISSIONS = [
  'view', // the calendar, the library and the pages of the business
  'business', // see leads, customers, sales and results
  'content', // write and edit posts that are not approved, comment
  'design', // make, upload, change and delete pictures and videos, put them on posts
  'approve', // approve, schedule and publish posts, share the approval link
  'leads', // add, change and win leads
  'results', // goals, sales, campaigns, actions, reviews
  'settings', // brand kit, connected accounts
  'team', // invite and remove people
  'clients', // add and remove the clients of an agency, its brand, posts for several clients
  'billing', // plan and payment
  'review', // only the page for clients: posts that wait for their answer
] as const;
export type CustomerPermission = (typeof CUSTOMER_PERMISSIONS)[number];

export const INVITABLE_ROLES = ['admin', 'manager', 'account_manager', 'editor', 'copywriter', 'designer', 'viewer', 'client'] as const;
export type CustomerRole = 'owner' | (typeof INVITABLE_ROLES)[number];

const ACCOUNT_MANAGER: CustomerPermission[] = ['view', 'business', 'content', 'design', 'approve', 'leads', 'results', 'review'];
const MANAGER: CustomerPermission[] = [...ACCOUNT_MANAGER, 'settings'];
const ROLE_PERMISSIONS: Record<CustomerRole, readonly CustomerPermission[]> = {
  owner: CUSTOMER_PERMISSIONS,
  admin: [...MANAGER, 'team', 'clients'],
  manager: MANAGER,
  account_manager: ACCOUNT_MANAGER,
  editor: ['view', 'business', 'content', 'design'],
  copywriter: ['view', 'content'],
  designer: ['view', 'design'],
  viewer: ['view', 'business'],
  client: ['review'],
};

export const ROLE_LABEL: Record<CustomerRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  manager: 'Manager',
  account_manager: 'Account manager',
  editor: 'Editor',
  copywriter: 'Copywriter',
  designer: 'Designer',
  viewer: 'Viewer',
  client: 'Client approver',
};

export const ROLE_SUMMARY: Record<CustomerRole, string> = {
  owner: 'Everything, including the plan and payment',
  admin: 'Everything a manager can do, plus the team',
  manager: 'All marketing work: posts, approval, leads, sales and brand',
  account_manager: 'Looks after the client: posts, approval, leads and sales. Cannot change the brand, the accounts or the team',
  editor: 'Write posts, make pictures and comment. Someone else approves',
  copywriter: 'Writes and edits the texts. Does not see leads or sales, and cannot approve',
  designer: 'Makes pictures and videos and puts them on posts. Cannot change texts, and does not see leads or sales',
  viewer: 'Look, but not change anything',
  client: 'For your client: sees only the posts you send, and approves them or asks for changes. Needs no seat',
};

/** With several permissions, one of them is enough. */
export const roleCan = (role: CustomerRole, permission: CustomerPermission | readonly CustomerPermission[]): boolean =>
  (typeof permission === 'string' ? [permission] : permission).some((p) => ROLE_PERMISSIONS[role].includes(p));

/** Unknown or outdated role names get no more than a look. */
export function toCustomerRole(raw: string): CustomerRole {
  return (INVITABLE_ROLES as readonly string[]).includes(raw) ? (raw as CustomerRole) : 'viewer';
}
