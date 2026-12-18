import { get, readonly, writable } from 'svelte/store';
import type { ApprovalStorage } from '../approval';
import type { CreateOutcome } from './quote';

/**
 * Create-withdrawal lock. A create that is in flight, or whose answer was lost,
 * may already have reserved the customer's money, so no second create may start
 * until the first is settled. The lock lives OUTSIDE the dialog (closing and
 * reopening it changes nothing) and an unresolved attempt survives reloads in
 * sessionStorage (the stored value is when the attempt started). Without usable
 * storage nothing may be created (fail closed).
 *
 *  - created / definitively refused → unlocked.
 *  - lost response (network, 5xx, unreadable 2xx) → stays locked until a fresh
 *    read of the customer's own withdrawals succeeds (see reconcileUnresolvedCreate).
 */
export type CreateLockState = 'busy' | 'unknown' | 'resolving' | null;

const KEY = 'withdrawal-create-unresolved';

function sessionStorageOrNull(): ApprovalStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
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

/** Run one create under the lock. The call classifies its own outcome. */
export async function runCreate(
  call: () => Promise<CreateOutcome>,
  storage: ApprovalStorage | null = sessionStorageOrNull(),
  now: () => Date = () => new Date(),
): Promise<CreateRunResult> {
  if (isCreateLocked(get(state), storage)) return { kind: 'locked' };
  try {
    if (!storage) throw new Error('storage unavailable');
    storage.setItem(KEY, now().toISOString());
  } catch {
    state.set('unknown');
    return { kind: 'locked' };
  }
  state.set('busy');
  let outcome: CreateOutcome;
  try {
    outcome = await call();
  } catch {
    outcome = { kind: 'ambiguous', problem: { status: 0 } };
  }
  if (outcome.kind === 'ambiguous') {
    state.set('unknown');
    return outcome;
  }
  // created, or the server definitively said no (or sent a fresh quote): nothing is pending
  try {
    storage.removeItem(KEY);
    state.set(null);
  } catch {
    state.set('unknown');
  }
  return outcome;
}

export type ReconcileResult = 'created' | 'none' | 'failed' | 'busy';

/**
 * Settle an unresolved create from a FRESH read of the customer's recent
 * withdrawals. Only a successful read lifts the lock: it tells the customer
 * whether a withdrawal appeared since the attempt started, then unlocks (a new
 * quote is needed for any new attempt anyway). A failed read keeps it locked;
 * a running create (or another recovery) is never touched.
 */
export async function reconcileUnresolvedCreate(
  readRecent: () => Promise<{ createAt: string }[] | null>,
  storage: ApprovalStorage | null = sessionStorageOrNull(),
): Promise<ReconcileResult> {
  const current = get(state);
  if (current === 'busy' || current === 'resolving') return 'busy';
  let startedAt = 0;
  try {
    startedAt = Date.parse(storage?.getItem(KEY) ?? '') || 0;
  } catch {
    return 'failed';
  }
  state.set('resolving');
  let recent: { createAt: string }[] | null = null;
  try {
    recent = await readRecent();
  } catch {
    recent = null;
  }
  if (!recent || !Array.isArray(recent)) {
    state.set('unknown');
    return 'failed';
  }
  // clock skew allowance: a withdrawal stamped a little before the attempt may still be it
  const found = recent.some(w => Date.parse(w.createAt) >= startedAt - 5 * 60_000);
  try {
    storage?.removeItem(KEY);
  } catch {
    state.set('unknown');
    return 'failed';
  }
  if (!storage) {
    state.set('unknown');
    return 'failed';
  }
  state.set(null);
  return found ? 'created' : 'none';
}
