import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getOrCreateUser } from '../db/queries.ts';
import { verifyAdminElevationToken } from '../lib/security.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  dbUser?: {
    id: number;
    uid: string;
    email: string;
    fullName: string;
    phone: string;
    role: string;
  };
}

export const attachOptionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next();
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    next();
    return;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = decoded;
    req.dbUser = await getOrCreateUser(
      decoded.uid,
      decoded.email ?? '',
      typeof decoded.name === 'string' ? decoded.name : '',
      Boolean(decoded.email_verified),
    );
  } catch (error) {
    console.warn('Optional auth verification failed:', error);
  }
  next();
};

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token is empty.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = decoded;
    req.dbUser = await getOrCreateUser(
      decoded.uid,
      decoded.email ?? '',
      typeof decoded.name === 'string' ? decoded.name : '',
      Boolean(decoded.email_verified),
    );
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Your session expired. Please sign in again.' });
  }
};

export const requireRole = (allowedRoles: string[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.dbUser || !req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!req.user.email_verified) {
      res.status(403).json({ error: 'Verified email required for staff access.' });
      return;
    }
    if (!allowedRoles.includes(req.dbUser.role)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    next();
  };
};

// Requires BOTH Factor 1 (verified Firebase staff token) AND Factor 2 (short-lived signed Admin Passcode token)
export const requireAdminElevated = (allowedRoles: string[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.dbUser || !req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!req.user.email_verified || !allowedRoles.includes(req.dbUser.role)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const adminTokenHeader = req.headers['x-admin-token'];
    const adminToken = typeof adminTokenHeader === 'string' ? adminTokenHeader.trim() : '';
    if (!adminToken) {
      res.status(403).json({ error: 'Admin passcode verification required.', code: 'ADMIN_STEP_UP_REQUIRED' });
      return;
    }
    const payload = verifyAdminElevationToken(adminToken, req.user.uid);
    if (!payload || !allowedRoles.includes(payload.role)) {
      res.status(403).json({ error: 'Admin session expired. Re-enter your passcode.', code: 'ADMIN_STEP_UP_REQUIRED' });
      return;
    }
    next();
  };
};
