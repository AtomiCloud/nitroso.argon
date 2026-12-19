import { effectiveRoles } from '$lib/roles/roles';

// Asks zinc for the caller's effective staff roles (GET roles/me), so zinc
// grants made on the "Admins & owners" page show up in Argon's nav and page
// guards without a Descope change. Cached per access token for TTL_MS (zinc
// itself caches grants for 30 s); any failure → null, and the session keeps
// its JWT roles only (fail closed: never invents a role).

export const TTL_MS = 30_000;
const MAX_ENTRIES = 5_000;

type Fetcher = (accessToken: string) => Promise<unknown>;

const cache = new Map<string, { expires: number; roles: string[] }>();

export function clearRoleCache(): void {
  cache.clear();
}

function rolesFrom(body: unknown): string[] | null {
  const roles = (body as { roles?: unknown } | null)?.roles;
  return Array.isArray(roles) && roles.every(r => typeof r === 'string') ? (roles as string[]) : null;
}

export async function zincRoles(accessToken: string, fetcher: Fetcher, now = Date.now()): Promise<string[] | null> {
  const hit = cache.get(accessToken);
  if (hit && hit.expires > now) return hit.roles;
  try {
    const roles = rolesFrom(await fetcher(accessToken));
    if (roles == null) return null;
    if (cache.size >= MAX_ENTRIES) {
      for (const [k, v] of cache) if (v.expires <= now) cache.delete(k);
      if (cache.size >= MAX_ENTRIES) cache.clear();
    }
    cache.set(accessToken, { expires: now + TTL_MS, roles });
    return roles;
  } catch {
    return null;
  }
}

/** The session roles: JWT roles merged with zinc's effective roles (when zinc answers). */
export async function sessionRoles(
  jwtRoles: readonly unknown[] | null | undefined,
  accessToken: string | null | undefined,
  fetcher: Fetcher,
): Promise<string[]> {
  const granted = accessToken ? await zincRoles(accessToken, fetcher) : null;
  return effectiveRoles(jwtRoles, granted);
}

/** Fetches GET /api/v1/roles/me from zinc with the caller's token (3 s timeout). */
export function zincRolesFetcher(baseUrl: string): Fetcher {
  return async (accessToken: string) => {
    const res = await fetch(`${baseUrl}/api/v1/roles/me`, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(3_000),
    });
    if (!res.ok) throw new Error(`roles/me ${res.status}`);
    return res.json();
  };
}
