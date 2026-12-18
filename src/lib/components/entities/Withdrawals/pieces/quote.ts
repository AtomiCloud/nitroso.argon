import type { CreatePiecesWithdrawalReq, WithdrawalPickReq, WithdrawalQuoteRes } from '$lib/api/core/data-contracts';
import { readable, writable, type Readable } from 'svelte/store';
import { cardLabel, payNowReasonKey } from './badges';
import {
  isDefinitiveRejection,
  problemCode,
  quoteFromProblem,
  quoteFromProblemWith,
  type ProblemLike,
} from './problem';
import { toCents } from './validation';

/** A stable string for "these exact picks": a quote is only valid for the picks it priced. */
export const picksKey = (picks: readonly WithdrawalPickReq[]): string =>
  picks.map(p => `${p.lotId}:${toCents(p.amount)}`).join('|');

/**
 * Everything the quote panel shows. Every number is copied straight from the
 * server's quote: the client does no money math beyond formatting.
 */
export interface QuoteView {
  cardLines: { lotId: string; label: string; gross: number; fee: number; net: number; absorbedByFee: boolean }[];
  payNowLine: {
    gross: number;
    fee: number;
    net: number;
    absorbedByFee: boolean;
    reasonKeys: string[];
  } | null;
  totalGross: number;
  totalFee: number;
  totalNet: number;
  needsPayNowDetails: boolean;
  verified: boolean;
  expiresAt: string;
}

export function quoteView(q: WithdrawalQuoteRes): QuoteView {
  return {
    cardLines: q.cardLegs.map(l => ({
      lotId: l.lotId,
      label: cardLabel(l.card),
      gross: l.gross,
      fee: l.fee,
      net: l.net,
      absorbedByFee: l.absorbedByFee,
    })),
    payNowLine: q.payNowLeg
      ? {
          gross: q.payNowLeg.gross,
          fee: q.payNowLeg.fee,
          net: q.payNowLeg.net,
          absorbedByFee: q.payNowLeg.absorbedByFee,
          reasonKeys: [...new Set(q.payNowLeg.parts.map(p => payNowReasonKey(p.reason)))],
        }
      : null,
    totalGross: q.totalGross,
    totalFee: q.totalFee,
    totalNet: q.totalNet,
    needsPayNowDetails: q.needsPayNowDetails,
    verified: q.verified,
    expiresAt: q.expiresAt,
  };
}

export const quoteExpired = (q: Pick<WithdrawalQuoteRes, 'expiresAt'>, now: Date = new Date()): boolean => {
  const at = Date.parse(q.expiresAt);
  return !Number.isFinite(at) || at <= now.getTime();
};

// ---------------------------------------------------------------------------
// Quote controller: debounced POST /Withdrawal/quote, stale responses ignored.
// ---------------------------------------------------------------------------

export type QuoteOutcome = { kind: 'quote'; quote: WithdrawalQuoteRes } | { kind: 'problem'; problem: ProblemLike };

export type QuoteState =
  | { status: 'idle'; quote: null; picksKey: null; problem: null }
  | { status: 'loading'; quote: WithdrawalQuoteRes | null; picksKey: string; problem: null }
  | { status: 'ready'; quote: WithdrawalQuoteRes; picksKey: string; problem: null }
  | { status: 'error'; quote: null; picksKey: string; problem: ProblemLike };

const IDLE: QuoteState = { status: 'idle', quote: null, picksKey: null, problem: null };

/**
 * `R` is what is priced: the picks of the v1 flow (the default), or one source + amount (v2.0).
 * A null request or empty picks resets to idle. `keyOf` names a request: a quote is only ever
 * shown for the request with the same key.
 */
export interface QuoteController<R = WithdrawalPickReq[]> {
  state: Readable<QuoteState>;
  /** The request changed. Empty resets to idle; otherwise a quote is requested after the debounce. */
  update(req: R | null): void;
  /** Re-request now for the last request (e.g. after expiry, or Retry). */
  refresh(): void;
  /** Use a quote the server handed back (409 quote_changed) for exactly this request. */
  adopt(req: R, quote: WithdrawalQuoteRes): void;
  destroy(): void;
}

const isEmptyRequest = (req: unknown): boolean => req == null || (Array.isArray(req) && req.length === 0);
const copyRequest = <R>(req: R): R => (Array.isArray(req) ? ([...req] as R) : req);

export function createQuoteController<R = WithdrawalPickReq[]>(opts: {
  request: (req: R) => Promise<QuoteOutcome>;
  keyOf?: (req: R) => string;
  delayMs?: number;
}): QuoteController<R> {
  const delay = opts.delayMs ?? 400;
  const keyOf = opts.keyOf ?? ((req: R) => picksKey(req as unknown as WithdrawalPickReq[]));
  const store = writable<QuoteState>(IDLE);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
  let current: R | null = null;
  let destroyed = false;

  const clear = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };

  async function run(req: R, gen: number) {
    const key = keyOf(req);
    let outcome: QuoteOutcome;
    try {
      outcome = await opts.request(req);
    } catch (e) {
      outcome = { kind: 'problem', problem: { detail: e instanceof Error ? e.message : String(e), status: 0 } };
    }
    // a newer update/adopt/destroy happened while this was in flight: drop it
    if (destroyed || gen !== generation) return;
    store.set(
      outcome.kind === 'quote'
        ? { status: 'ready', quote: outcome.quote, picksKey: key, problem: null }
        : { status: 'error', quote: null, picksKey: key, problem: outcome.problem },
    );
  }

  function schedule(req: R | null, immediate: boolean) {
    clear();
    const gen = ++generation;
    current = req == null ? null : copyRequest(req);
    if (current == null || isEmptyRequest(current)) {
      store.set(IDLE);
      return;
    }
    const pending = current;
    // never keep showing an old quote as if it priced the new request
    store.set({ status: 'loading', quote: null, picksKey: keyOf(pending), problem: null });
    const fire = () => {
      timer = undefined;
      void run(pending, gen);
    };
    if (immediate) fire();
    else timer = setTimeout(fire, delay);
  }

  return {
    state: { subscribe: store.subscribe },
    update: req => schedule(req, false),
    refresh: () => schedule(current, true),
    adopt(req, quote) {
      clear();
      generation++;
      current = copyRequest(req);
      store.set({ status: 'ready', quote, picksKey: keyOf(req), problem: null });
    },
    destroy() {
      destroyed = true;
      generation++;
      clear();
    },
  };
}

