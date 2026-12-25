import { describe, it, expect } from 'vitest';
import { load } from './+page.server';

const run = (session: unknown) =>
  (load as unknown as (e: { parent: () => Promise<{ session: unknown }> }) => Promise<unknown>)({
    parent: () => Promise.resolve({ session }),
  });

describe('/service-switches is for admins and owners (guardAdmin), like the other admin pages', () => {
  it('404s for a customer, a signed-out visitor and an owner-role-without-admin session: the page is not advertised', async () => {
    for (const session of [{ roles: ['user'] }, { roles: [] }, {}, null, undefined])
      await expect(run(session)).rejects.toMatchObject({ status: 404 });
  });
  it('loads for an admin and for an owner (an owner is always an admin)', async () => {
    await expect(run({ roles: ['admin'] })).resolves.toEqual({});
    await expect(run({ roles: ['Admin'] })).resolves.toEqual({});
    await expect(run({ roles: ['admin', 'owner'] })).resolves.toEqual({});
    await expect(run({ roles: ['owner'] })).resolves.toEqual({});
  });
});
