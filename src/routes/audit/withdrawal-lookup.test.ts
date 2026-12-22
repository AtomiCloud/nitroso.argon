import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WithdrawalRes } from '$lib/api/core/data-contracts';
import { LOOKUP_TIMEOUT_MS, LOOKUP_TTL_MS, clearWithdrawalLookups, lookupWithdrawal } from './withdrawal-lookup';

const w = (id: string) => ({ principal: { id } }) as unknown as WithdrawalRes;

beforeEach(() => {
  vi.useFakeTimers();
  clearWithdrawalLookups();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('lookupWithdrawal', () => {
  it('reads one id once while the answer is fresh, and again after the ttl', async () => {
    const read = vi.fn(async (id: string) => w(id));
    await lookupWithdrawal('a', read);
    await lookupWithdrawal('a', read);
    expect(read).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(LOOKUP_TTL_MS + 1);
    await lookupWithdrawal('a', read);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('reads one at a time, in order', async () => {
    const order: string[] = [];
    let release: () => void = () => {};
    const slow = (id: string) =>
      new Promise<WithdrawalRes | null>(res => {
        order.push(`start ${id}`);
        if (id === 'a') release = () => res(w(id));
        else res(w(id));
      });
    const pa = lookupWithdrawal('a', slow);
    const pb = lookupWithdrawal('b', slow);
    await vi.advanceTimersByTimeAsync(0);
    expect(order).toEqual(['start a']);
    release();
    await Promise.all([pa, pb]);
    expect(order).toEqual(['start a', 'start b']);
  });

  it('does not cache a failed read, and a stalled read cannot block the ones behind it', async () => {
    const stalled = lookupWithdrawal('a', () => new Promise<WithdrawalRes | null>(() => {}));
    const behind = lookupWithdrawal('b', async id => w(id));
    await vi.advanceTimersByTimeAsync(LOOKUP_TIMEOUT_MS + 1);
    expect(await stalled).toBeNull();
    expect((await behind)?.principal.id).toBe('b');
    const retry = vi.fn(async (id: string) => w(id));
    expect((await lookupWithdrawal('a', retry))?.principal.id).toBe('a');
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
