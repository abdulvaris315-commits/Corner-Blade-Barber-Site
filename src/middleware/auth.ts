import type { NextFunction, Request, Response } from 'express';
import { count, eq, sql } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { auditLogs, users } from '../db/schema.ts';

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

/**
 * Reads allowed owner email(s) exclusively from server environment configuration.
 * Never embeds a hardcoded fallback owner email in source code.
 */
export function getConfiguredOwnerEmails(): string[] {
  const raw = process.env.OWNER_EMAIL || '';
  return raw
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 3 && entry.includes('@'));
}

export function isOwnerEnvConfigured(): boolean {
  return getConfiguredOwnerEmails().length > 0;
}

export async function getOwnerSetupStatus(): Promise<{
  ownerConfiguredViaEnv: boolean;
  hasActiveOwner: boolean;
  canClaimInitialOwner: boolean;
}> {
  const envConfigured = isOwnerEnvConfigured();
  const [ownerCountRow] = await db
    .select({ value: count() })
    .from(users)
    .where(eq(users.role, 'owner'));
  const dbOwnerCount = Number(ownerCountRow?.value ?? 0);
  const hasActiveOwner = envConfigured || dbOwnerCount > 0;
  return {
    ownerConfiguredViaEnv: envConfigured,
    hasActiveOwner,
    canClaimInitialOwner: !envConfigured && dbOwnerCount === 0,
  };
}

/**
 * One-time atomic initial owner claim when OWNER_EMAIL is not configured in env
 * and zero owner accounts exist yet. Immediately locks once any owner exists.
 */
export async function claimInitialOwner(
  userId: number,
  email: string
): Promise<{ claimed: true; user: AppUser } | { claimed: false; error: string }> {
  if (isOwnerEnvConfigured()) {
    return {
      claimed: false,
      error: 'Owner access is controlled by deployment configuration (OWNER_EMAIL).',
    };
  }

  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(982451653)`);

    const [ownerCountRow] = await tx
      .select({ value: count() })
      .from(users)
      .where(eq(users.role, 'owner'));

    if (Number(ownerCountRow?.value ?? 0) > 0) {
      return {
        claimed: false as const,
        error: 'An owner account is already configured. Self-promotion is disabled.',
      };
    }

    const [updated] = await tx
      .update(users)
      .set({ role: 'owner' })
      .where(eq(users.id, userId))
      .returning();

    if (!updated) {
      return { claimed: false as const, error: 'User account not found.' };
    }

    await tx.insert(auditLogs).values({
      actorUserId: updated.id,
      actorEmail: email,
      action: 'owner.initial_claim',
      entityType: 'user',
      entityId: String(updated.id),
      details: { mode: 'first_run_bootstrap' },
    });

    return {
      claimed: true as const,
      user: {
        id: updated.id,
        uid: updated.uid,
        email: updated.email,
        fullName: updated.fullName,
        phone: updated.phone,
        role: 'owner',
      },
    };
  });
}

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName?: string
): Promise<AppUser> {
  const normalizedEmail = email.trim().toLowerCase();
  const configuredOwners = getConfiguredOwnerEmails();
  const matchesEnvOwner = configuredOwners.includes(normalizedEmail);
  const fallbackName = displayName?.trim() || normalizedEmail.split('@')[0] || 'Guest';

  try {
    const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (existing.length > 0) {
      const current = existing[0];
      // When OWNER_EMAIL is configured in env, it is strictly authoritative.
      // When unset, preserve an existing DB-claimed owner or default safely to customer.
      const nextRole: UserRole =
        configuredOwners.length > 0
          ? matchesEnvOwner
            ? 'owner'
            : 'customer'
          : current.role === 'owner'
            ? 'owner'
            : 'customer';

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

    const initialRole: UserRole = matchesEnvOwner ? 'owner' : 'customer';
    const inserted = await db
      .insert(users)
      .values({
        uid,
        email: normalizedEmail,
        fullName: fallbackName,
        phone: '',
        role: initialRole,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: normalizedEmail,
          role: initialRole,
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