// ---------------------------------------------------------------------------
// Confirm / create
// ---------------------------------------------------------------------------

export type ConfirmBlocker =
  | 'listingNotReady'
  | 'noPicks'
  | 'pickErrors'
  | 'noQuote'
  | 'quoteLoading'
  | 'quoteStale'
  | 'quoteExpired'
  | 'detailsInvalid'
  | 'submitting'
  | 'locked'
  | 'needsReconfirm';

/**
 * Can Confirm be pressed? The quote must be for exactly the picks on screen,
 * unexpired, PayNow details valid when the quote needs them, and nothing in
 * flight. After a quote_changed the user must acknowledge the new amounts.
 */
export function confirmBlocker(input: {
  /** the pieces listing is freshly loaded and valid (not loading, not failed) */
  listingReady: boolean;
  picksKey: string;
  hasPickErrors: boolean;
  quote: QuoteState;
  detailsValid: boolean;
  submitting: boolean;
  locked: boolean;
  awaitingReconfirm: boolean;
  reconfirmed: boolean;
  now?: Date;
}): ConfirmBlocker | null {
  if (input.locked) return 'locked';
  if (input.submitting) return 'submitting';
  if (!input.listingReady) return 'listingNotReady';
  if (input.picksKey === '') return 'noPicks';
  if (input.hasPickErrors) return 'pickErrors';
  const q = input.quote;
  if (q.status === 'idle' || q.status === 'error') return 'noQuote';
  if (q.status === 'loading') return 'quoteLoading';
  if (q.picksKey !== input.picksKey) return 'quoteStale';
  if (quoteExpired(q.quote, input.now)) return 'quoteExpired';
  if (q.quote.needsPayNowDetails && !input.detailsValid) return 'detailsInvalid';
  if (input.awaitingReconfirm && !input.reconfirmed) return 'needsReconfirm';
  return null;
}

/**
 * What a fresh quote in a 409 quote_changed must match: the picks it was for (v1), or a
 * parser that checks it against the request (v2.0: one source + amount).
 */
export type FreshQuoteCheck = readonly WithdrawalPickReq[] | ((value: unknown) => WithdrawalQuoteRes | null);

export function buildCreateReq(
  picks: readonly WithdrawalPickReq[],
  quote: WithdrawalQuoteRes,
  details: { payNowFullName: string; payNowPhone: string } | null,
  clientRequestId: string,
): CreatePiecesWithdrawalReq {
  const req: CreatePiecesWithdrawalReq = {
    picks: picks.map(p => ({ ...p })),
    quoteHash: quote.quoteHash,
    clientRequestId,
  };
  // details travel only when the quote needs them (required iff needsPayNowDetails)
  if (quote.needsPayNowDetails && details) {
    req.payNowFullName = details.payNowFullName;
    req.payNowPhone = details.payNowPhone;
  }
  return req;
}

export type CreateOutcome =
  | { kind: 'created' }
  | { kind: 'quoteChanged'; quote: WithdrawalQuoteRes }
  /** the quote_changed 409 had no usable fresh quote: re-quote */
  | { kind: 'quoteChangedNoQuote' }
  /**
   * 409 idempotency_conflict: this key already belongs to a committed withdrawal (named in
   * `data.withdrawalId`) whose body differs. Never proof that nothing was reserved.
   */
  | { kind: 'conflict'; withdrawalId: string | null }
  /** the server definitively refused; nothing was reserved */
  | { kind: 'rejected'; problem: ProblemLike }
  /** unknown whether the withdrawal was created (network error, 5xx, ...) */
  | { kind: 'ambiguous'; problem: ProblemLike };

export function classifyCreateError(e: ProblemLike, check?: FreshQuoteCheck): CreateOutcome {
  const fresh = typeof check === 'function' ? quoteFromProblemWith(e, check) : quoteFromProblem(e, check);
  if (fresh) return { kind: 'quoteChanged', quote: fresh };
  if (e.status === 409 && problemCode(e) === 'quote_changed') return { kind: 'quoteChangedNoQuote' };
  if (problemCode(e) === 'idempotency_conflict' && e.status === 409) {
    const id = (e.data as { withdrawalId?: unknown } | null | undefined)?.withdrawalId;
    return { kind: 'conflict', withdrawalId: typeof id === 'string' ? id : null };
  }
  // the flag being off says nothing about whether an EARLIER attempt with this key committed: keep it unresolved
  // wallet_busy (v1.13) also changed nothing, which says nothing about an EARLIER attempt with this key either
  if (problemCode(e) === 'pieces_not_enabled' || problemCode(e) === 'wallet_busy')
    return { kind: 'ambiguous', problem: e };
  if (isDefinitiveRejection(e)) return { kind: 'rejected', problem: e };
  return { kind: 'ambiguous', problem: e };
}
