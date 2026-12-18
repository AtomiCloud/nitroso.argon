import { get, readonly, writable } from 'svelte/store';
import type { ApprovalStorage } from '../approval';
import type { CreateOutcome } from './quote';

/**
 * Create-withdrawal lock. A create that is in flight, or whose answer was lost,
 * may already have reserved the customer's money, so no second create may start
 * until the first is settled. The lock lives OUTSIDE the dialog (closing and
 * reopening it changes nothing) and an unresolved attempt survives reloads in
 * sessionStorage. Without usable storage nothing may be created (fail closed).
 *
 *  - created / definitively refused → unlocked.
 *  - lost response (network, 5xx, unrecognised) → stays locked until the
 *    customer confirms they have checked their withdrawals list.
 */
export type CreateLockState = 'busy' | 'unknown' | null;

const state = writable<CreateLockState>(null);
export const createLock = readonly(state);

const KEY = 'withdrawal-create-unresolved';

function sessionStorageOrNull(): ApprovalStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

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
): Promise<CreateRunResult> {
  if (isCreateLocked(get(state), storage)) return { kind: 'locked' };
  try {
    if (!storage) throw new Error('storage unavailable');
    storage.setItem(KEY, '1');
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

/** The customer confirms they checked their withdrawals list: lift an unresolved (not a running) lock. */
export function acknowledgeUnresolvedCreate(storage: ApprovalStorage | null = sessionStorageOrNull()): boolean {
  if (get(state) === 'busy') return false;
  try {
    storage?.removeItem(KEY);
  } catch {
    return false;
  }
  if (!storage) return false;
  state.set(null);
  return true;
}
