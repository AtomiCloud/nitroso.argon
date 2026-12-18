import { describe, expect, it } from 'vitest';
import { get } from 'svelte/store';
import type { ApprovalStorage } from '../approval';
import { acknowledgeUnresolvedCreate, createLock, isCreateLocked, runCreate } from './create-lock';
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

describe('create lock', () => {
  it('created and definitive refusals unlock', async () => {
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
    expect(acknowledgeUnresolvedCreate(s)).toBe(false); // a running create cannot be acknowledged away
    release({ kind: 'created' });
    expect((await first).kind).toBe('created');
    expect(isCreateLocked(get(createLock), s)).toBe(false);
  });

  it('a lost response keeps it locked, across reloads, until the customer acknowledges', async () => {
    const s = mem();
    const r = await runCreate(async () => ({ kind: 'ambiguous', problem: { status: 503 } }), s);
    expect(r.kind).toBe('ambiguous');
    expect(isCreateLocked(get(createLock), s)).toBe(true);
    expect(isCreateLocked(null, s)).toBe(true); // fresh page: only storage remembers
    expect((await runCreate(created, s)).kind).toBe('locked');
    expect(acknowledgeUnresolvedCreate(s)).toBe(true);
    expect(isCreateLocked(get(createLock), s)).toBe(false);
    expect((await runCreate(created, s)).kind).toBe('created');
  });

  it('a thrown call is treated as a lost response', async () => {
    const s = mem();
    const r = await runCreate(async () => {
      throw new Error('boom');
    }, s);
    expect(r.kind).toBe('ambiguous');
    expect(isCreateLocked(get(createLock), s)).toBe(true);
    acknowledgeUnresolvedCreate(s);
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
    acknowledgeUnresolvedCreate(mem());
  });
});
