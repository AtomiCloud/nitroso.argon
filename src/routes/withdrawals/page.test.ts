import { beforeEach, describe, expect, it, vi } from 'vitest';

const request = vi.hoisted(() => vi.fn());
vi.mock('../../store', () => ({ NewApi: () => ({ vWithdrawalDetail: request }) }));
vi.mock('$lib/i18n', () => ({ loadError: async () => 'Could not load withdrawals' }));

import { load } from './+page';
import { OPEN_WITHDRAWAL_STATUSES } from '$lib/components/entities/Wallets/wallet-home';
import { WITHDRAWAL_FETCH_PAGE } from '$lib/components/entities/Withdrawals/withdrawal-list';

const run = (query: string) =>
  load({
    parent: async () => ({ session: {}, locale: 'en' }),
    url: new URL(`https://example.test/withdrawals?${query}`),
    fetch: vi.fn(),
  } as unknown as Parameters<typeof load>[0]);

beforeEach(() => {
  request.mockReset();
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
