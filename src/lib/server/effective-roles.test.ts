import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NEGATIVE_TTL_MS, TTL_MS, clearRoleCache, sessionRoles, zincRoles } from './effective-roles';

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

  it('never shares an answer between tokens', async () => {
    const fetcher = vi.fn(async (t: string) => ({ roles: t === 'owner-token' ? ['owner'] : [] }));
    expect(await zincRoles('owner-token', fetcher, 0)).toEqual(['owner']);
    expect(await zincRoles('customer-token', fetcher, 0)).toEqual([]);
  });

  it('fails closed to JWT roles and remembers the failure briefly', async () => {
    const down = vi.fn().mockRejectedValue(new Error('503'));
    expect(await sessionRoles(['tin'], 'tok', down, 0)).toEqual(['tin']);
    expect(await sessionRoles(['tin'], 'tok', down, NEGATIVE_TTL_MS - 1)).toEqual(['tin']);
    expect(down).toHaveBeenCalledTimes(1);
    const ok = vi.fn().mockResolvedValue({ roles: ['owner'] });
    expect((await sessionRoles([], 'tok', ok, NEGATIVE_TTL_MS)).sort()).toEqual(['admin', 'owner']);
  });

  it('treats a junk body as a failure', async () => {
    const junk = vi.fn().mockResolvedValue({ roles: 'owner' });
    expect(await sessionRoles([], 'tok', junk)).toEqual([]);
  });

  it('shares one request between concurrent misses', async () => {
    let release: (v: unknown) => void = () => {};
    const fetcher = vi.fn(() => new Promise(r => (release = r)));
    const a = zincRoles('tok', fetcher, 0);
    const b = zincRoles('tok', fetcher, 0);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalled());
    release({ roles: ['admin'] });
    expect(await a).toEqual(['admin']);
    expect(await b).toEqual(['admin']);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('does not call zinc without a live token', async () => {
    const fetcher = vi.fn();
    expect(await sessionRoles(['admin'], null, fetcher)).toEqual(['admin']);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
