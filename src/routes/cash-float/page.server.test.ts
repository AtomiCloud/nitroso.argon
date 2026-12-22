import { describe, it, expect } from 'vitest';
import { load } from './+page.server';

const run = (session: unknown) =>
  (load as unknown as (e: { parent: () => Promise<{ session: unknown }> }) => Promise<unknown>)({
    parent: () => Promise.resolve({ session }),
  });

describe('/cash-float is owner-only (guardAdmin + guardOwner)', () => {
  it('404s for a plain admin, a customer, a signed-out visitor — no cash float for anyone but owners', async () => {
    for (const session of [{ roles: ['admin'] }, { roles: ['user'] }, { roles: [] }, {}, null, undefined])
      await expect(run(session)).rejects.toMatchObject({ status: 404 });
  });
  it('loads for an owner, in any role casing (zinc grants arrive as session roles)', async () => {
    await expect(run({ roles: ['admin', 'owner'] })).resolves.toEqual({});
    await expect(run({ roles: ['Owner'] })).resolves.toEqual({});
  });
});
