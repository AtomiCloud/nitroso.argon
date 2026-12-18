import { describe, expect, it } from 'vitest';
import { get } from 'svelte/store';
import type { ApprovalStorage } from '../approval';
import { LegActionGuard, isLegLocked, legLockKey, legLocks, releaseLegLock, type LegCallOutcome } from './leg-actions';

function memoryStorage(): ApprovalStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: k => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: k => void data.delete(k),
  };
}
let n = 0;
const key = () => legLockKey('w', `leg-${++n}`);
const ok = async (): Promise<LegCallOutcome> => ({ kind: 'ok' });

describe('LegActionGuard (lost-response lock, per leg)', () => {
  it('ok + a successful fresh read → done and unlocked', async () => {
    const s = memoryStorage();
    const g = new LegActionGuard(s);
    const k = key();
    expect(await g.run(k, ok, async () => true)).toBe('done');
    expect(isLegLocked(k, get(legLocks), s)).toBe(false);
    expect(s.data.size).toBe(0);
  });

  it('a definitive 4xx rejection unlocks immediately and does not require a re-read', async () => {
    const s = memoryStorage();
    let reads = 0;
    const k = key();
    expect(
      await new LegActionGuard(s).run(
        k,
        async () => ({ kind: 'rejected' }),
        async () => (reads++, true),
      ),
    ).toBe('rejected');
    expect(reads).toBe(0);
    expect(isLegLocked(k, get(legLocks), s)).toBe(false);
  });

  it('an ambiguous outcome stays LOCKED until a fresh read succeeds', async () => {
    const s = memoryStorage();
    const g = new LegActionGuard(s);
    const k = key();
    expect(
      await g.run(
        k,
        async () => ({ kind: 'ambiguous' }),
        async () => false,
      ),
    ).toBe('unknown');
    expect(isLegLocked(k, get(legLocks), s)).toBe(true);
    // while locked, no second attempt reaches the server
    let called = 0;
    expect(
      await g.run(
        k,
        async () => (called++, { kind: 'ok' } as LegCallOutcome),
        async () => true,
      ),
    ).toBe('locked');
    expect(called).toBe(0);
    // the lock survives a reload (sessionStorage) even with fresh in-memory state
    expect(isLegLocked(k, {}, s)).toBe(true);
    expect(await g.resolve(k, async () => false)).toBe(false);
    expect(isLegLocked(k, get(legLocks), s)).toBe(true);
    expect(await g.resolve(k, async () => true)).toBe(true);
    expect(isLegLocked(k, get(legLocks), s)).toBe(false);
  });

  it('a thrown call is ambiguous; ambiguous + successful re-read lifts the lock but reports unknown', async () => {
    const s = memoryStorage();
    const k = key();
    const r = await new LegActionGuard(s).run(
      k,
      async () => {
        throw new Error('network');
      },
      async () => true,
    );
    expect(r).toBe('unknown');
    expect(isLegLocked(k, get(legLocks), s)).toBe(false);
  });

  it('a throwing reload keeps the lock', async () => {
    const s = memoryStorage();
    const k = key();
    await new LegActionGuard(s).run(k, ok, async () => {
      throw new Error('boom');
    });
    expect(isLegLocked(k, get(legLocks), s)).toBe(true);
  });

  it('fails closed without usable storage (never runs the action)', async () => {
    let called = 0;
    const k = key();
    expect(
      await new LegActionGuard(null).run(
        k,
        async () => (called++, { kind: 'ok' } as LegCallOutcome),
        async () => true,
      ),
    ).toBe('locked');
    expect(called).toBe(0);
    const broken: ApprovalStorage = {
      getItem: () => {
        throw new Error('x');
      },
      setItem: () => {
        throw new Error('x');
      },
      removeItem: () => {},
    };
    expect(isLegLocked(key(), {}, broken)).toBe(true);
    expect(await new LegActionGuard(broken).run(key(), ok, async () => true)).toBe('locked');
  });

  it('ONE lock per leg: an unresolved Switch also blocks Mark paid, other legs stay free', async () => {
    const s = memoryStorage();
    const g = new LegActionGuard(s);
    const a = legLockKey('w', 'a');
    const b = legLockKey('w', 'b');
    await g.run(
      a,
      async () => ({ kind: 'ambiguous' }),
      async () => false,
    );
    expect(isLegLocked(a, get(legLocks), s)).toBe(true);
    expect(isLegLocked(b, get(legLocks), s)).toBe(false);
    // the other action on the same leg shares the key, so it cannot run
    let called = 0;
    expect(
      await g.run(
        a,
        async () => (called++, { kind: 'ok' } as LegCallOutcome),
        async () => true,
      ),
    ).toBe('locked');
    expect(called).toBe(0);
  });

  it('a running action cannot be "resolved" away by the recovery refresh', async () => {
    const s = memoryStorage();
    const g = new LegActionGuard(s);
    const k = key();
    let release: (o: LegCallOutcome) => void = () => {};
    const running = g.run(
      k,
      () => new Promise<LegCallOutcome>(r => (release = r)),
      async () => true,
    );
    expect(await g.resolve(k, async () => true)).toBe(false);
    expect(isLegLocked(k, get(legLocks), s)).toBe(true);
    release({ kind: 'ok' });
    expect(await running).toBe('done');
    expect(isLegLocked(k, get(legLocks), s)).toBe(false);
  });

  it('an UNCHANGED leg after a lost action does not lift the lock (the request may still be completing)', async () => {
    const s = memoryStorage();
    const g = new LegActionGuard(s);
    const k = key();
    const r = await g.run(
      k,
      async () => ({ kind: 'ambiguous' }),
      async () => true,
      'Failed|true',
      before => before !== 'Failed|true',
    );
    expect(r).toBe('unknown');
    expect(isLegLocked(k, get(legLocks), s)).toBe(true);
    // still unchanged on a later read: still locked
    expect(
      await g.resolve(
        k,
        async () => true,
        before => before !== 'Failed|true',
      ),
    ).toBe(false);
    expect(isLegLocked(k, get(legLocks), s)).toBe(true);
    // the leg visibly moved: lifted
    expect(
      await g.resolve(
        k,
        async () => true,
        before => before !== 'Completed|false',
      ),
    ).toBe(true);
    expect(isLegLocked(k, get(legLocks), s)).toBe(false);
  });

  it('a 2xx followed by an unchanged leg is not success; an explicit manual release is the only other way out', async () => {
    const s = memoryStorage();
    const g = new LegActionGuard(s);
    const k = key();
    const r = await g.run(
      k,
      async () => ({ kind: 'ok' }),
      async () => true,
      'Failed|true',
      () => false,
    );
    expect(r).toBe('unknown');
    expect(isLegLocked(k, get(legLocks), s)).toBe(true);
    expect(releaseLegLock(k, s)).toBe(true);
    expect(isLegLocked(k, get(legLocks), s)).toBe(false);
  });

  it('a running action cannot be released manually', async () => {
    const s = memoryStorage();
    const g = new LegActionGuard(s);
    const k = key();
    let release: (o: LegCallOutcome) => void = () => {};
    const running = g.run(
      k,
      () => new Promise<LegCallOutcome>(r => (release = r)),
      async () => true,
    );
    expect(releaseLegLock(k, s)).toBe(false);
    release({ kind: 'ok' });
    await running;
  });
});
