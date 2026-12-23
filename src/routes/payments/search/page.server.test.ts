import { describe, it, expect } from 'vitest';
import { load } from './+page.server';

const run = (session: unknown) =>
  (load as unknown as (e: { parent: () => Promise<{ session: unknown }> }) => Promise<unknown>)({
    parent: () => Promise.resolve({ session }),
  });

describe('/payments/search is admin-only (guardAdmin)', () => {
  it('404s for a customer, an owner-less session and a signed-out visitor', async () => {
    for (const session of [{ roles: ['user'] }, { roles: [] }, {}, null, undefined])
      await expect(run(session)).rejects.toMatchObject({ status: 404 });
  });
  it('loads for an admin', async () => {
    await expect(run({ roles: ['admin'] })).resolves.toEqual({});
  });
});
