// Pure helpers for the "Admins & owners" page (!A174).

/** zinc's refusal code when a revoke would leave no owner it can see. */
export const LAST_OWNER = 'role_last_owner';

export function lastOwnerRefused(code: string | undefined): boolean {
  return code === LAST_OWNER;
}
