import type { NextFunction, Request, Response } from 'express';
import { ForbiddenError, UnauthorizedError } from '../lib/errors.js';
import type { SupabaseClientFactory } from '../lib/supabase.js';

export type OrganizationRole = 'owner' | 'admin' | 'member' | 'viewer';
export type InvestigationRole = 'owner' | 'editor' | 'reviewer' | 'viewer';

export interface AuthContext {
  userId: string;
  email?: string;
  accessToken: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export function extractBearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() ?? null;
}

export function createAuthMiddleware(supabaseFactory: SupabaseClientFactory) {
  return async function requireAuth(
    req: Request,
    _res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const token = extractBearerToken(req.headers.authorization);
      if (!token) {
        throw new UnauthorizedError('Missing or malformed Bearer token');
      }

      const verified = await supabaseFactory.verifyAccessToken(token);
      if (!verified) {
        throw new UnauthorizedError('Invalid or expired access token');
      }

      req.auth = {
        userId: verified.userId,
        accessToken: token,
        ...(verified.email !== undefined ? { email: verified.email } : {}),
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function getAuthContext(req: Request): AuthContext {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication context missing');
  }
  return req.auth;
}

export async function assertOrganizationRole(
  getRole: (
    organizationId: string,
    userId: string,
  ) => Promise<OrganizationRole | null>,
  organizationId: string,
  userId: string,
  allowedRoles: readonly OrganizationRole[],
): Promise<OrganizationRole> {
  const role = await getRole(organizationId, userId);
  if (!role || !allowedRoles.includes(role)) {
    throw new ForbiddenError(
      'You do not have the required organization role for this action',
    );
  }
  return role;
}

export async function assertInvestigationRole(
  getRole: (
    investigationId: string,
    userId: string,
  ) => Promise<InvestigationRole | null>,
  investigationId: string,
  userId: string,
  allowedRoles: readonly InvestigationRole[],
): Promise<InvestigationRole> {
  const role = await getRole(investigationId, userId);
  if (!role || !allowedRoles.includes(role)) {
    throw new ForbiddenError(
      'You do not have the required investigation role for this action',
    );
  }
  return role;
}
