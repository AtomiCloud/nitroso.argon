import type { CreatePiecesWithdrawalReq, WithdrawalPickReq, WithdrawalQuoteRes } from '$lib/api/core/data-contracts';
import { readable, writable, type Readable } from 'svelte/store';
import { cardLabel, payNowReasonKey } from './badges';
import { isDefinitiveRejection, problemCode, quoteFromProblem, type ProblemLike } from './problem';
import { picksKey } from './selection';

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

export interface QuoteController {
  state: Readable<QuoteState>;
  /** The picks changed. Empty picks reset to idle; otherwise a quote is requested after the debounce. */
  update(picks: readonly WithdrawalPickReq[]): void;
  /** Re-request now for the last picks (e.g. after expiry, or Retry). */
  refresh(): void;
  /** Use a quote the server handed back (409 quote_changed) for exactly these picks. */
  adopt(picks: readonly WithdrawalPickReq[], quote: WithdrawalQuoteRes): void;
  destroy(): void;
}

export function createQuoteController(opts: {
  request: (picks: WithdrawalPickReq[]) => Promise<QuoteOutcome>;
  delayMs?: number;
}): QuoteController {
  const delay = opts.delayMs ?? 400;
  const store = writable<QuoteState>(IDLE);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
  let current: WithdrawalPickReq[] = [];
  let destroyed = false;

  const clear = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };

  async function run(picks: WithdrawalPickReq[], gen: number) {
    const key = picksKey(picks);
    let outcome: QuoteOutcome;
    try {
      outcome = await opts.request(picks);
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

  function schedule(picks: WithdrawalPickReq[], immediate: boolean) {
    clear();
    const gen = ++generation;
    current = [...picks];
    if (picks.length === 0) {
      store.set(IDLE);
      return;
    }
    // never keep showing an old quote as if it priced the new picks
    store.set({ status: 'loading', quote: null, picksKey: picksKey(picks), problem: null });
    const fire = () => {
      timer = undefined;
      void run(current, gen);
    };
    if (immediate) fire();
    else timer = setTimeout(fire, delay);
  }

  return {
    state: { subscribe: store.subscribe },
    update: picks => schedule([...picks], false),
    refresh: () => schedule(current, true),
    adopt(picks, quote) {
      clear();
      generation++;
      current = [...picks];
      store.set({ status: 'ready', quote, picksKey: picksKey(picks), problem: null });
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

export function classifyCreateError(e: ProblemLike, picks?: readonly WithdrawalPickReq[]): CreateOutcome {
  const fresh = quoteFromProblem(e, picks);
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
