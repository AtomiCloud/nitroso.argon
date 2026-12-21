import { effectiveRoles } from '$lib/roles/roles';

// Asks zinc for the caller's effective staff roles (GET roles/me), so zinc
// grants made on the "Admins & owners" page show up in Argon's nav and page
// guards without a Descope change.
//  * answers cached per access token for TTL_MS (zinc itself caches grants
//    for 30 s, so a change can take about a minute to show here);
//  * a failure → null, and the session keeps its JWT roles only (fail closed:
//    never invents a role); failures are remembered for NEGATIVE_TTL_MS so a
//    slow / down zinc does not add its timeout to every page load;
//  * concurrent misses for the same token share one request;
//  * keys are a SHA-256 of the token — raw bearer tokens are never kept.

export const TTL_MS = 30_000;
export const NEGATIVE_TTL_MS = 10_000;
const MAX_ENTRIES = 5_000;

type Fetcher = (accessToken: string) => Promise<unknown>;

const cache = new Map<string, { expires: number; roles: string[] | null }>();
const inflight = new Map<string, Promise<string[] | null>>();

export function clearRoleCache(): void {
  cache.clear();
  inflight.clear();
}

async function keyOf(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

function rolesFrom(body: unknown): string[] | null {
  const roles = (body as { roles?: unknown } | null)?.roles;
  return Array.isArray(roles) && roles.every(r => typeof r === 'string') ? (roles as string[]) : null;
}

function remember(key: string, roles: string[] | null, now: number): void {
  if (cache.size >= MAX_ENTRIES) {
    for (const [k, v] of cache) if (v.expires <= now) cache.delete(k);
    if (cache.size >= MAX_ENTRIES) cache.clear();
  }
  cache.set(key, { expires: now + (roles == null ? NEGATIVE_TTL_MS : TTL_MS), roles });
}

export async function zincRoles(accessToken: string, fetcher: Fetcher, now = Date.now()): Promise<string[] | null> {
  const key = await keyOf(accessToken);
  const hit = cache.get(key);
  if (hit && hit.expires > now) return hit.roles;
  const pending = inflight.get(key);
  if (pending) return pending;

  const load = (async () => {
    let roles: string[] | null = null;
    try {
      roles = rolesFrom(await fetcher(accessToken));
    } catch {
      roles = null;
    }
    remember(key, roles, now);
    return roles;
  })();
  inflight.set(key, load);
  try {
    return await load;
  } finally {
    inflight.delete(key);
  }
}

/** The session roles: JWT roles merged with zinc's effective roles (when zinc answers). */
export async function sessionRoles(
  jwtRoles: readonly unknown[] | null | undefined,
  accessToken: string | null | undefined,
  fetcher: Fetcher,
  now = Date.now(),
): Promise<string[]> {
  const granted = accessToken ? await zincRoles(accessToken, fetcher, now) : null;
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
