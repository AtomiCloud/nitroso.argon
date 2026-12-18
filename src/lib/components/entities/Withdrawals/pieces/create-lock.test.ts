import { afterEach, describe, expect, it } from 'vitest';
import { get } from 'svelte/store';
import type { CreatePiecesWithdrawalReq } from '$lib/api/core/data-contracts';
import type { ApprovalStorage } from '../approval';
import {
  createLock,
  isCreateLocked,
  newClientRequestId,
  resetCreateLockForTests,
  retryUnresolvedCreate,
  runCreate,
  unresolvedCreate,
} from './create-lock';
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
const pending = (id = newClientRequestId()) => ({
  req: { picks: [{ lotId: 'a', amount: 10 }], quoteHash: 'h1', clientRequestId: id } as CreatePiecesWithdrawalReq,
  totalGross: 10,
});
const created = async (): Promise<CreateOutcome> => ({ kind: 'created' });
const lost = async (): Promise<CreateOutcome> => ({ kind: 'ambiguous', problem: { status: 503 } });

describe('create lock + idempotent retry', () => {
  afterEach(() => resetCreateLockForTests());

  it('created, definitive refusals and fresh quotes unlock and forget the attempt', async () => {
    const s = mem();
    expect((await runCreate(pending(), created, s)).kind).toBe('created');
    expect(isCreateLocked(get(createLock), s)).toBe(false);
    expect(s.data.size).toBe(0);
    expect((await runCreate(pending(), async () => ({ kind: 'rejected', problem: { status: 400 } }), s)).kind).toBe(
      'rejected',
    );
    expect((await runCreate(pending(), async () => ({ kind: 'quoteChangedNoQuote' }), s)).kind).toBe(
      'quoteChangedNoQuote',
    );
    expect(isCreateLocked(get(createLock), s)).toBe(false);
  });

  it('a different create cannot start while one is in flight, even from a re-opened dialog', async () => {
    const s = mem();
    let release: (o: CreateOutcome) => void = () => {};
    const first = runCreate(pending(), () => new Promise<CreateOutcome>(r => (release = r)), s);
    expect(get(createLock)).toBe('busy');
    let called = 0;
    expect((await runCreate(pending(), async () => (called++, { kind: 'created' } as CreateOutcome), s)).kind).toBe(
      'locked',
    );
    expect(called).toBe(0);
    expect((await retryUnresolvedCreate(async () => ({ kind: 'created' }), s)).kind).toBe('locked'); // a running create is never retried
    release({ kind: 'created' });
    expect((await first).kind).toBe('created');
    expect(isCreateLocked(get(createLock), s)).toBe(false);
  });

  it('a lost response keeps the lock AND the exact request, across reloads', async () => {
    const s = mem();
    const p = pending('11111111-1111-4111-8111-111111111111');
    expect((await runCreate(p, lost, s, () => new Date('2026-12-18T04:00:00Z'))).kind).toBe('ambiguous');
    expect(get(createLock)).toBe('unknown');
    expect(isCreateLocked(null, s)).toBe(true); // a fresh page: only storage remembers
    expect(unresolvedCreate(s)).toEqual({ ...p, startedAt: '2026-12-18T04:00:00.000Z' });
    // a DIFFERENT create is refused while this one is unresolved
    expect((await runCreate(pending(), created, s)).kind).toBe('locked');
  });

  it('retry re-sends the SAME key and body; created or a definitive answer settles it', async () => {
    const s = mem();
    const p = pending('22222222-2222-4222-8222-222222222222');
    await runCreate(p, lost, s);
    let sent: CreatePiecesWithdrawalReq | null = null;
    const r = await retryUnresolvedCreate(async req => ((sent = req), { kind: 'created' }), s);
    expect(r.kind).toBe('created');
    expect(sent).toEqual(p.req);
    expect(isCreateLocked(get(createLock), s)).toBe(false);
    expect(s.data.size).toBe(0);
    // refused for real (e.g. the original never reached zinc and the quote expired): settled, start again
    await runCreate(pending(), lost, s);
    expect((await retryUnresolvedCreate(async () => ({ kind: 'quoteChangedNoQuote' }), s)).kind).toBe(
      'quoteChangedNoQuote',
    );
    expect(isCreateLocked(get(createLock), s)).toBe(false);
  });

  it('a retry that is lost again stays locked, and can be retried again', async () => {
    const s = mem();
    await runCreate(pending(), lost, s);
    expect((await retryUnresolvedCreate(lost, s)).kind).toBe('ambiguous');
    expect(get(createLock)).toBe('unknown');
    expect((await retryUnresolvedCreate(async () => ({ kind: 'created' }), s)).kind).toBe('created');
    expect(isCreateLocked(get(createLock), s)).toBe(false);
  });

  it('nothing to retry when there is no unresolved attempt; a thrown send is a lost response', async () => {
    const s = mem();
    expect((await retryUnresolvedCreate(created, s)).kind).toBe('nothing');
    const r = await runCreate(
      pending(),
      async () => {
        throw new Error('boom');
      },
      s,
    );
    expect(r.kind).toBe('ambiguous');
    await retryUnresolvedCreate(created, s);
  });

  it('fails closed without usable storage', async () => {
    expect((await runCreate(pending(), created, null)).kind).toBe('locked');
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
    expect((await runCreate(pending(), created, broken)).kind).toBe('locked');
    expect(unresolvedCreate(broken)).toBeNull();
    // restore a clean state for any test that follows
    await retryUnresolvedCreate(created, mem());
  });

  it('client request ids are UUID-shaped and unique', () => {
    const a = newClientRequestId();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(newClientRequestId()).not.toBe(a);
  });
});
