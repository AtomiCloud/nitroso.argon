import { get, readonly, writable } from 'svelte/store';
import type { CreatePiecesWithdrawalReq } from '$lib/api/core/data-contracts';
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
 * once. Without usable storage nothing may be created (fail closed).
 */
export type CreateLockState = 'busy' | 'unknown' | 'resolving' | null;

const KEY = 'withdrawal-create-unresolved';

/** The attempt kept while its outcome is unknown. */
export interface PendingCreate {
  req: CreatePiecesWithdrawalReq;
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

/** The stored unresolved attempt, if any. A marker that cannot be read counts as locked but not retryable. */
export function unresolvedCreate(storage: ApprovalStorage | null = sessionStorageOrNull()): PendingCreate | null {
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as PendingCreate;
    return p?.req?.clientRequestId && p.req.quoteHash && Number.isFinite(p.totalGross) ? p : null;
  } catch {
    return null;
  }
}

// a page that loads with an unresolved attempt in storage starts locked, visibly
function initialState(): CreateLockState {
  try {
    return sessionStorageOrNull()?.getItem(KEY) != null ? 'unknown' : null;
  } catch {
    return 'unknown';
  }
}

const state = writable<CreateLockState>(initialState());
export const createLock = readonly(state);

export function isCreateLocked(
  current: CreateLockState = get(state),
  storage: ApprovalStorage | null = sessionStorageOrNull(),
): boolean {
  if (current) return true;
  try {
    if (!storage) return true;
    return storage.getItem(KEY) !== null;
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

function settle(outcome: CreateOutcome, storage: ApprovalStorage | null): void {
  if (outcome.kind === 'ambiguous') {
    state.set('unknown');
    return;
  }
  // created, or the server definitively said no (or sent a fresh quote): nothing is pending
  try {
    storage?.removeItem(KEY);
    state.set(storage ? null : 'unknown');
  } catch {
    state.set('unknown');
  }
}

/** Run one create under the lock. \`send\` performs the request and classifies its outcome. */
export async function runCreate(
  pending: Omit<PendingCreate, 'startedAt'>,
  send: (req: CreatePiecesWithdrawalReq) => Promise<CreateOutcome>,
  storage: ApprovalStorage | null = sessionStorageOrNull(),
  now: () => Date = () => new Date(),
): Promise<CreateRunResult> {
  if (isCreateLocked(get(state), storage)) return { kind: 'locked' };
  try {
    if (!storage) throw new Error('storage unavailable');
    storage.setItem(KEY, JSON.stringify({ ...pending, startedAt: now().toISOString() } satisfies PendingCreate));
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
  settle(outcome, storage);
  return outcome;
}

/**
 * Re-send the unresolved attempt with the SAME key and body. The server returns the
 * original withdrawal if it was created (no second reserve) or handles it once; either
 * way the outcome is then known. Never touches a running create or another retry.
 */
export async function retryUnresolvedCreate(
  send: (req: CreatePiecesWithdrawalReq, pending: PendingCreate) => Promise<CreateOutcome>,
  storage: ApprovalStorage | null = sessionStorageOrNull(),
): Promise<CreateRunResult | { kind: 'nothing' }> {
  const current = get(state);
  if (current === 'busy' || current === 'resolving') return { kind: 'locked' };
  const pending = unresolvedCreate(storage);
  if (!pending) return { kind: 'nothing' };
  state.set('resolving');
  let outcome: CreateOutcome;
  try {
    outcome = await send(pending.req, pending);
  } catch {
    outcome = { kind: 'ambiguous', problem: { status: 0 } };
  }
  settle(outcome, storage);
  return outcome;
}

/** TEST ONLY: forget the in-memory lock state (the module-level store outlives a test). */
export const resetCreateLockForTests = (): void => state.set(null);
