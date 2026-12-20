import type { NextFunction, Request, Response } from 'express';
import { getApps, initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import type { AuthUser } from '../../shared/types.js';
import {
  getAuthMode,
  getGcpProjectId,
  isProductionEnv,
} from '../services/cloudConfig.js';

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

export type TokenVerifier = (idToken: string) => Promise<AuthUser>;

function getFirebaseAdminAuth() {
  if (getApps().length === 0) {
    const projectId =
      process.env.FIREBASE_WEB_PROJECT_ID?.trim() || getGcpProjectId() || undefined;
    initializeApp({
      credential: applicationDefault(),
      projectId,
    });
  }
  return getAuth();
}

export const defaultFirebaseTokenVerifier: TokenVerifier = async (idToken: string) => {
  const decoded = await getFirebaseAdminAuth().verifyIdToken(idToken);
  return {
    uid: decoded.uid,
    email: decoded.email ?? null,
    displayName: typeof decoded.name === 'string' ? decoded.name : null,
    authMode: 'firebase',
  };
};

/**
 * Authenticates incoming API requests:
 * - In `firebase` mode (production default): requires a valid Firebase ID token in
 *   `Authorization: Bearer <token>`, verified via Firebase Admin SDK.
 * - In `dev` mode (strictly local non-production with ALLOW_DEV_AUTH=true): attaches the
 *   configured local developer identity so owner-scoped queries still run cleanly.
 * - Never fabricates multi-user login or bypasses ownership checks.
 */
export function createAuthMiddleware(options?: {
  tokenVerifier?: TokenVerifier;
  forceAuthMode?: 'firebase' | 'dev';
}) {
  const verifyToken = options?.tokenVerifier ?? defaultFirebaseTokenVerifier;

  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const mode = options?.forceAuthMode ?? getAuthMode();

    if (mode === 'dev' && !isProductionEnv()) {
      const devUid = process.env.DEV_USER_ID?.trim() || 'local-dev-user';
      const devEmail = process.env.DEV_USER_EMAIL?.trim() || 'developer@local.prooflayer';
      req.user = {
        uid: devUid,
        email: devEmail,
        displayName: 'Local Developer',
        authMode: 'dev',
      };
      next();
      return;
    }

    if (mode === 'unconfigured') {
      res.status(503).json({
        error:
          'Authentication is not configured. Enable Firebase Authentication (AUTH_MODE=firebase) or set AUTH_MODE=dev and ALLOW_DEV_AUTH=true for local development.',
      });
      return;
    }

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({
        error: 'Authentication required. Please sign in to access your ProofLayer workspace.',
      });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      res.status(401).json({ error: 'Missing bearer authentication token.' });
      return;
    }

    try {
      req.user = await verifyToken(token);
      next();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn('[ProofLayer Auth] Token verification failed:', message);
      res.status(401).json({
        error: 'Your authentication session is invalid or expired. Please sign in again.',
      });
    }
  };
}

export function requireUser(req: AuthenticatedRequest): AuthUser {
  if (!req.user) {
    throw new Error('Authenticated user context is missing.');
  }
  return req.user;
}
