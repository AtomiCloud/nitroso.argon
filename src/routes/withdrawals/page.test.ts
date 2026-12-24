import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const request = vi.hoisted(() => vi.fn());
const adminList = vi.hoisted(() => vi.fn());
vi.mock('../../store', () => ({
  NewApi: () => ({ vWithdrawalDetail: request, vAdminWithdrawalsListDetail: adminList }),
}));
vi.mock('$lib/i18n', () => ({ loadError: async () => 'Could not load withdrawals' }));

import { load } from './+page';
import { setTypedFilters, TYPED_FILTERS } from '$lib/typed-filters';
import type { WithdrawalPrincipalRes } from '$lib/api/core/data-contracts';
import { paginateWithdrawals, WITHDRAWAL_PAGE_SIZE } from '$lib/components/entities/Withdrawals/withdrawal-list';
import { OPEN_WITHDRAWAL_STATUSES } from '$lib/components/entities/Wallets/wallet-home';
import { WITHDRAWAL_FETCH_PAGE } from '$lib/components/entities/Withdrawals/withdrawal-list';

const depends = vi.fn();
const run = (query: string) =>
  load({
    parent: async () => ({ session: {}, locale: 'en' }),
    url: new URL(`https://example.test/withdrawals?${query}`),
    fetch: vi.fn(),
    depends,
  } as unknown as Parameters<typeof load>[0]);

beforeEach(() => {
  request.mockReset();
  adminList.mockReset();
  depends.mockReset();
});

describe('withdrawal list from the wallet outgoing link', () => {
  it('loads only open statuses, scoped to the wallet user, and paginates each status', async () => {
    const full = Array.from({ length: WITHDRAWAL_FETCH_PAGE }, (_, i) => ({ id: `pending-${i}` }));
    request.mockImplementation(async (_version, query) => ({
      ok: true,
      data: query.Status === 'Pending' && query.Skip === 0 ? full : [{ id: `${query.Status}-${query.Skip}` }],
    }));
    const result = await run('userId=someone&inProgress=true');
    expect(result.result[0]).toBe('ok');
    expect(result.result[1]).toHaveLength(WITHDRAWAL_FETCH_PAGE + 3);
    expect(request).toHaveBeenCalledTimes(4);
    for (const Status of OPEN_WITHDRAWAL_STATUSES)
      expect(request).toHaveBeenCalledWith(
        '1',
        expect.objectContaining({ UserId: 'someone', Status, Limit: WITHDRAWAL_FETCH_PAGE, Skip: 0 }),
      );
    expect(request).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({ Status: 'Pending', Skip: WITHDRAWAL_FETCH_PAGE }),
    );
  });

  it('keeps the ordinary single-status history filter', async () => {
    request.mockResolvedValue({ ok: true, data: [{ id: 'completed' }] });
    const result = await run('userId=someone&status=Completed');
    expect(result.result).toEqual(['ok', [{ id: 'completed' }]]);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith('1', expect.objectContaining({ UserId: 'someone', Status: 'Completed' }));
  });

  it('fails the complete view when any open status cannot be loaded', async () => {
    request.mockResolvedValueOnce({ ok: true, data: [{ id: 'pending' }] }).mockRejectedValueOnce(new Error('offline'));
    const result = await run('userId=someone&inProgress=true');
    expect(result.result[0]).toBe('err');
    expect(request).toHaveBeenCalledTimes(2);
  });
});

