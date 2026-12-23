import { describe, it, expect, vi } from 'vitest';
import type { PaymentPrincipalRes, PaymentRes, UserPrincipalRes } from '$lib/api/core/data-contracts';
import {
  LIST_LIMIT,
  capturedOf,
  methodLabel,
  paidAt,
  parseRef,
  reachedWallet,
  runIntentSearch,
  searchHref,
  statusKind,
  type IntentSearchDeps,
  type Settled,
} from './intent-search';

// fake ids and people only
const REF = 'int_fakefakefake0001';
const problem = (status: number) => ({ type: 't', title: 't', detail: 'd', status, traceId: 'x', data: {} }) as never;
const principal = (o: Partial<PaymentPrincipalRes> = {}): PaymentPrincipalRes => ({
  id: '11111111-1111-1111-1111-111111111111',
  externalReference: REF,
  gateway: 'Airwallex',
  createdAt: '2026-01-02T03:04:05Z',
  statuses: { REQUIRES_PAYMENT_METHOD: '2026-01-02T03:04:05Z', SUCCEEDED: '2026-01-02T03:06:00Z' },
  amount: 25,
  capturedAmount: 25,
  currency: 'SGD',
  status: 'SUCCEEDED',
  lastUpdated: '2026-01-02T03:06:00Z',
  ...o,
});
const payment = (o: Partial<PaymentRes> = {}): PaymentRes => ({
  principal: principal(),
  wallet: {
    id: '22222222-2222-2222-2222-222222222222',
    userId: 'user-fake-1',
    usable: 0,
    withdrawReserve: 0,
    bookingReserve: 0,
  },
  transaction: { id: '33333333-3333-3333-3333-333333333333', createdAt: '2026-01-02T03:06:00Z', amount: 25 },
  ...o,
});
const user: UserPrincipalRes = { id: 'user-fake-1', username: 'fake.user', email: 'fake@example.test' };

function deps(o: Partial<IntentSearchDeps> = {}): IntentSearchDeps {
  return {
    byReference: vi.fn(async (): Promise<Settled<PaymentRes>> => ['ok', payment()]),
    search: vi.fn(async (): Promise<Settled<PaymentPrincipalRes[]>> => ['ok', []]),
    user: vi.fn(async (): Promise<Settled<UserPrincipalRes | null>> => ['ok', user]),
    ...o,
  };
}

describe('parseRef', () => {
  it('trims spaces and accepts an id', () => expect(parseRef(`  ${REF}\n`)).toEqual({ kind: 'ok', ref: REF }));
  it('says empty for nothing / spaces / null', () => {
    for (const v of ['', '   ', null, undefined]) expect(parseRef(v)).toEqual({ kind: 'empty' });
  });
  it('refuses characters an id never has', () => {
    for (const v of ['int_a b', 'int_a/b', 'int_a?b', 'int_%2e', 'int_é', '../x', 'int_a;b'])
      expect(parseRef(v)).toEqual({ kind: 'bad', why: 'chars' });
  });
  it('refuses a too-long id', () => {
    expect(parseRef('a'.repeat(100)).kind).toBe('ok');
    expect(parseRef('a'.repeat(101))).toEqual({ kind: 'bad', why: 'long' });
  });
});

describe('searchHref', () => {
  it('puts a clean id in ?ref= and falls back to the bare page', () => {
    expect(searchHref(` ${REF} `)).toBe(`/payments/search?ref=${REF}`);
    expect(searchHref('bad id')).toBe('/payments/search');
    expect(searchHref('')).toBe('/payments/search');
  });
});

