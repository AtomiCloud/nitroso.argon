import { get, readonly, writable } from 'svelte/store';
import type { ApprovalStorage } from '../approval';

/**
 * Ambiguous-response locking for per-leg admin actions (Switch to PayNow,
 * Mark paid, Re-sync), the same rule 393 applies to Approve: if a request may
 * have moved money but its answer was lost, the leg stays locked until a fresh
 * GET of the withdrawal has been read. In-memory state drives rendering;
 * sessionStorage keeps an unresolved attempt across reloads. No storage → locked.
 */
export type LegLock = 'busy' | 'unknown' | 'resolving';

const states = writable<Readonly<Record<string, LegLock>>>({});
export const legLocks = readonly(states);

/** ONE lock per withdrawal leg, shared by every action on it: Switch and Mark paid exclude each other. */
export const legLockKey = (withdrawalId: string, legId: string): string => `${withdrawalId}:${legId}`;

const storageKey = (key: string) => `withdrawal-leg-unresolved:${key}`;

function sessionStorageOrNull(): ApprovalStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export type LegCallOutcome =
  | { kind: 'ok' }
  /** the server definitively refused (recognised 4xx): nothing happened */
  | { kind: 'rejected' }
  /** unknown whether it happened (network error, 5xx, unparseable) */
  | { kind: 'ambiguous' };

export type LegRunResult = 'done' | 'rejected' | 'locked' | 'unknown';

/** Is this action locked right now? Anything unresolved, or unreadable storage, is locked. */
export function isLegLocked(
  key: string,
  current: Readonly<Record<string, LegLock>> = get(states),
  storage: ApprovalStorage | null = sessionStorageOrNull(),
): boolean {
  if (current[key]) return true;
  try {
    if (!storage) return true;
    return storage.getItem(storageKey(key)) !== null;
  } catch {
    return true;
  }
}

const setState = (key: string, v: LegLock | null) =>
  states.update(cur => {
    const next = { ...cur };
    if (v) next[key] = v;
    else delete next[key];
    return next;
  });

export class LegActionGuard {
  constructor(private readonly storage: ApprovalStorage | null = sessionStorageOrNull()) {}

  /**
   * Run one leg action under the lock. `reload` must GET the withdrawal and
   * throw/return false when the fresh data could not be read and validated.
   * ok/ambiguous → a successful reload is required before the lock lifts.
   */
  async run(
    key: string,
    call: () => Promise<LegCallOutcome>,
    reload: () => Promise<boolean>,
    /** a short signature of the leg BEFORE the action, kept with the lock; with `changed` it is the proof an outcome needs */
    before?: string,
    changed?: (before: string) => boolean,
  ): Promise<LegRunResult> {
    if (isLegLocked(key, get(states), this.storage)) return 'locked';
    try {
      if (!this.storage) throw new Error('storage unavailable');
      this.storage.setItem(storageKey(key), before || '1');
    } catch {
      setState(key, 'unknown');
      return 'locked';
    }
    setState(key, 'busy');
    let outcome: LegCallOutcome;
    try {
      outcome = await call();
    } catch {
      outcome = { kind: 'ambiguous' };
    }
    if (outcome.kind === 'rejected') {
      this.clear(key);
      return 'rejected';
    }
    // the call has returned: from here the lock is 'unknown' until a fresh read lifts it
    setState(key, 'unknown');
    return (await this.resolve(key, reload, changed)) ? (outcome.kind === 'ok' ? 'done' : 'unknown') : 'unknown';
  }

  /**
   * Read fresh state; only a successful read lifts an UNRESOLVED lock. An action
   * that is still running ('busy') is never resolved from here. Returns whether it did.
   */
  async resolve(key: string, reload: () => Promise<boolean>, changed?: (before: string) => boolean): Promise<boolean> {
    // only ONE recovery read at a time, and never over a running action: whoever holds the lock owns it
    const current = get(states)[key];
    if (current === 'busy' || current === 'resolving') return false;
    setState(key, 'resolving');
    let fresh = false;
    try {
      fresh = await reload();
    } catch {
      fresh = false;
    }
    if (fresh) {
      // an unchanged read proves nothing: the request may still be completing, and a manual payment
      // could be sent twice. Only a leg that visibly moved (or an explicit manual release) lifts the lock.
      let before: string | null = null;
      try {
        before = this.storage?.getItem(storageKey(key)) ?? null;
      } catch {
        before = null;
      }
      if (changed && (before === null || !changed(before))) {
        setState(key, 'unknown');
        return false;
      }
      this.clear(key);
      return true;
    }
    setState(key, 'unknown');
    return false;
  }

  private clear(key: string) {
    try {
      this.storage?.removeItem(storageKey(key));
    } catch {
      // keep the in-memory lock cleared only when storage agrees
      setState(key, 'unknown');
      return;
    }
    setState(key, null);
  }
}

/** Explicit, human-confirmed release of an unresolved leg lock (never of a running one). */
export function releaseLegLock(key: string, storage: ApprovalStorage | null = sessionStorageOrNull()): boolean {
  if (get(states)[key] === 'busy' || get(states)[key] === 'resolving') return false;
  try {
    storage?.removeItem(storageKey(key));
  } catch {
    return false;
  }
  setState(key, null);
  return true;
}
