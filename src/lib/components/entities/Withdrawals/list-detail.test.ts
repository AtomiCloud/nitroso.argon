import { describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { createDetailCache, loadListDetail, principalVersion, type ListApi } from './list-detail';

const deferred = <T>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => ((resolve = a), (reject = b)));
  return { promise, resolve, reject };
};
const tick = () => new Promise(r => setTimeout(r, 0));

describe('createDetailCache', () => {
  it('reads at most 4 at a time and the rest as slots free up', async () => {
    const pending = new Map<string, ReturnType<typeof deferred<string>>>();
    let running = 0;
    let peak = 0;
    const cache = createDetailCache<string>({
      load: id => {
        running++;
        peak = Math.max(peak, running);
        const d = deferred<string>();
        pending.set(id, d);
        return d.promise.finally(() => running--);
      },
    });
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    cache.sync(ids.map(id => ({ id, version: '1' })));
    await tick();
    expect(pending.size).toBe(4);
    expect(peak).toBe(4);
    pending.get('a')!.resolve('A');
    await tick();
    expect(pending.size).toBe(5);
    for (const id of ids) pending.get(id)?.resolve(id.toUpperCase());
    await tick();
    for (const id of ids) pending.get(id)?.resolve(id.toUpperCase());
    await tick();
    expect(peak).toBe(4);
    expect(Object.values(get(cache.entries)).every(e => e.state === 'ready')).toBe(true);
  });

  it('caches by id and version: a second sync reads nothing again', async () => {
    const load = vi.fn(async (id: string) => id);
    const cache = createDetailCache<string>({ load });
    cache.sync([{ id: 'a', version: '1' }]);
    await tick();
    cache.sync([{ id: 'a', version: '1' }]);
    await tick();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('reads again when the version changes and keeps the old data meanwhile', async () => {
    const d = deferred<string>();
    const load = vi.fn().mockResolvedValueOnce('old').mockReturnValueOnce(d.promise);
    const cache = createDetailCache<string>({ load });
    cache.sync([{ id: 'a', version: '1' }]);
    await tick();
    cache.sync([{ id: 'a', version: '2' }]);
    await tick();
    expect(get(cache.entries).a).toMatchObject({ state: 'loading', data: 'old', version: '2' });
    d.resolve('new');
    await tick();
    expect(get(cache.entries).a).toMatchObject({ state: 'ready', data: 'new' });
  });

  it('a failed row is an error entry; it is not retried on its own, only by retry()', async () => {
    let aCalls = 0;
    const load = vi.fn(async (id: string) => {
      if (id === 'a' && aCalls++ === 0) throw new Error('x');
      return 'ok';
    });
    const cache = createDetailCache<string>({ load });
    cache.sync([
      { id: 'a', version: '1' },
      { id: 'b', version: '1' },
    ]);
    await tick();
    expect(get(cache.entries).a.state).toBe('error');
    cache.sync([{ id: 'a', version: '1' }]);
    await tick();
    expect(load).toHaveBeenCalledTimes(2);
    cache.retry('a', '1');
    await tick();
    expect(get(cache.entries).a).toMatchObject({ state: 'ready', data: 'ok' });
  });

  it('drops queued rows that left the page and ignores a stale answer', async () => {
    const first = deferred<string>();
    const loaded: string[] = [];
    const cache = createDetailCache<string>({
      concurrency: 1,
      load: id => {
        loaded.push(id);
        return id === 'a' ? first.promise : Promise.resolve(id);
      },
    });
    cache.sync([
      { id: 'a', version: '1' },
      { id: 'b', version: '1' },
    ]);
    await tick();
    // the user went to the next page: b is no longer wanted
    cache.sync([{ id: 'c', version: '1' }]);
    first.resolve('A');
    await tick();
    await tick();
    expect(loaded).toEqual(['a', 'c']);
  });
});

const detailBody = (id: string, over: Record<string, unknown> = {}) => ({
  principal: {
    id,
    status: { status: 'Pending' },
    record: { amount: 40, method: 'PayNow', payNowNumber: '91234567' },
    createAt: '2026-12-22T00:00:00Z',
  },
  user: { id: 'user-1', username: 'testuser' },
  wallet: { id: 'wallet-1', usable: 10, withdrawReserve: 40, bookingReserve: 0 },
  refunds: [] as unknown[],
  ...over,
});

describe('loadListDetail', () => {
  const api = (over: Partial<ListApi> = {}): ListApi => ({
    detail: async id => ({ data: detailBody(id) }),
    refundable: async () => ({ data: { pool: 30, windowDays: 180 } }),
    preview: async () => {
      throw new Error('not expected');
    },
    ...over,
  });

  it('old-style PayNow Pending: reads the pool and warns when card money could carry part of it', async () => {
    const r = await loadListDetail(api(), 'w1');
    expect(r.withdrawal.user.id).toBe('user-1');
    expect(r.check).toMatchObject({ cardShare: 40 - 20, pool: 30 });
  });

  it('a failed pool read leaves no warning but does not fail the row', async () => {
    const r = await loadListDetail(
      api({
        refundable: async () => {
          throw new Error('boom');
        },
      }),
      'w1',
    );
    expect(r.check).toBeNull();
  });

  it('a failed or odd detail read fails the row', async () => {
    await expect(
      loadListDetail(
        api({
          detail: async () => {
            throw new Error('boom');
          },
        }),
        'w1',
      ),
    ).rejects.toThrow();
    await expect(loadListDetail(api({ detail: async () => ({ data: detailBody('other') }) }), 'w1')).rejects.toThrow();
    await expect(
      loadListDetail(api({ detail: async () => ({ data: { principal: { id: 'w1' } } }) }), 'w1'),
    ).rejects.toThrow();
  });

  it('a Pieces withdrawal reads nothing extra', async () => {
    const pieces = detailBody('w1', { legs: [] });
    (pieces.principal as Record<string, unknown>).flow = 'Pieces';
    const refundable = vi.fn();
    const r = await loadListDetail(api({ detail: async () => ({ data: pieces }), refundable }), 'w1');
    expect(refundable).not.toHaveBeenCalled();
    expect(r.check).toBeNull();
    expect(r.preview).toBeNull();
  });

  it('old-style card refund Pending reads the preview', async () => {
    const body = detailBody('w1');
    (body.principal.record as Record<string, unknown>).method = 'CardRefund';
    const preview = vi.fn(async () => ({
      data: {
        withdrawalId: 'w1',
        gross: 40,
        fee: 0,
        net: 40,
        fragments: [
          {
            paymentId: 'p',
            paymentRef: 'r',
            topUpAt: '2026-12-01T00:00:00Z',
            amount: 40,
            card: { brand: 'visa', last4: '4242' },
            source: 'card',
          },
        ],
      },
    }));
    const r = await loadListDetail(api({ detail: async () => ({ data: body }), preview }), 'w1');
    expect(preview).toHaveBeenCalledOnce();
    expect(r.preview?.fragments).toHaveLength(1);
  });
});

describe('principalVersion', () => {
  it('changes when the status or payout moves', () => {
    const p = { status: { status: 'Pending' }, record: { amount: 5 }, payout: null } as never;
    const q = { status: { status: 'Processing' }, record: { amount: 5 }, payout: null } as never;
    expect(principalVersion(p)).not.toBe(principalVersion(q));
    expect(principalVersion(p)).toBe(principalVersion({ ...(p as object) } as never));
  });
});
