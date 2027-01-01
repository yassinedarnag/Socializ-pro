import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { isOwnerEmail } from '../config/env.ts';
import { isCustomerApiPath, isHiddenApiPath, isPlatformStaffRole } from '../config/features.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifyLocalSessionToken, type VerifiedLocalUser } from '../lib/localAuth.ts';
import { wasDeletedAfter } from '../services/accountDeletion.ts';
import { isLocalSessionToken } from '../utils/passwordHash.ts';

export type AuthenticatedPrincipal = (Partial<DecodedIdToken> & {
  uid: string;
  email?: string;
  name?: string;
  role?: string;
  username?: string;
  authProvider?: 'local' | 'google';
});

export interface AuthRequest extends Request {
  user?: AuthenticatedPrincipal;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty token' });
    return;
  }

  if (isLocalSessionToken(token)) {
    try {
      const localUser: VerifiedLocalUser | null = await verifyLocalSessionToken(token);
      if (!localUser) {
        res.status(401).json({ error: 'Unauthorized: Invalid or expired session' });
        return;
      }
      req.user = localUser;
      next();
      return;
    } catch (error) {
      console.error('Error verifying local session token:', error);
      res.status(401).json({ error: 'Unauthorized: Invalid session' });
      return;
    }
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (await wasDeletedAfter(decoded.uid, decoded.auth_time * 1000)) {
      res.status(401).json({ error: 'This account was deleted. Sign in again to start a new one.' });
      return;
    }
    // The role is ours to decide: never trust a "role" claim that arrives in the token.
    const role = isOwnerEmail(decoded.email, decoded.email_verified === true) ? 'owner' : 'customer';
    req.user = { ...decoded, role, authProvider: 'google' };
    next();
    return;
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid token' });
    return;
  }
};


/**
 * Runs after requireAuth. Blocks switched-off lab features for everyone, and keeps customer
 * accounts on the customer portal APIs instead of the internal company tools.
 */
export const enforceProductAccess = (req: AuthRequest, res: Response, next: NextFunction): void => {
  const path = `${req.baseUrl}${req.path}`;
  if (isHiddenApiPath(path)) {
    res.status(404).json({ error: 'This feature is not available.' });
    return;
  }
  if (!isPlatformStaffRole(req.user?.role) && !isCustomerApiPath(path)) {
    res.status(403).json({ error: 'Forbidden: platform owner access required.' });
    return;
  }
  next();
};
