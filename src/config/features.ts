/**
 * Product focus switch. The product is the customer marketing portal, so these
 * experiments are hidden in the UI and blocked on the server. Nothing is deleted:
 * set LABS_ENABLED to true to bring them back.
 */
export const LABS_ENABLED: boolean = false;

/** Owner sidebar modules hidden while labs are off. */
export const HIDDEN_MODULES: readonly string[] = LABS_ENABLED ? [] : ['hr'];

const LAB_API_PREFIXES = [
  '/api/media/podcast',
  '/api/media/generate-3d',
  '/api/agents/council-debate',
  '/api/training',
  '/api/training-jobs',
  '/api/resources/human-staff',
];

/** The only authenticated APIs a customer account may call. */
const CUSTOMER_API_PREFIXES = ['/api/auth', '/api/customer', '/api/bootstrap', '/api/events/stream'];

function matchesPrefix(path: string, prefixes: readonly string[]): boolean {
  // Express routes are case-insensitive, so the check has to be as well.
  const p = path.toLowerCase();
  return prefixes.some((prefix) => p === prefix || p.startsWith(`${prefix}/`));
}

export function isHiddenApiPath(path: string, labsEnabled: boolean = LABS_ENABLED): boolean {
  return !labsEnabled && matchesPrefix(path, LAB_API_PREFIXES);
}

export function isCustomerApiPath(path: string): boolean {
  return matchesPrefix(path, CUSTOMER_API_PREFIXES);
}

export function isPlatformStaffRole(role: string | null | undefined): boolean {
  const r = String(role || '').toLowerCase();
  return r === 'owner' || r === 'admin';
}
