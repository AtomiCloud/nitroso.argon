import { describe, expect, it } from 'vitest';
import { guardOwner } from './owner-guard';

describe('guardOwner', () => {
  it('allows a session carrying the owner role', () => {
    expect(() => guardOwner({ roles: ['admin', 'owner'] })).not.toThrow();
  });

  it('returns a 404 for an admin without the owner role', () => {
    expectOwnerNotFound(() => guardOwner({ roles: ['admin'] }));
  });

  it('returns a 404 when there is no session', () => {
    expectOwnerNotFound(() => guardOwner(null));
  });

  it('allows an owner with legacy Descope casing or a zinc owner grant (no separate admin role)', () => {
    expect(() => guardOwner({ roles: ['Owner'] })).not.toThrow();
    expect(() => guardOwner({ roles: ['owner', 'admin'] })).not.toThrow();
  });

  it('returns a 404 for a customer and for a non-array roles value', () => {
    expectOwnerNotFound(() => guardOwner({ roles: [] }));
    expectOwnerNotFound(() => guardOwner({ roles: 'owner' }));
  });
});

function expectOwnerNotFound(run: () => void): void {
  try {
    run();
    throw new Error('expected owner guard to reject the session');
  } catch (error) {
    expect(error).toMatchObject({ status: 404, body: { message: 'Not Found' } });
  }
}
