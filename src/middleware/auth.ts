import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifyLocalSessionToken, type VerifiedLocalUser } from '../lib/localAuth.ts';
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
    req.user = { ...decoded, authProvider: 'google' };
    next();
    return;
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid token' });
    return;
  }
};

