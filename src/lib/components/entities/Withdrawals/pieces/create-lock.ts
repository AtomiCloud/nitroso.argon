import { get, readonly, writable } from 'svelte/store';
import type { CreatePiecesWithdrawalReq, CreateSourceWithdrawalReq } from '$lib/api/core/data-contracts';
import type { ApprovalStorage } from '../approval';
import type { CreateOutcome } from './quote';

/**
 * Create-withdrawal lock + safe retry (contract v1.11: create is idempotent on
 * `clientRequestId`). A create that is in flight, or whose answer was lost, may
 * already have reserved the customer's money, so no DIFFERENT create may start
 * until it is settled. The lock lives OUTSIDE the dialog (closing and reopening it
 * changes nothing) and an unresolved attempt survives reloads in sessionStorage
 * together with its exact request, so it can be RETRIED with the same key: the
 * server answers with the original withdrawal (no second reserve) or processes it
 * once. The marker belongs to ONE signed-in user (its storage key carries the user
 * id): another account in the same tab neither sees, retries nor replaces it.
 * Without usable storage nothing may be created (fail closed).
 *
 * Only a created withdrawal, or a refusal that PROVES nothing was reserved, clears
 * the marker. A lost answer, `idempotency_conflict` (the key belongs to a committed
 * withdrawal) and `pieces_not_enabled` (says nothing about an earlier attempt) do not.
 */
export type CreateLockState = 'busy' | 'unknown' | 'resolving' | null;

const KEY_PREFIX = 'withdrawal-create-unresolved';
const keyFor = (owner: string): string => `${KEY_PREFIX}:${owner}`;

/** A create body: v1 picks, or (contract v2.0) one source + amount. */
export type CreateReq = CreatePiecesWithdrawalReq | CreateSourceWithdrawalReq;

/** Is this a v2.0 single-source create body? */
export const isSourceCreateReq = (req: CreateReq): req is CreateSourceWithdrawalReq =>
  typeof (req as { source?: unknown }).source === 'string';

/** The attempt kept while its outcome is unknown. */
export interface PendingCreate {
  req: CreateReq;
  /** what the quote promised; used to check the answer */
  totalGross: number;
  startedAt: string;
}

function sessionStorageOrNull(): ApprovalStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** The stored unresolved attempt of this user, if any (a marker that cannot be read is not retryable). */
export function unresolvedCreate(
  owner: string,
  storage: ApprovalStorage | null = sessionStorageOrNull(),
): PendingCreate | null {
  try {
    const raw = storage?.getItem(keyFor(owner));
    if (!raw) return null;
    const p = JSON.parse(raw) as PendingCreate;
    const req = p?.req as Partial<CreatePiecesWithdrawalReq & CreateSourceWithdrawalReq> | undefined;
    const body =
      Array.isArray(req?.picks) ||
      (typeof req?.source === 'string' && req.source !== '' && Number.isFinite(req.amount));
    return req?.clientRequestId && req.quoteHash && body && Number.isFinite(p.totalGross) ? p : null;
  } catch {
    return null;
  }
}

let currentOwner: string | null = null;
const state = writable<CreateLockState>(null);
export const createLock = readonly(state);

/**
 * Point the in-memory lock at this user: starts locked, visibly, if their marker is in
 * storage (e.g. after a reload); a different user's in-memory state never carries over.
 */
export function syncCreateLock(owner: string, storage: ApprovalStorage | null = sessionStorageOrNull()): void {
  if (currentOwner === owner && get(state) !== null) return;
  currentOwner = owner;
  try {
    state.set(storage?.getItem(keyFor(owner)) != null ? 'unknown' : null);
  } catch {
    state.set('unknown');
  }
}

export function isCreateLocked(
  owner: string,
  current: CreateLockState = get(state),
  storage: ApprovalStorage | null = sessionStorageOrNull(),
): boolean {
  if (current && currentOwner === owner) return true;
  try {
    if (!storage) return true;
    return storage.getItem(keyFor(owner)) !== null;
  } catch {
    return true;
  }
}

export type CreateRunResult = CreateOutcome | { kind: 'locked' };

/** A fresh idempotency key for one user-initiated create. */
export const newClientRequestId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

function settle(owner: string, outcome: CreateOutcome, storage: ApprovalStorage | null): void {
  if (outcome.kind === 'ambiguous' || outcome.kind === 'conflict') {
    state.set('unknown');
    return;
  }
  // created, or the server definitively said no (or sent a fresh quote): nothing is pending
  try {
    storage?.removeItem(keyFor(owner));
    state.set(storage ? null : 'unknown');
  } catch {
    state.set('unknown');
  }
}

/** Run one create under the lock. `send` performs the request and classifies its outcome. */
export async function runCreate(
  owner: string,
  pending: Omit<PendingCreate, 'startedAt'>,
  send: (req: CreateReq) => Promise<CreateOutcome>,
  storage: ApprovalStorage | null = sessionStorageOrNull(),
  now: () => Date = () => new Date(),
): Promise<CreateRunResult> {
  syncCreateLock(owner, storage);
  if (isCreateLocked(owner, get(state), storage)) return { kind: 'locked' };
  try {
    if (!storage) throw new Error('storage unavailable');
    storage.setItem(
      keyFor(owner),
      JSON.stringify({ ...pending, startedAt: now().toISOString() } satisfies PendingCreate),
    );
  } catch {
    state.set('unknown');
    return { kind: 'locked' };
  }
  state.set('busy');
  let outcome: CreateOutcome;
  try {
    outcome = await send(pending.req);
  } catch {
    outcome = { kind: 'ambiguous', problem: { status: 0 } };
  }
  settle(owner, outcome, storage);
  return outcome;
}

/**
 * Re-send this user's unresolved attempt with the SAME key and body. The server returns the
 * original withdrawal if it was created (no second reserve) or handles it once. Never touches
 * a running create or another retry.
 */
export async function retryUnresolvedCreate(
  owner: string,
  send: (req: CreateReq, pending: PendingCreate) => Promise<CreateOutcome>,
  storage: ApprovalStorage | null = sessionStorageOrNull(),
): Promise<CreateRunResult | { kind: 'nothing' }> {
  syncCreateLock(owner, storage);
  const current = get(state);
  if (current === 'busy' || current === 'resolving') return { kind: 'locked' };
  const pending = unresolvedCreate(owner, storage);
  if (!pending) return { kind: 'nothing' };
  state.set('resolving');
  let outcome: CreateOutcome;
  try {
    outcome = await send(pending.req, pending);
  } catch {
    outcome = { kind: 'ambiguous', problem: { status: 0 } };
  }
  settle(owner, outcome, storage);
  return outcome;
}

/** TEST ONLY: forget the in-memory lock state (the module-level store outlives a test). */
export const resetCreateLockForTests = (): void => {
  currentOwner = null;
  state.set(null);
};