describe('merged open withdrawal history', () => {
  const row = (id: string, status: string, createAt: string, syncedAt?: string) => ({
    id,
    status: { status },
    createAt,
    syncedAt,
  });
  it('deduplicates a withdrawal moving from Pending to Processing between status requests', async () => {
    request.mockImplementation(async (_version, query) => ({
      ok: true,
      data:
        query.Status === 'Pending'
          ? [row('moving', 'Pending', '2026-12-01T00:00:00Z')]
          : query.Status === 'Processing'
            ? [row('moving', 'Processing', '2026-12-01T00:00:00Z')]
            : [],
    }));
    const result = await run('userId=u&inProgress=true');
    expect(result.result).toEqual(['ok', [row('moving', 'Processing', '2026-12-01T00:00:00Z')]]);
  });
  it('merges newest first before client pagination, so newer Processing rows precede older Pending rows', async () => {
    const pending = Array.from({ length: WITHDRAWAL_PAGE_SIZE }, (_, i) =>
      row('old-' + i, 'Pending', '2026-01-01T00:00:00Z'),
    );
    const newest = row('newest', 'Processing', '2026-12-01T00:00:00Z');
    request.mockImplementation(async (_version, query) => ({
      ok: true,
      data: query.Status === 'Pending' ? pending : query.Status === 'Processing' ? [newest] : [],
    }));
    const result = await run('userId=u&inProgress=true');
    expect(result.result[0]).toBe('ok');
    const rows = result.result[1] as WithdrawalPrincipalRes[];
    expect(paginateWithdrawals(rows, 1, WITHDRAWAL_PAGE_SIZE)[0]).toEqual(newest);
    expect(paginateWithdrawals(rows, 2, WITHDRAWAL_PAGE_SIZE)).toHaveLength(1);
  });
  it('retains the newer synced snapshot even if an older duplicate is returned later', async () => {
    const newest = row('moving', 'Processing', '2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z');
    request.mockImplementation(async (_version, query) => ({
      ok: true,
      data:
        query.Status === 'Pending'
          ? [newest]
          : query.Status === 'Processing'
            ? [row('moving', 'Pending', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')]
            : [],
    }));
    expect((await run('inProgress=true')).result).toEqual(['ok', [newest]]);
  });
});

describe('admin list: one server-side call per page', () => {
  afterEach(() => setTypedFilters({ withdrawal: '' }));
  const runAdmin = (query: string) =>
    load({
      parent: async () => ({ session: { roles: ['admin'] }, locale: 'en' }),
      url: new URL(`https://example.test/withdrawals?${query}`),
      fetch: vi.fn(),
      depends,
    } as unknown as Parameters<typeof load>[0]);
  const row = (id: string) => ({
    principal: { id, status: { status: 'Pending' }, record: { amount: 10, method: 'PayNow' } },
    user: { id: 'u', username: 'testuser' },
    walletId: 'w',
    amount: 10,
    legs: [] as unknown[],
    refunds: [] as unknown[],
    plannedCards: [] as unknown[],
    flags: [] as unknown[],
  });

  it('reads the list ONCE with the URL filters, the search and the page, and never the per-withdrawal endpoints', async () => {
    adminList.mockResolvedValue({ ok: true, data: { total: 1, limit: 50, skip: 50, rows: [row('a')] } });
    setTypedFilters({ withdrawal: 'ali' });
    const result = await runAdmin('status=Pending&page=2&min=5');
    expect(depends).toHaveBeenCalledWith(TYPED_FILTERS);
    expect(adminList).toHaveBeenCalledTimes(1);
    expect(adminList).toHaveBeenCalledWith('1', { Limit: 50, Skip: 50, Status: 'Pending', Min: 5, Q: 'ali' });
    expect(request).not.toHaveBeenCalled();
    expect(result.admin?.[0]).toBe('ok');
    expect((result.admin?.[1] as { rows: unknown[] }).rows).toHaveLength(1);
  });

  it('inProgress replaces the status', async () => {
    adminList.mockResolvedValue({ ok: true, data: { total: 0, limit: 50, skip: 0, rows: [] } });
    await runAdmin('inProgress=true&status=Pending');
    expect(adminList).toHaveBeenCalledWith('1', { Limit: 50, Skip: 0, InProgress: true });
  });

  it('a failed call or an answer that is not a list is an error, not an empty list', async () => {
    adminList.mockRejectedValueOnce(new Error('offline'));
    expect((await runAdmin('')).admin?.[0]).toBe('err');
    adminList.mockResolvedValueOnce({ ok: true, data: { nonsense: true } });
    expect((await runAdmin('')).admin?.[0]).toBe('err');
  });

  it('a customer still gets the principals list and never calls the admin endpoint', async () => {
    request.mockResolvedValue({ ok: true, data: [{ id: 'mine' }] });
    const result = await run('status=Completed');
    // a search on the customer's page is over rows already here: it must not read the history again
    expect(depends).not.toHaveBeenCalled();
    expect(result.admin).toBeUndefined();
    expect(adminList).not.toHaveBeenCalled();
    expect(result.result).toEqual(['ok', [{ id: 'mine' }]]);
  });
});
