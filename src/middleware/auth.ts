import type { NextFunction, Request, Response } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { eq } from 'drizzle-orm';

export type UserRole = 'customer' | 'owner';

export interface AppUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone: string;
  role: UserRole;
}

export interface AuthRequest extends Request {
  user?: AppUser;
}

const DEFAULT_OWNER_EMAIL = 'abdulvaris315@gmail.com';

export function getConfiguredOwnerEmail(): string {
  return (process.env.OWNER_EMAIL || DEFAULT_OWNER_EMAIL).trim().toLowerCase();
}

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName?: string
): Promise<AppUser> {
  const normalizedEmail = email.trim().toLowerCase();
  const isOwnerEmail = normalizedEmail === getConfiguredOwnerEmail();
  const fallbackName = displayName?.trim() || normalizedEmail.split('@')[0] || 'Guest';

  try {
    const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (existing.length > 0) {
      const current = existing[0];
      const nextRole: UserRole = isOwnerEmail ? 'owner' : (current.role as UserRole);
      if (current.email !== normalizedEmail || current.role !== nextRole) {
        const updated = await db
          .update(users)
          .set({
            email: normalizedEmail,
            role: nextRole,
            fullName: current.fullName || fallbackName,
          })
          .where(eq(users.id, current.id))
          .returning();
        const row = updated[0];
        return {
          id: row.id,
          uid: row.uid,
          email: row.email,
          fullName: row.fullName,
          phone: row.phone,
          role: row.role as UserRole,
        };
      }
      return {
        id: current.id,
        uid: current.uid,
        email: current.email,
        fullName: current.fullName,
        phone: current.phone,
        role: current.role as UserRole,
      };
    }

    const inserted = await db
      .insert(users)
      .values({
        uid,
        email: normalizedEmail,
        fullName: fallbackName,
        phone: '',
        role: isOwnerEmail ? 'owner' : 'customer',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: normalizedEmail,
          role: isOwnerEmail ? 'owner' : 'customer',
        },
      })
      .returning();

    const row = inserted[0];
    return {
      id: row.id,
      uid: row.uid,
      email: row.email,
      fullName: row.fullName,
      phone: row.phone,
      role: row.role as UserRole,
    };
  } catch (error) {
    console.error('Database query failed in getOrCreateUser:', error);
    throw new Error('Unable to synchronize user profile.', { cause: error });
  }
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Sign in with Google.' });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token missing.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email || `${decoded.uid}@user.local`;
    req.user = await getOrCreateUser(decoded.uid, email, decoded.name);
    next();
  } catch (error) {
    console.error('Firebase token verification failed:', error);
    res.status(401).json({ error: 'Invalid or expired sign-in session.' });
  }
}

export function requireOwner(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.user.role !== 'owner') {
    res.status(403).json({ error: 'Owner permissions required.' });
    return;
  }
  next();
}
