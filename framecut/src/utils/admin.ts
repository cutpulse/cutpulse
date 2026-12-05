import type { User } from 'firebase/auth';
import type { UserAccountProfile } from '../firebase';

// Default owner developer email (can be extended or overridden via VITE_ADMIN_EMAILS / ADMIN_EMAILS)
const DEFAULT_DEVELOPER_EMAILS = ['sainathbhange5@gmail.com'];

function parseCsvEnv(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function getConfiguredClientAdminEmails(): Set<string> {
  const envEmails = parseCsvEnv(import.meta.env.VITE_ADMIN_EMAILS).map((e) => e.toLowerCase());
  const list = envEmails.length > 0 ? envEmails : DEFAULT_DEVELOPER_EMAILS;
  return new Set(list.map((e) => e.toLowerCase()));
}

export function getConfiguredClientAdminUids(): Set<string> {
  return new Set(parseCsvEnv(import.meta.env.VITE_ADMIN_UIDS));
}

export interface DeveloperAccessInfo {
  isDeveloper: boolean;
  isAdmin: boolean;
  source: 'email' | 'uid' | 'claim' | 'profile' | 'server' | 'none';
}

export function evaluateClientDeveloperAccess(
  user: User | null,
  profile: UserAccountProfile | null,
  claims?: Record<string, unknown> | null
): DeveloperAccessInfo {
  if (!user) {
    return { isDeveloper: false, isAdmin: false, source: 'none' };
  }

  // 1. Firebase custom claims (role === 'admin', admin === true, isDeveloper === true)
  if (
    claims &&
    (claims.role === 'admin' || claims.admin === true || claims.isDeveloper === true)
  ) {
    return { isDeveloper: true, isAdmin: true, source: 'claim' };
  }

  // 2. Configured developer/admin Firebase UIDs
  const adminUids = getConfiguredClientAdminUids();
  if (adminUids.has(user.uid)) {
    return { isDeveloper: true, isAdmin: true, source: 'uid' };
  }

  // 3. Verified email against VITE_ADMIN_EMAILS (or default owner email)
  const email = (user.email || '').trim().toLowerCase();
  if (email && user.emailVerified) {
    const adminEmails = getConfiguredClientAdminEmails();
    if (adminEmails.has(email)) {
      return { isDeveloper: true, isAdmin: true, source: 'email' };
    }
  }

  // 4. Read-only Firestore profile flags (set only via Firebase Console/Admin)
  if (profile && (profile.role === 'admin' || profile.isDeveloper === true)) {
    return { isDeveloper: true, isAdmin: true, source: 'profile' };
  }

  return { isDeveloper: false, isAdmin: false, source: 'none' };
}

/**
 * Authoritatively verifies Developer/Admin status against server.ts using the user's
 * Firebase ID token (supports server-only ADMIN_EMAILS / ADMIN_UIDS without exposing them).
 */
export async function verifyDeveloperStatusOnServer(
  user: User | null
): Promise<DeveloperAccessInfo | null> {
  if (!user) return null;
  try {
    const idToken = await user.getIdToken();
    const res = await fetch('/api/auth/admin-status', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      isDeveloper?: boolean;
      isAdmin?: boolean;
      source?: DeveloperAccessInfo['source'];
    };
    const active = Boolean(data.isDeveloper || data.isAdmin);
    return {
      isDeveloper: active,
      isAdmin: active,
      source: active ? data.source || 'server' : 'none',
    };
  } catch {
    return null;
  }
}

export async function getAuthBearerHeaders(user: User | null): Promise<Record<string, string>> {
  if (!user) return {};
  try {
    const idToken = await user.getIdToken();
    return idToken ? { Authorization: `Bearer ${idToken}` } : {};
  } catch {
    return {};
  }
}
