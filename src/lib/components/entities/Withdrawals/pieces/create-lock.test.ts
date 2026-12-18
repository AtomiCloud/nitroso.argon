import { describe, expect, it } from 'vitest';
import { get } from 'svelte/store';
import type { ApprovalStorage } from '../approval';
import { createLock, isCreateLocked, reconcileUnresolvedCreate, runCreate } from './create-lock';
import type { CreateOutcome } from './quote';

const mem = (): ApprovalStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: k => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: k => void data.delete(k),
  };
};
const created = async (): Promise<CreateOutcome> => ({ kind: 'created' });
const lost = async (): Promise<CreateOutcome> => ({ kind: 'ambiguous', problem: { status: 503 } });
const NOW = () => new Date('2026-12-18T04:00:00Z');

describe('create lock', () => {
  it('created, definitive refusals and fresh quotes unlock', async () => {
    const s = mem();
    expect((await runCreate(created, s)).kind).toBe('created');
    expect(isCreateLocked(get(createLock), s)).toBe(false);
    expect((await runCreate(async () => ({ kind: 'rejected', problem: { status: 400 } }), s)).kind).toBe('rejected');
    expect(isCreateLocked(get(createLock), s)).toBe(false);
    expect((await runCreate(async () => ({ kind: 'quoteChangedNoQuote' }), s)).kind).toBe('quoteChangedNoQuote');
    expect(isCreateLocked(get(createLock), s)).toBe(false);
  });

  it('a second create cannot start while one is in flight, even from a re-opened dialog', async () => {
    const s = mem();
    let release: (o: CreateOutcome) => void = () => {};
    const first = runCreate(() => new Promise<CreateOutcome>(r => (release = r)), s);
    expect(get(createLock)).toBe('busy');
    let called = 0;
    expect((await runCreate(async () => (called++, { kind: 'created' } as CreateOutcome), s)).kind).toBe('locked');
    expect(called).toBe(0);
    expect(await reconcileUnresolvedCreate(async () => [], s)).toBe('busy'); // a running create is never reconciled away
    release({ kind: 'created' });
    expect((await first).kind).toBe('created');
    expect(isCreateLocked(get(createLock), s)).toBe(false);
  });

  it('a lost response keeps it locked, across reloads, until a fresh read of the list succeeds', async () => {
    const s = mem();
    expect((await runCreate(lost, s, NOW)).kind).toBe('ambiguous');
    expect(isCreateLocked(get(createLock), s)).toBe(true);
    expect(isCreateLocked(null, s)).toBe(true); // fresh page: only storage remembers
    expect((await runCreate(created, s)).kind).toBe('locked');
    // a failed read changes nothing
    expect(await reconcileUnresolvedCreate(async () => null, s)).toBe('failed');
    expect(
      await reconcileUnresolvedCreate(async () => {
        throw new Error('offline');
      }, s),
    ).toBe('failed');
    expect(isCreateLocked(get(createLock), s)).toBe(true);
    expect(get(createLock)).toBe('unknown');
    // a successful read lifts it and says whether a withdrawal showed up since the attempt
    expect(await reconcileUnresolvedCreate(async () => [{ createAt: '2026-12-18T04:00:30Z' }], s)).toBe('created');
    expect(isCreateLocked(get(createLock), s)).toBe(false);
    expect((await runCreate(created, s)).kind).toBe('created');
  });

  it('reconcile reports none when nothing new appeared', async () => {
    const s = mem();
    await runCreate(lost, s, NOW);
    expect(await reconcileUnresolvedCreate(async () => [{ createAt: '2026-12-01T00:00:00Z' }], s)).toBe('none');
    expect(isCreateLocked(get(createLock), s)).toBe(false);
  });

  it('a thrown call is treated as a lost response', async () => {
    const s = mem();
    const r = await runCreate(async () => {
      throw new Error('boom');
    }, s);
    expect(r.kind).toBe('ambiguous');
    expect(isCreateLocked(get(createLock), s)).toBe(true);
    await reconcileUnresolvedCreate(async () => [], s);
  });

  it('fails closed without storage', async () => {
    expect((await runCreate(created, null)).kind).toBe('locked');
    expect(isCreateLocked(null, null)).toBe(true);
    const broken: ApprovalStorage = {
      getItem: () => {
        throw new Error('x');
      },
      setItem: () => {
        throw new Error('x');
      },
      removeItem: () => {},
    };
    expect(isCreateLocked(null, broken)).toBe(true);
    expect((await runCreate(created, broken)).kind).toBe('locked');
    await reconcileUnresolvedCreate(async () => [], mem());
  });
});
