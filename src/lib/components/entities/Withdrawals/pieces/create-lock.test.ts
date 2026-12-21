import { afterEach, describe, expect, it } from 'vitest';
import { get } from 'svelte/store';
import type { CreatePiecesWithdrawalReq } from '$lib/api/core/data-contracts';
import type { CreateReq } from './create-lock';
import type { ApprovalStorage } from '../approval';
import {
  createLock,
  isCreateLocked,
  newClientRequestId,
  resetCreateLockForTests,
  retryUnresolvedCreate,
  runCreate,
  syncCreateLock,
  unresolvedCreate,
} from './create-lock';
import type { CreateOutcome } from './quote';

const U = 'user-1';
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
    expect((await runCreate(U, pending(), created, s)).kind).toBe('created');
    expect(isCreateLocked(U, get(createLock), s)).toBe(false);
    expect(s.data.size).toBe(0);
    expect((await runCreate(U, pending(), async () => ({ kind: 'rejected', problem: { status: 400 } }), s)).kind).toBe(
      'rejected',
    );
    expect((await runCreate(U, pending(), async () => ({ kind: 'quoteChangedNoQuote' }), s)).kind).toBe(
      'quoteChangedNoQuote',
    );
    expect(isCreateLocked(U, get(createLock), s)).toBe(false);
  });

  it('a different create cannot start while one is in flight, even from a re-opened dialog', async () => {
    const s = mem();
    let release: (o: CreateOutcome) => void = () => {};
    const first = runCreate(U, pending(), () => new Promise<CreateOutcome>(r => (release = r)), s);
    expect(get(createLock)).toBe('busy');
    let called = 0;
    expect((await runCreate(U, pending(), async () => (called++, { kind: 'created' } as CreateOutcome), s)).kind).toBe(
      'locked',
    );
    expect(called).toBe(0);
    expect((await retryUnresolvedCreate(U, async () => ({ kind: 'created' }), s)).kind).toBe('locked'); // a running create is never retried
    release({ kind: 'created' });
    expect((await first).kind).toBe('created');
    expect(isCreateLocked(U, get(createLock), s)).toBe(false);
  });

  it('a lost response keeps the lock AND the exact request, across reloads', async () => {
    const s = mem();
    const p = pending('11111111-1111-4111-8111-111111111111');
    expect((await runCreate(U, p, lost, s, () => new Date('2026-12-18T04:00:00Z'))).kind).toBe('ambiguous');
    expect(get(createLock)).toBe('unknown');
    expect(isCreateLocked(U, null, s)).toBe(true); // a fresh page: only storage remembers
    expect(unresolvedCreate(U, s)).toEqual({ ...p, startedAt: '2026-12-18T04:00:00.000Z' });
    // a DIFFERENT create is refused while this one is unresolved
    expect((await runCreate(U, pending(), created, s)).kind).toBe('locked');
  });

  it('retry re-sends the SAME key and body; created or a definitive answer settles it', async () => {
    const s = mem();
    const p = pending('22222222-2222-4222-8222-222222222222');
    await runCreate(U, p, lost, s);
    let sent: CreateReq | null = null;
    const r = await retryUnresolvedCreate(U, async req => ((sent = req), { kind: 'created' }), s);
    expect(r.kind).toBe('created');
    expect(sent).toEqual(p.req);
    expect(isCreateLocked(U, get(createLock), s)).toBe(false);
    expect(s.data.size).toBe(0);
    // refused for real (e.g. the original never reached zinc and the quote expired): settled, start again
    await runCreate(U, pending(), lost, s);
    expect((await retryUnresolvedCreate(U, async () => ({ kind: 'quoteChangedNoQuote' }), s)).kind).toBe(
      'quoteChangedNoQuote',
    );
    expect(isCreateLocked(U, get(createLock), s)).toBe(false);
  });

  it('a retry that is lost again stays locked, and can be retried again', async () => {
    const s = mem();
    await runCreate(U, pending(), lost, s);
    expect((await retryUnresolvedCreate(U, lost, s)).kind).toBe('ambiguous');
    expect(get(createLock)).toBe('unknown');
    expect((await retryUnresolvedCreate(U, async () => ({ kind: 'created' }), s)).kind).toBe('created');
    expect(isCreateLocked(U, get(createLock), s)).toBe(false);
  });

  it('nothing to retry when there is no unresolved attempt; a thrown send is a lost response', async () => {
    const s = mem();
    expect((await retryUnresolvedCreate(U, created, s)).kind).toBe('nothing');
    const r = await runCreate(
      U,
      pending(),
      async () => {
        throw new Error('boom');
      },
      s,
    );
    expect(r.kind).toBe('ambiguous');
    await retryUnresolvedCreate(U, created, s);
  });

  it('fails closed without usable storage', async () => {
    expect((await runCreate(U, pending(), created, null)).kind).toBe('locked');
    expect(isCreateLocked(U, null, null)).toBe(true);
    const broken: ApprovalStorage = {
      getItem: () => {
        throw new Error('x');
      },
      setItem: () => {
        throw new Error('x');
      },
      removeItem: () => {},
    };
    expect(isCreateLocked(U, null, broken)).toBe(true);
    expect((await runCreate(U, pending(), created, broken)).kind).toBe('locked');
    expect(unresolvedCreate(U, broken)).toBeNull();
    // restore a clean state for any test that follows
    await retryUnresolvedCreate(U, created, mem());
  });

  it('the marker belongs to ONE user: another account in the same tab neither sees, retries nor replaces it', async () => {
    const s = mem();
    await runCreate(U, pending('66666666-6666-4666-8666-666666666666'), lost, s);
    expect(isCreateLocked('user-2', get(createLock), s)).toBe(false);
    expect(unresolvedCreate('user-2', s)).toBeNull();
    expect((await retryUnresolvedCreate('user-2', created, s)).kind).toBe('nothing');
    // user 2 can create on their own, without touching user 1's marker
    expect((await runCreate('user-2', pending(), created, s)).kind).toBe('created');
    expect(unresolvedCreate(U, s)?.req.clientRequestId).toBe('66666666-6666-4666-8666-666666666666');
    // and user 1 is still locked and can retry theirs
    syncCreateLock(U, s);
    expect(isCreateLocked(U, get(createLock), s)).toBe(true);
    expect((await retryUnresolvedCreate(U, created, s)).kind).toBe('created');
  });

  it('a conflict (the key belongs to a committed withdrawal) and a flag-off refusal never clear the marker', async () => {
    const s = mem();
    await runCreate(U, pending(), lost, s);
    expect((await retryUnresolvedCreate(U, async () => ({ kind: 'conflict', withdrawalId: 'w1' }), s)).kind).toBe(
      'conflict',
    );
    expect(isCreateLocked(U, get(createLock), s)).toBe(true);
    expect(unresolvedCreate(U, s)).not.toBeNull();
    expect((await retryUnresolvedCreate(U, lost, s)).kind).toBe('ambiguous');
    expect(unresolvedCreate(U, s)).not.toBeNull();
    expect((await retryUnresolvedCreate(U, created, s)).kind).toBe('created');
  });

  it('a page that loads with the stored marker of the same user starts locked', () => {
    const s = mem();
    s.setItem(
      'withdrawal-create-unresolved:user-1',
      JSON.stringify({ req: { picks: [], quoteHash: 'h', clientRequestId: 'k' }, totalGross: 1, startedAt: 'x' }),
    );
    syncCreateLock(U, s);
    expect(get(createLock)).toBe('unknown');
  });

  it('client request ids are UUID-shaped and unique', () => {
    const a = newClientRequestId();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(newClientRequestId()).not.toBe(a);
  });
});
