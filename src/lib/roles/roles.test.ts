import { describe, expect, it } from 'vitest';
import { effectiveRoles, hasRole, isAdmin, isOwner, problemCode } from './roles';
import { lastOwnerRefused } from '../../routes/roles/roles';

describe('effectiveRoles (mirrors zinc: JWT ∪ grants, owner ⇒ admin)', () => {
  it('keeps JWT roles and adds nothing for a customer', () => {
    expect(effectiveRoles([], [])).toEqual([]);
    expect(effectiveRoles(['tin'], null)).toEqual(['tin']);
  });

  it('adds zinc grants and admin for any owner', () => {
    expect(effectiveRoles([], ['admin'])).toEqual(['admin']);
    expect(effectiveRoles([], ['owner']).sort()).toEqual(['admin', 'owner']);
    expect(effectiveRoles(['admin'], ['owner']).sort()).toEqual(['admin', 'owner']);
  });

  it('adds the canonical lowercase form for legacy Descope casing', () => {
    expect(effectiveRoles(['Owner'], null).sort()).toEqual(['Owner', 'admin', 'owner']);
  });

  it('never adds a non-staff role from zinc, and ignores junk', () => {
    expect(effectiveRoles([], ['superuser', 'tin', 3, null])).toEqual([]);
  });

  it('falls back to JWT roles only when zinc could not answer', () => {
    expect(effectiveRoles(['admin'], null)).toEqual(['admin']);
  });
});

describe('role checks', () => {
  it('match case-insensitively; an owner is always an admin', () => {
    expect(hasRole({ roles: ['OWNER'] }, 'owner')).toBe(true);
    expect(isOwner({ roles: ['admin'] })).toBe(false);
    expect(isAdmin({ roles: ['owner'] })).toBe(true);
    expect(isAdmin(null)).toBe(false);
    expect(isOwner({ roles: 'owner' })).toBe(false);
  });
});

describe('problemCode', () => {
  it('reads zinc problem data or the problem type url', () => {
    expect(problemCode({ data: { code: 'role_last_owner' } })).toBe('role_last_owner');
    expect(problemCode({ type: 'https://errors.test/docs/x/v1/role_last_owner' })).toBe('role_last_owner');
    expect(problemCode({ type: 'none' })).toBeUndefined();
    expect(lastOwnerRefused(problemCode({ data: { code: 'role_last_owner' } }))).toBe(true);
    expect(lastOwnerRefused(problemCode({ data: { code: 'role_not_granted' } }))).toBe(false);
  });
});

describe('roles page helpers', async () => {
  const { roleErrorKey, roleNameKey } = await import('../../routes/roles/roles');
  it('translates every zinc role_* refusal and the role names', () => {
    for (const code of [
      'role_last_owner',
      'role_actor_not_owner',
      'role_already_granted',
      'role_not_granted',
      'role_user_not_found',
      'role_invalid',
    ])
      expect(roleErrorKey(code)).toMatch(/^roles\.errors\./);
    expect(roleErrorKey('something_else')).toBeUndefined();
    expect(roleErrorKey(undefined)).toBeUndefined();
    expect(roleNameKey('owner')).toBe('roles.role.owner');
    expect(roleNameKey('tin')).toBeUndefined();
  });
});