describe('runIntentSearch', () => {
  it('idle for no id and bad for a bad id, without any call', async () => {
    const d = deps();
    expect(await runIntentSearch('', d)).toEqual({ kind: 'idle' });
    expect(await runIntentSearch('no spaces!', d)).toEqual({ kind: 'bad', why: 'chars' });
    expect(d.byReference).not.toHaveBeenCalled();
    expect(d.search).not.toHaveBeenCalled();
  });
  it('found: exact id, then the customer by wallet.userId', async () => {
    const d = deps();
    const r = await runIntentSearch(` ${REF} `, d);
    expect(r).toMatchObject({ kind: 'found', ref: REF, customer: user, customerFailed: false });
    expect(d.byReference).toHaveBeenCalledWith(REF);
    expect(d.user).toHaveBeenCalledWith('user-fake-1');
    expect(d.search).not.toHaveBeenCalled();
  });
  it('found but the customer read failed: still shows the payment', async () => {
    const r = await runIntentSearch(REF, deps({ user: async () => ['err', problem(500)] }));
    expect(r).toMatchObject({ kind: 'found', customer: null, customerFailed: true });
  });
  it('a user answer for a DIFFERENT id is never shown as the customer', async () => {
    const other: UserPrincipalRes = { id: 'user-fake-10', username: 'other.person', email: 'other@example.test' };
    const r = await runIntentSearch(REF, deps({ user: async () => ['ok', other] }));
    expect(r).toMatchObject({ kind: 'found', customer: null, customerFailed: true });
  });
  it('an empty user answer says the customer could not be loaded', async () => {
    const r = await runIntentSearch(REF, deps({ user: async () => ['ok', null] }));
    expect(r).toMatchObject({ kind: 'found', customer: null, customerFailed: true });
  });
  it('found with no userId on the wallet: customer unknown, no user call', async () => {
    const p = payment();
    p.wallet = { ...p.wallet, userId: null };
    const d = deps({ byReference: async () => ['ok', p] });
    expect(await runIntentSearch(REF, d)).toMatchObject({ kind: 'found', customer: null, customerFailed: true });
    expect(d.user).not.toHaveBeenCalled();
  });
  it('404 on the exact id falls back to a partial search; matches become a list', async () => {
    const d = deps({
      byReference: async () => ['err', problem(404)],
      search: vi.fn(
        async (): Promise<Settled<PaymentPrincipalRes[]>> => ['ok', [principal(), principal({ id: 'x2' })]],
      ),
    });
    const r = await runIntentSearch('int_fakefake', d);
    expect(r).toMatchObject({ kind: 'list', ref: 'int_fakefake', more: false });
    expect((r as { matches: unknown[] }).matches).toHaveLength(2);
    expect(d.search).toHaveBeenCalledWith('int_fakefake', LIST_LIMIT);
  });
  it('a full page says there may be more', async () => {
    const page = Array.from({ length: LIST_LIMIT }, (_, i) => principal({ id: `id-${i}` }));
    const r = await runIntentSearch(
      'int_f',
      deps({ byReference: async () => ['err', problem(404)], search: async () => ['ok', page] }),
    );
    expect(r).toMatchObject({ kind: 'list', more: true });
  });
  it('not found: 404 and no partial match', async () => {
    const r = await runIntentSearch(REF, deps({ byReference: async () => ['err', problem(404)] }));
    expect(r).toEqual({ kind: 'notFound', ref: REF });
  });
  it('server error on the exact read is an error, not "not found", and does not search', async () => {
    const d = deps({ byReference: async () => ['err', problem(500)] });
    expect(await runIntentSearch(REF, d)).toMatchObject({ kind: 'error', ref: REF });
    expect(d.search).not.toHaveBeenCalled();
  });
  it('server error on the partial search is an error', async () => {
    const r = await runIntentSearch(
      REF,
      deps({ byReference: async () => ['err', problem(404)], search: async () => ['err', problem(503)] }),
    );
    expect(r).toMatchObject({ kind: 'error' });
  });
});

describe('display helpers', () => {
  it('statusKind', () => {
    expect(statusKind('SUCCEEDED')).toBe('paid');
    expect(statusKind('succeeded')).toBe('paid');
    for (const s of ['CANCELLED', 'EXPIRED', 'FAILED']) expect(statusKind(s)).toBe('dead');
    expect(statusKind('REQUIRES_PAYMENT_METHOD')).toBe('pending');
    expect(statusKind(null)).toBe('unknown');
  });
  it('reachedWallet only with a transaction id', () => {
    expect(reachedWallet(payment())).toBe(true);
    expect(reachedWallet({ transaction: undefined as never })).toBe(false);
    expect(reachedWallet({ transaction: {} as never })).toBe(false);
  });
  it('paidAt reads the SUCCEEDED history entry only', () => {
    expect(paidAt(principal().statuses)).toBe('2026-01-02T03:06:00Z');
    expect(paidAt({ CANCELLED: '2026-01-02T03:06:00Z' })).toBeNull();
    expect(paidAt(undefined)).toBeNull();
  });
  it('capturedOf shows only a number the API sent (owner-only money, never computed)', () => {
    expect(capturedOf({ capturedAmount: 25 }, true)).toBe(25);
    expect(capturedOf({ capturedAmount: 0 }, true)).toBe(0);
    expect(capturedOf({ capturedAmount: null }, true)).toBeNull();
    expect(capturedOf({}, true)).toBeNull();
  });
  it('capturedOf hides it from anyone who is not an owner, even when zinc sent it', () => {
    expect(capturedOf({ capturedAmount: 25 }, false)).toBeNull();
    expect(capturedOf({ capturedAmount: 0 }, false)).toBeNull();
  });
  it('methodLabel only uses returned fields', () => {
    expect(methodLabel({ paymentMethod: 'card', cardBrand: 'visa', cardLast4: '4242' })).toBe('card · visa •••• 4242');
    expect(methodLabel({ paymentMethod: 'paynow' })).toBe('paynow');
    expect(methodLabel({})).toBeNull();
    expect(methodLabel(null)).toBeNull();
  });
});
