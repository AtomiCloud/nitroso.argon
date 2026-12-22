// Pure helpers for the owner "Cash float" page.

import type { CashFloatRes, CashFloatTotalsRes } from '$lib/api/core/data-contracts';

export type PartKey = 'usable' | 'withdrawReserve' | 'bookingReserve';

export const PARTS: PartKey[] = ['usable', 'withdrawReserve', 'bookingReserve'];

/** Money parts of a wallet or of a group; the per-part wallet counts exist on a group only. */
export type PartSource = Pick<CashFloatTotalsRes, 'usable' | 'withdrawReserve' | 'bookingReserve'> &
  Partial<Pick<CashFloatTotalsRes, 'usableWallets' | 'withdrawingWallets' | 'inBookingsWallets'>>;

/**
 * The three parts of a total, in display order, with their i18n label keys and, for a group, how many
 * wallets hold a non-zero amount in that part (undefined for a single wallet).
 */
export function partRows(t: PartSource): { key: PartKey; label: string; amount: number; wallets?: number }[] {
  return [
    { key: 'usable', label: 'cashFloat.usable', amount: t.usable, wallets: t.usableWallets },
    {
      key: 'withdrawReserve',
      label: 'cashFloat.withdrawReserve',
      amount: t.withdrawReserve,
      wallets: t.withdrawingWallets,
    },
    {
      key: 'bookingReserve',
      label: 'cashFloat.bookingReserve',
      amount: t.bookingReserve,
      wallets: t.inBookingsWallets,
    },
  ];
}

export type CoverState =
  | { kind: 'unavailable' }
  | { kind: 'covers'; margin: number; available: number; owed: number }
  | { kind: 'short'; shortBy: number; available: number; owed: number };

/** What the "covers?" line says: unknown (gateway unreadable / no SGD), covered, or short by an amount. */
export function coverState(o: Pick<CashFloatRes, 'cover'>): CoverState {
  const c = o.cover;
  if (c == null) return { kind: 'unavailable' };
  return c.covers
    ? { kind: 'covers', margin: c.margin, available: c.airwallexAvailable, owed: c.owed }
    : { kind: 'short', shortBy: -c.margin, available: c.airwallexAvailable, owed: c.owed };
}

// zinc's cash_float_* refusal codes → i18n keys
const CODE_KEYS: Record<string, string> = {
  cash_float_user_not_found: 'cashFloat.errors.userNotFound',
  cash_float_already_excluded: 'cashFloat.errors.alreadyExcluded',
  cash_float_not_excluded: 'cashFloat.errors.notExcluded',
  cash_float_note_required: 'cashFloat.errors.noteRequired',
  cash_float_actor_not_owner: 'cashFloat.errors.actorNotOwner',
};

/** The refusal code on a failed call (data.code, or the last segment of the problem type). */
export function cashFloatCode(e: any): string | undefined {
  const code = e?.data?.code;
  if (typeof code === 'string' && code !== '') return code;
  const last = typeof e?.type === 'string' ? e.type.split('/').pop() : undefined;
  return last && /^cash_float_[a-z_]+$/.test(last) ? last : undefined;
}

export function cashFloatErrorKey(code: string | undefined): string | undefined {
  return code == null ? undefined : CODE_KEYS[code];
}

/** A wallet shown on the list: the name when zinc knows it, else the user id. */
export function exclusionLabel(e: { username?: string | null; userId: string }): string {
  return e.username ? `@${e.username}` : e.userId;
}

/** Whether the add form can be sent (an identifier and a note are both required). */
export function canAddExclusion(identifier: string, note: string): boolean {
  return identifier.trim() !== '' && note.trim() !== '';
}

/**
 * A request counter: `next()` starts a request and returns its ticket, `isCurrent(ticket)` is true only for the
 * newest one. `supersede()` invalidates every ticket handed out so far (a dialog was cancelled) without starting
 * a request. Used to drop a slow older answer (reloads) and to keep a cancelled add/remove from touching the next dialog.
 */
export function createSequencer() {
  let n = 0;
  return {
    next: () => ++n,
    supersede: () => {
      n++;
    },
    isCurrent: (ticket: number) => ticket === n,
  };
}
