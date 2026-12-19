import { describe, expect, it } from 'vitest';
import { guardAdmin } from './admin-guard';

describe('guardAdmin', () => {
  it('allows admins and owners (an owner is always an admin)', () => {
    expect(() => guardAdmin({ roles: ['admin'] })).not.toThrow();
    expect(() => guardAdmin({ roles: ['owner'] })).not.toThrow();
  });

  it('returns a 404 for a customer, tin and no session', () => {
    for (const s of [{ roles: [] }, { roles: ['tin'] }, null]) {
      try {
        guardAdmin(s);
        throw new Error('expected admin guard to reject the session');
      } catch (error) {
        expect(error).toMatchObject({ status: 404 });
      }
    }
  });
});
