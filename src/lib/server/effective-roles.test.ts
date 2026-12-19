import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TTL_MS, clearRoleCache, sessionRoles, zincRoles } from './effective-roles';

describe('zinc effective roles for the session', () => {
  beforeEach(() => clearRoleCache());

  it('merges zinc roles into the JWT roles', async () => {
    const fetcher = vi.fn().mockResolvedValue({ userId: 'u', roles: ['admin', 'owner'], admin: true, owner: true });
    expect((await sessionRoles([], 'tok', fetcher)).sort()).toEqual(['admin', 'owner']);
  });

  it('caches per token for the TTL, then asks again', async () => {
    const fetcher = vi.fn().mockResolvedValue({ roles: ['admin'] });
    await zincRoles('tok', fetcher, 0);
    await zincRoles('tok', fetcher, TTL_MS - 1);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await zincRoles('tok', fetcher, TTL_MS);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('fails closed (JWT roles only, nothing cached) when zinc errors or answers junk', async () => {
    const down = vi.fn().mockRejectedValue(new Error('503'));
    expect(await sessionRoles(['tin'], 'tok', down)).toEqual(['tin']);
    const junk = vi.fn().mockResolvedValue({ roles: 'owner' });
    expect(await sessionRoles([], 'tok', junk)).toEqual([]);
    const ok = vi.fn().mockResolvedValue({ roles: ['owner'] });
    expect((await sessionRoles([], 'tok', ok)).sort()).toEqual(['admin', 'owner']);
  });

  it('does not call zinc without a live token', async () => {
    const fetcher = vi.fn();
    expect(await sessionRoles(['admin'], null, fetcher)).toEqual(['admin']);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
