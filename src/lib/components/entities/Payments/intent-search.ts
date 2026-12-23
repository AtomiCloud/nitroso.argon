import type { PaymentPrincipalRes, PaymentRes, UserPrincipalRes } from '$lib/api/core/data-contracts';
import type { ProblemDetails } from '../../../../errors/problem_details';

// Admin "find a top-up by Airwallex intent id" (/payments/search). Read only.
// zinc GET Payment/reference/{reference} answers an exact id; GET Payment?Reference= is a
// contains-search (ILIKE %ref%), so a part of an id lists every match.

export const MAX_REF_LENGTH = 100;
export const LIST_LIMIT = 20;

// an Airwallex id is letters, digits, "_" and "-" (int_hkdm...); nothing else can be one
const REF_CHARS = /^[A-Za-z0-9_-]+$/;

export type RefParse = { kind: 'empty' } | { kind: 'bad'; why: 'long' | 'chars' } | { kind: 'ok'; ref: string };

export function parseRef(raw: string | null | undefined): RefParse {
  const ref = (raw ?? '').trim();
  if (ref === '') return { kind: 'empty' };
  if (ref.length > MAX_REF_LENGTH) return { kind: 'bad', why: 'long' };
  if (!REF_CHARS.test(ref)) return { kind: 'bad', why: 'chars' };
  return { kind: 'ok', ref };
}

export function searchHref(ref: string): string {
  const p = parseRef(ref);
  return p.kind === 'ok' ? `/payments/search?ref=${encodeURIComponent(p.ref)}` : '/payments/search';
}

export type Customer = UserPrincipalRes | null;

export type SearchResult =
  | { kind: 'idle' }
  | { kind: 'bad'; why: 'long' | 'chars' }
  | { kind: 'found'; ref: string; payment: PaymentRes; customer: Customer; customerFailed: boolean }
  | { kind: 'list'; ref: string; matches: PaymentPrincipalRes[]; more: boolean }
  | { kind: 'notFound'; ref: string }
  | { kind: 'error'; ref: string; problem: ProblemDetails };

export type Settled<T> = ['ok', T] | ['err', ProblemDetails];

// the three read-only calls the page needs, so tests can fake them
export interface IntentSearchDeps {
  byReference: (ref: string) => Promise<Settled<PaymentRes>>;
  search: (ref: string, limit: number) => Promise<Settled<PaymentPrincipalRes[]>>;
  // the exact user route (GET User/{id}), never a contains-search, so it cannot show another customer
  user: (id: string) => Promise<Settled<UserPrincipalRes | null>>;
}

export async function runIntentSearch(raw: string | null | undefined, deps: IntentSearchDeps): Promise<SearchResult> {
  const p = parseRef(raw);
  if (p.kind === 'empty') return { kind: 'idle' };
  if (p.kind === 'bad') return { kind: 'bad', why: p.why };
  const ref = p.ref;

  const exact = await deps.byReference(ref);
  if (exact[0] === 'ok') {
    const payment = exact[1];
    const userId = payment.wallet?.userId ?? null;
    let customer: Customer = null;
    let customerFailed = false;
    if (userId) {
      const u = await deps.user(userId);
      if (u[0] === 'ok' && u[1] && u[1].id === userId) customer = u[1];
      else customerFailed = true;
    } else customerFailed = true;
    return { kind: 'found', ref, payment, customer, customerFailed };
  }
  if (exact[1].status !== 404) return { kind: 'error', ref, problem: exact[1] };

  // not an exact id: it may be a part of one
  const part = await deps.search(ref, LIST_LIMIT);
  if (part[0] === 'err') return { kind: 'error', ref, problem: part[1] };
  const matches = part[1] ?? [];
  if (matches.length === 0) return { kind: 'notFound', ref };
  return { kind: 'list', ref, matches, more: matches.length >= LIST_LIMIT };
}

/** SUCCEEDED = money taken; CANCELLED / EXPIRED / FAILED = dead; anything else is still in flight. */
export type StatusKind = 'paid' | 'dead' | 'pending' | 'unknown';

export function statusKind(status: string | null | undefined): StatusKind {
  const s = (status ?? '').toUpperCase();
  if (s === '') return 'unknown';
  if (s === 'SUCCEEDED') return 'paid';
  if (s === 'CANCELLED' || s === 'EXPIRED' || s === 'FAILED') return 'dead';
  return 'pending';
}

/** Did the money reach the wallet? Only when zinc returned a wallet transaction for this payment. */
export function reachedWallet(payment: Pick<PaymentRes, 'transaction'> | null | undefined): boolean {
  return !!payment?.transaction?.id;
}

/** When zinc first saw SUCCEEDED (its status history), or null. Never guessed from other fields. */
export function paidAt(statuses: Record<string, string> | null | undefined): string | null {
  if (!statuses) return null;
  const key = Object.keys(statuses).find(k => k.toUpperCase() === 'SUCCEEDED');
  return key ? (statuses[key] ?? null) : null;
}

/**
 * Owner-only money (!A174). zinc v1.114.0 still sends capturedAmount to plain admins on these routes, so the caller
 * must pass isOwner; a plain admin never sees it. Shown only when a number is there, never computed.
 */
export function capturedOf(p: { capturedAmount?: number | null }, isOwner: boolean): number | null {
  return isOwner && typeof p.capturedAmount === 'number' ? p.capturedAmount : null;
}

/** How the customer paid, only from fields the API returned. */
export function methodLabel(
  t: { paymentMethod?: string | null; cardBrand?: string | null; cardLast4?: string | null } | null | undefined,
): string | null {
  if (!t) return null;
  const method = (t.paymentMethod ?? '').trim();
  const brand = (t.cardBrand ?? '').trim();
  const last4 = (t.cardLast4 ?? '').trim();
  const card = [brand, last4 ? `•••• ${last4}` : ''].filter(Boolean).join(' ');
  const parts = [method, card].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}
