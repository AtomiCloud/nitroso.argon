import { describe, it, expect, vi } from 'vitest';
import { load } from './+page';
import { setTypedFilters } from '$lib/typed-filters';

// fake ids and people only. The load must stay READ ONLY: every request is a GET, never the DELETE-by-reference route.
const REF = 'int_fakefakefake0001';
const UID = 'user-fake-1';
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function run(session: unknown, fetchImpl: (url: string, init?: RequestInit) => Response, ref = REF) {
  const calls: { method: string; path: string }[] = [];
  const fetch = vi.fn(async (input: unknown, init?: RequestInit) => {
    const req = input instanceof Request ? input : null;
    const url = new URL(req ? req.url : String(input));
    calls.push({ method: (req?.method ?? init?.method ?? 'GET').toUpperCase(), path: url.pathname + url.search });
    return fetchImpl(url.pathname + url.search, init);
  });
  setTypedFilters({ payment: ref });
  const event = {
    parent: () => Promise.resolve({ session, locale: 'en' }),
    fetch,
    depends: vi.fn(),
  };
  return { calls, result: (load as unknown as (e: typeof event) => Promise<any>)(event) };
}

const NOT_FOUND = { type: 'not_found', title: 'Not Found', detail: 'no', status: 404, traceId: 'x', data: {} };
const payment = {
  principal: {
    id: 'p1',
    externalReference: REF,
    createdAt: '2026-01-02T03:04:05Z',
    amount: 25,
    capturedAmount: 25,
    lastUpdated: '2026-01-02T03:06:00Z',
    status: 'SUCCEEDED',
  },
  wallet: { id: 'w1', userId: UID, usable: 0, withdrawReserve: 0, bookingReserve: 0 },
  transaction: { id: 't1', createdAt: '2026-01-02T03:06:00Z', amount: 25 },
};

describe('/payments/search load is read only', () => {
  it('found: only GETs, on the exact reference and exact user routes', async () => {
    const { calls, result } = run({ roles: ['admin'] }, p =>
      p.includes('/Payment/reference/')
        ? json(200, payment)
        : json(200, {
            principal: { id: UID, username: 'fake.user', email: 'fake@example.test' },
            wallet: payment.wallet,
          }),
    );
    const r = await result;
    expect(r.result).toMatchObject({ kind: 'found', customer: { id: UID } });
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) expect(c.method).toBe('GET');
    expect(calls.map(c => c.path)).toEqual([`/api/v1/Payment/reference/${REF}`, `/api/v1/User/${UID}`]);
  });
  it('not found: reference 404 then the contains-search, GET only', async () => {
    const { calls, result } = run({ roles: ['admin'] }, p =>
      p.includes('/Payment/reference/') ? json(404, NOT_FOUND) : json(200, []),
    );
    expect((await result).result).toMatchObject({ kind: 'notFound' });
    for (const c of calls) expect(c.method).toBe('GET');
    expect(calls[1].path).toContain(`/api/v1/Payment?Reference=${REF}`);
  });
  it('passes isOwner from the session: owner yes, plain admin no', async () => {
    const f = () => json(404, NOT_FOUND);
    expect((await run({ roles: ['owner'] }, f).result).isOwner).toBe(true);
    expect((await run({ roles: ['admin'] }, f).result).isOwner).toBe(false);
  });
  it('a bad id makes no request at all', async () => {
    const { calls, result } = run({ roles: ['admin'] }, () => json(200, {}), 'bad id!');
    expect((await result).result).toMatchObject({ kind: 'bad' });
    expect(calls).toEqual([]);
  });
});
