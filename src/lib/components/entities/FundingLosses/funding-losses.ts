import type { FundingLossRes } from '$lib/api/core/data-contracts';

/**
 * Funding losses (zinc #109): refunds and disputes on deposits that zinc did not make, recorded from the
 * payment gateway's webhooks. While one is unresolved and `freezes`, the wallet behind it cannot withdraw (and
 * its card money is quarantined). An admin resolves it once the loss was handled — resolving moves no money.
 * Pure helpers, free of Svelte so they are unit-testable.
 */

/** zinc's cap on the resolution note (1-4096 characters after trimming). */
export const RESOLVE_NOTE_MAX = 4096;

export type ResolveNoteError = 'required' | 'tooLong';

export function validateResolveNote(note: string | null | undefined): ResolveNoteError | null {
  const v = (note ?? '').trim();
  if (v.length === 0) return 'required';
  if (v.length > RESOLVE_NOTE_MAX) return 'tooLong';
  return null;
}

const KINDS = ['refund', 'dispute'];

const str = (v: unknown): v is string => typeof v === 'string';
const nullableStr = (v: unknown): boolean => v == null || typeof v === 'string';
const date = (v: unknown): boolean => str(v) && Number.isFinite(Date.parse(v));
const nullableDate = (v: unknown): boolean => v == null || date(v);

function validLoss(x: unknown): x is FundingLossRes {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return false;
  const l = x as Record<string, unknown>;
  return (
    str(l.id) &&
    l.id !== '' &&
    str(l.kind) &&
    KINDS.includes(l.kind) &&
    str(l.gatewayObjectId) &&
    str(l.paymentIntentId) &&
    nullableStr(l.walletId) &&
    nullableStr(l.paymentId) &&
    typeof l.amount === 'number' &&
    Number.isFinite(l.amount) &&
    str(l.currency) &&
    str(l.status) &&
    str(l.lastEventName) &&
    date(l.firstSeenAt) &&
    date(l.lastSeenAt) &&
    typeof l.freezes === 'boolean' &&
    typeof l.active === 'boolean' &&
    nullableDate(l.resolvedAt) &&
    nullableStr(l.resolvedBy) &&
    nullableStr(l.resolutionNote)
  );
}

/** A valid list of funding losses, or null (a partial or unexpected body is never rendered as "all clear"). */
export function parseFundingLosses(value: unknown): FundingLossRes[] | null {
  if (!Array.isArray(value) || !value.every(validLoss)) return null;
  if (new Set(value.map(l => l.id)).size !== value.length) return null;
  return value;
}

/** Can an admin still resolve this loss? Only an unresolved one (a resolved row is history). */
export const canResolveLoss = (l: Pick<FundingLossRes, 'resolvedAt'>): boolean => l.resolvedAt == null;

/** Is this loss freezing its wallet right now? (zinc's own `active` flag: freezes && unresolved) */
export const isFreezing = (l: Pick<FundingLossRes, 'active'>): boolean => l.active === true;

/** Newest activity first; frozen ones before the rest. */
export function sortLosses(losses: readonly FundingLossRes[]): FundingLossRes[] {
  return [...losses].sort(
    (a, b) => Number(isFreezing(b)) - Number(isFreezing(a)) || Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt),
  );
}

/** The i18n key of a loss kind ("refund" / "dispute"). */
export const kindKey = (kind: string): string => `fundingLosses.kind.${KINDS.includes(kind) ? kind : 'unknown'}`;
