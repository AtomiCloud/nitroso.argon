import { beforeEach, describe, expect, it, vi } from 'vitest';
const request = vi.hoisted(() => vi.fn());
vi.mock('../../store', () => ({ NewApi: () => ({ vTransactionDetail: request }) }));
vi.mock('$lib/i18n', () => ({ loadError: async () => 'Could not load transactions' }));
import { load } from './+page';
import { setTypedFilters } from '$lib/typed-filters';
import { transactionPage, transactionPageHref } from './pagination';

const run = (query: string) =>
  load({
    parent: async () => ({ session: { roles: ['admin'] }, locale: 'en' }),
    url: new URL(`https://example.test/transactions?${query}`),
    fetch: vi.fn(),
    depends: vi.fn(),
  } as unknown as Parameters<typeof load>[0]);
beforeEach(() => {
  request.mockReset();
  setTypedFilters({ transaction: '' });
});

describe('transaction history pagination', () => {
  it('makes the 21st transaction reachable while rendering only 20 on page one', async () => {
    const rows = Array.from({ length: 21 }, (_, i) => ({ id: `transaction-${i + 1}` }));
    request.mockImplementation(async (_version, query) => ({
      ok: true,
      data: rows.slice(query.Skip, query.Skip + query.Limit),
    }));
    const first = await run('userId=viewed-user');
    expect(first.pageNumber).toBe(1);
    expect(first.hasMore).toBe(true);
    expect(first.result[1]).toEqual(rows.slice(0, 20));
    expect(request).toHaveBeenCalledWith('1', expect.objectContaining({ userId: 'viewed-user', Skip: 0, Limit: 21 }));
    const second = await run('userId=viewed-user&page=2');
    expect(second.pageNumber).toBe(2);
    expect(second.hasMore).toBe(false);
    expect(second.result).toEqual(['ok', [rows[20]]]);
    expect(request).toHaveBeenCalledWith('1', expect.objectContaining({ userId: 'viewed-user', Skip: 20, Limit: 21 }));
    expect(request).toHaveBeenCalledTimes(2);
  });
  it('keeps every server filter on every bounded page', async () => {
    setTypedFilters({ transaction: 'Ticket&more' });
    request.mockResolvedValue({ ok: true, data: [] });
    const result = await run('page=3&userId=other&transactionType=BookingComplete&after=01-12-2026&before=20-12-2026');
    expect(result.hasMore).toBe(false);
    expect(request).toHaveBeenCalledWith('1', {
      userId: 'other',
      Search: 'Ticket&more',
      TransactionType: 'BookingComplete',
      After: '01-12-2026',
      Before: '20-12-2026',
      Skip: 40,
      Limit: 21,
    });
  });
  it('does not offer a next page after a failed request', async () => {
    request.mockRejectedValue(new Error('offline'));
    const result = await run('userId=viewed-user&page=2');
    expect(result.result[0]).toBe('err');
    expect(result.hasMore).toBe(false);
    expect(result.pageNumber).toBe(2);
  });
  it.each([null, '', '0', '-1', '1.5', 'garbage', 'Infinity', '999999999999999999'])(
    'defaults invalid page %s to one',
    page => {
      expect(transactionPage(page)).toBe(1);
    },
  );
  it('preserves user/filter scope in Next and Previous links, including encoded searches', () => {
    const url = new URL(
      'https://example.test/transactions?userId=viewed-user&search=Ticket%26more&transactionType=Deposit&after=01-12-2026',
    );
    const next = new URL(transactionPageHref(url, 2), url);
    expect(next.searchParams.get('page')).toBe('2');
    expect(next.searchParams.get('userId')).toBe('viewed-user');
    expect(next.searchParams.get('search')).toBe('Ticket&more');
    expect(next.searchParams.get('transactionType')).toBe('Deposit');
    expect(next.searchParams.get('after')).toBe('01-12-2026');
    expect(transactionPageHref(next, 1)).toBe(url.pathname + url.search);
  });
});
