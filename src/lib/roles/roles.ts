// Staff roles (owner decision !A174). zinc decides who is an admin / owner:
// effective roles = Descope JWT roles ∪ zinc grants, with owner ⇒ admin,
// matched case-insensitively (Descope role casing is not guaranteed). Argon
// mirrors that so nav and page guards agree with what the API will serve.
// Hiding UI is presentation only — zinc enforces every rule.

export const ADMIN = 'admin';
export const OWNER = 'owner';
export const STAFF_ROLES = [ADMIN, OWNER] as const;

function canonical(role: unknown): string | null {
  if (typeof role !== 'string') return null;
  const r = role.trim().toLowerCase();
  return (STAFF_ROLES as readonly string[]).includes(r) ? r : null;
}

/**
 * The session's roles: every JWT role kept as-is, plus the canonical
 * lowercase form of each staff role held from either source, plus admin for
 * any owner. `granted` is zinc's answer (null when zinc could not be asked —
 * then only the JWT applies). Never adds a non-staff role from `granted`.
 */
export function effectiveRoles(
  jwt: readonly unknown[] | null | undefined,
  granted: readonly unknown[] | null | undefined,
): string[] {
  const out = (jwt ?? []).filter((r): r is string => typeof r === 'string');
  const staff = new Set([...out, ...(granted ?? [])].map(canonical).filter((r): r is string => r != null));
  if (staff.has(OWNER)) staff.add(ADMIN);
  for (const r of STAFF_ROLES) if (staff.has(r) && !out.includes(r)) out.push(r);
  return out;
}

/** Case-insensitive role check on a session (`session.roles`). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function hasRole(session: any, role: string): boolean {
  const roles: unknown = session?.roles;
  if (!Array.isArray(roles)) return false;
  const want = role.toLowerCase();
  return roles.some(r => typeof r === 'string' && r.toLowerCase() === want);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const isOwner = (session: any): boolean => hasRole(session, OWNER);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const isAdmin = (session: any): boolean => hasRole(session, ADMIN) || hasRole(session, OWNER);

/** zinc's problem code (e.g. `role_last_owner`) from a failed call, if any. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function problemCode(e: any): string | undefined {
  const code = e?.data?.code;
  if (typeof code === 'string' && code !== '') return code;
  const type = e?.type;
  if (typeof type === 'string') {
    const last = type.split('/').pop();
    if (last && /^role_[a-z_]+$/.test(last)) return last;
  }
  return undefined;
}
