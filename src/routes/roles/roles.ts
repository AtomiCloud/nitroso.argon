// Pure helpers for the "Admins & owners" page (!A174).

/** zinc's refusal code when a revoke would leave no owner it can see. */
export const LAST_OWNER = 'role_last_owner';

export function lastOwnerRefused(code: string | undefined): boolean {
  return code === LAST_OWNER;
}

// zinc's role_* refusal codes → i18n keys (so ms / zh never see English
// server text or raw ids for the expected refusals)
const CODE_KEYS: Record<string, string> = {
  role_last_owner: 'roles.errors.lastOwner',
  role_actor_not_owner: 'roles.errors.actorNotOwner',
  role_already_granted: 'roles.errors.alreadyGranted',
  role_not_granted: 'roles.errors.notGranted',
  role_user_not_found: 'roles.errors.userNotFound',
  role_invalid: 'roles.errors.invalidRole',
};

export function roleErrorKey(code: string | undefined): string | undefined {
  return code == null ? undefined : CODE_KEYS[code];
}

/** i18n key for a role name; unknown roles render as-is. */
export function roleNameKey(role: string): string | undefined {
  return role === 'admin' || role === 'owner' ? `roles.role.${role}` : undefined;
}
