/**
 * A fake of the zinc withdrawal-pieces API (contract v1), as a `fetch`
 * replacement. TEST / DEV ONLY — never reaches a real server or payment API.
 *
 * It computes quotes with integer cents following the contract's fee rules so
 * the UI can be exercised end-to-end; the real server stays authoritative.
 */
import type {
  CreatePiecesWithdrawalReq,
  WithdrawalFeeSpecRes,
  WithdrawalLegRes,
  WithdrawalPieceRes,
  WithdrawalPiecesRes,
  WithdrawalQuoteCardLegRes,
  WithdrawalQuoteRes,
  WithdrawalRes,
  AdminWalletPiecesRes,
  CreateSourceWithdrawalReq,
  WithdrawalSourceRefRes,
} from '$lib/api/core/data-contracts';
import { roundToEvenCents } from '$lib/api/rounding';
import { PIECES_PROBLEM_STATUS, type PiecesProblemCode } from '$lib/components/entities/Withdrawals/pieces/problem';
import {
  CLASSIC_POOLS,
  NOW,
  SCENARIOS,
  WALLET_ID,
  WITHDRAWALS,
  sampleCardLeg,
  samplePayNowLeg,
  samplePrincipal,
  sampleWithdrawal,
  cardSourceKey,
  isClassicScenario,
  pieceVia,
  sourcesOf,
  type PiecesScenario,
} from './fixtures';

type Json = Record<string, unknown>;

export type MockEndpoint =
  | 'sources'
  | 'pieces'
  | 'quote'
  | 'create'
  | 'details'
  | 'sync'
  | 'approve'
  | 'switch'
  | 'markPaid'
  | 'adminPieces'
  | 'detail';

export interface MockOptions {
  scenario: PiecesScenario;
  /** force one endpoint to answer with this problem code (any status the contract lists) */
  problems?: Partial<Record<MockEndpoint, PiecesProblemCode>>;
  /** the first create answers 409 quote_changed with a fresh quote (balance changed) */
  quoteChangedOnce?: boolean;
  /** called for everything the mock does not own (defaults to a 404) */
  passthrough?: typeof fetch;
  /** recorded calls, for assertions */
  calls?: { method: string; path: string; body: unknown }[];
  /** the signed-in user is an admin (guards admin-only fields) */
  admin?: boolean;
}

const STATUS_FOR: Record<PiecesProblemCode, number> = PIECES_PROBLEM_STATUS;

/** zinc's ordinary problem JSON: the code is the `type` URL's last segment, domain fields live under `data`. */
export function problemBody(code: PiecesProblemCode, data: Json = {}, detail?: string): Json {
  return {
    type: `https://api.example.test/problems/${code}`,
    title: code,
    detail: detail ?? `mock problem: ${code}`,
    status: STATUS_FOR[code],
    traceId: 'mock-trace',
    data,
  };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const cents = (n: number) => Math.round(n * 100);

function withdrawable(p: WithdrawalPieceRes) {
  return cents(p.available) - cents(p.blockedAmount);
}

export interface QuoteInput {
  pieces: readonly WithdrawalPieceRes[];
  feeSpec: WithdrawalFeeSpecRes;
  picks: { lotId: string; amount: number }[];
  verified: boolean;
  salt?: string;
}

/** Mirrors the contract's quote rules (card first within a pick; fee off PayNow first, then newest card). */
export function computeQuote(
  input: QuoteInput,
): { quote: WithdrawalQuoteRes } | { problem: PiecesProblemCode; detail?: string } {
  const seen = new Set<string>();
  const parts: { piece: WithdrawalPieceRes; card: number; payNow: number }[] = [];
  for (const pick of input.picks) {
    const c = cents(pick.amount);
    if (!(c > 0) || Math.abs(pick.amount * 100 - c) > 1e-6 || seen.has(pick.lotId))
      return { problem: 'amount_invalid' };
    seen.add(pick.lotId);
    const piece = input.pieces.find(p => p.id === pick.lotId);
    if (!piece) return { problem: 'piece_not_found' };
    if (c > cents(piece.available)) return { problem: 'amount_exceeds_available', detail: piece.id };
    if (c > withdrawable(piece)) return { problem: 'piece_not_withdrawable' };
    const card = Math.min(c, cents(piece.cardAmount));
    parts.push({ piece, card, payNow: c - card });
  }
  if (parts.length === 0) return { problem: 'amount_invalid' };

  const payGross = parts.reduce((a, p) => a + p.payNow, 0);
  const cardGross = parts.reduce((a, p) => a + p.card, 0);
  const total = payGross + cardGross;
  const spec = input.feeSpec;
  const feeTotal = Math.min(
    cents(roundToEvenCents(spec.flatAmount + (spec.percentage / 100) * (total / 100))),
    spec.cap != null ? cents(spec.cap) : Infinity,
    total,
  );
  let feeLeft = feeTotal;
  // v1.9: a withdrawal the fee eats completely is never quoted or created
  if (total - feeTotal <= 0) return { problem: 'amount_below_fee' };
  const payFee = Math.min(feeLeft, payGross);
  feeLeft -= payFee;

  const cardParts = parts
    .filter(p => p.card > 0)
    .sort(
      (a, b) => Date.parse(b.piece.createdAt) - Date.parse(a.piece.createdAt) || (a.piece.id < b.piece.id ? -1 : 1),
    );
  const fees = new Map<string, number>();
  for (const p of cardParts) {
    const f = Math.min(feeLeft, p.card);
    fees.set(p.piece.id, f);
    feeLeft -= f;
  }
  const cardLegs: WithdrawalQuoteCardLegRes[] = parts
    .filter(p => p.card > 0)
    .map(p => {
      const fee = fees.get(p.piece.id) ?? 0;
      return {
        lotId: p.piece.id,
        card: p.piece.card ?? { brand: 'visa', last4: '0000' },
        pieceCreatedAt: p.piece.createdAt,
        gross: p.card / 100,
        fee: fee / 100,
        net: (p.card - fee) / 100,
        absorbedByFee: p.card - fee === 0,
        verified: p.piece.verified,
      };
    });
  const payNowLeg =
    payGross > 0
      ? {
          gross: payGross / 100,
          fee: payFee / 100,
          net: (payGross - payFee) / 100,
          absorbedByFee: payGross - payFee === 0,
          parts: parts
            .filter(p => p.payNow > 0)
            .map(p => ({
              lotId: p.piece.id,
              amount: p.payNow / 100,
              reason: p.piece.payNowReason ?? 'paynow_deposit',
            })),
        }
      : null;
  const hashSource = `${input.salt ?? ''}|${parts.map(p => `${p.piece.id}:${p.card + p.payNow}`).join(',')}|${feeTotal}`;
  return {
    quote: {
      quoteHash: `mock-${[...hashSource].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7).toString(36)}`,
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      syncedAt: NOW,
      verified: input.verified,
      feeSpec: spec,
      cardLegs,
      payNowLeg,
      totalGross: total / 100,
      totalFee: feeTotal / 100,
      totalNet: (total - feeTotal) / 100,
      needsPayNowDetails: payNowLeg != null && !payNowLeg.absorbedByFee,
    },
  };
}

export interface SourceQuoteInput {
  pieces: readonly WithdrawalPieceRes[];
  feeSpec: WithdrawalFeeSpecRes;
  source: string;
  amount: number;
  verified: boolean;
  salt?: string;
}

/**
 * Contract v2.0: price an amount from ONE source. Inside the source the pieces are taken oldest
 * first; a card source gives one card leg per piece (fee off the newest leg first), PayNow one leg.
 */
export function computeSourceQuote(
  input: SourceQuoteInput,
): { quote: WithdrawalQuoteRes } | { problem: PiecesProblemCode; detail?: string; data?: Json } {
  const want = cents(input.amount);
  if (!(want > 0) || Math.abs(input.amount * 100 - want) > 1e-6) return { problem: 'amount_invalid' };
  const ordered = [...input.pieces].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || (a.id < b.id ? -1 : 1),
  );
  const isPayNow = input.source === 'paynow';
  // zinc #125: source "card" is every card piece together (oldest first, one leg per payment)
  const allCards = input.source === 'card';
  const inSource = ordered.filter(p =>
    isPayNow
      ? p.payNowAmount > 0
      : p.source === 'Card' && p.cardAmount > 0 && (allCards || cardSourceKey(p) === input.source),
  );
  if (!isPayNow && inSource.length === 0) return { problem: 'source_not_found' };
  const part = (p: WithdrawalPieceRes) => cents(isPayNow ? p.payNowAmount : p.cardAmount);
  const available = inSource.reduce((a, p) => a + part(p), 0);
  if (want > available) return { problem: 'amount_exceeds_available', data: { available: available / 100 } };
  let left = want;
  const taken: { piece: WithdrawalPieceRes; amount: number }[] = [];
  for (const p of inSource) {
    if (left === 0) break;
    const a = Math.min(left, part(p));
    taken.push({ piece: p, amount: a });
    left -= a;
  }
  const spec = input.feeSpec;
  const fee = Math.min(
    cents(roundToEvenCents(spec.flatAmount + (spec.percentage / 100) * (want / 100))),
    spec.cap != null ? cents(spec.cap) : Infinity,
    want,
  );
  if (want - fee <= 0) return { problem: 'amount_below_fee' };
  let cardLegs: WithdrawalQuoteCardLegRes[] = [];
  let payNowLeg: WithdrawalQuoteRes['payNowLeg'] = null;
  if (isPayNow) {
    payNowLeg = {
      gross: want / 100,
      fee: fee / 100,
      net: (want - fee) / 100,
      absorbedByFee: false,
      parts: taken.map(t => ({
        lotId: t.piece.id,
        amount: t.amount / 100,
        reason: t.piece.payNowReason ?? 'paynow_deposit',
      })),
    };
  } else {
    const fees = new Map<string, number>();
    let feeLeft = fee;
    for (const t of [...taken].reverse()) {
      const f = Math.min(feeLeft, t.amount);
      fees.set(t.piece.id, f);
      feeLeft -= f;
    }
    cardLegs = taken.map(t => {
      const f = fees.get(t.piece.id) ?? 0;
      return {
        lotId: t.piece.id,
        card: t.piece.card ?? { brand: 'visa', last4: '0000' },
        pieceCreatedAt: t.piece.createdAt,
        gross: t.amount / 100,
        fee: f / 100,
        net: (t.amount - f) / 100,
        absorbedByFee: t.amount - f === 0,
        verified: t.piece.verified,
        via: pieceVia(t.piece),
        refundUntil: t.piece.cardRailUntil ?? null,
        paymentRef: t.piece.id.slice(0, 8).toUpperCase(),
      };
    });
  }
  const hashSource = `${input.salt ?? ''}|${input.source}|${want}|${fee}`;
  return {
    quote: {
      quoteHash: `mock-${[...hashSource].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7).toString(36)}`,
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      syncedAt: NOW,
      verified: input.verified,
      feeSpec: spec,
      cardLegs,
      payNowLeg,
      totalGross: want / 100,
      totalFee: fee / 100,
      totalNet: (want - fee) / 100,
      needsPayNowDetails: payNowLeg != null,
      // zinc echoes the source as WithdrawalSourceRes {key, kind, card}
      source: isPayNow
        ? { key: 'paynow', kind: 'paynow', card: null }
        : allCards
          ? { key: 'card', kind: 'card', card: { brand: null, last4: null } }
          : { key: input.source, kind: 'card', card: cardLegs[0]?.card ?? null },
    },
  };
}

export function createPiecesMockFetch(opts: MockOptions): typeof fetch {
  const withdrawals = new Map<string, WithdrawalRes>(Object.entries(WITHDRAWALS).map(([id, f]) => [id, f()]));
  let changed = opts.quoteChangedOnce === true;
  // after a simulated "balance changed" the new pricing sticks, so the fresh quote is the real one
  let feeBump = 0;
  const spec = (f: WithdrawalFeeSpecRes): WithdrawalFeeSpecRes => ({ ...f, percentage: f.percentage + feeBump });
  let created = 0;
  // create is idempotent on clientRequestId (v1.11)
  const idempotency = new Map<string, { withdrawalId: string; picks: string }>();

  const piecesRes = (): WithdrawalPiecesRes | null =>
    opts.scenario in SCENARIOS ? (SCENARIOS as Record<string, WithdrawalPiecesRes>)[opts.scenario] : null;

  const forced = (e: MockEndpoint): Response | null => {
    const code = opts.problems?.[e];
    return code ? json(STATUS_FOR[code], problemBody(code)) : null;
  };

  const update = (id: string, f: (w: WithdrawalRes) => WithdrawalRes) => {
    const cur = withdrawals.get(id);
    if (!cur) return null;
    const next = f(structuredClone(cur));
    withdrawals.set(id, next);
    return next;
  };

  return async (input, init) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url,
      'http://mock.test',
    );
    const method = (init?.method ?? 'GET').toUpperCase();
    const path = url.pathname.replace(/^\/api\/v\d+(\.\d+)?/, '');
    let body: unknown = null;
    if (typeof init?.body === 'string') {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    } else if (init?.body) body = '[form-data]';
    const classic = isClassicScenario(opts.scenario) ? CLASSIC_POOLS[opts.scenario] : null;
    const own =
      (classic != null &&
        method === 'GET' &&
        (path === '/Withdrawal/settings/current' || /^\/Withdrawal\/refundable\/[^/]+$/.test(path))) ||
      (classic != null && method === 'POST' && /^\/Withdrawal\/[^/]+$/.test(path) && path !== '/Withdrawal/quote') ||
      path === '/Withdrawal/sources' ||
      path === '/Withdrawal/pieces' ||
      path === '/Withdrawal/quote' ||
      (method === 'POST' && path === '/Withdrawal') ||
      /^\/admin\/wallets\/[^/]+\/pieces$/.test(path) ||
      (/^\/Withdrawal\/[^/]+(\/.*)?$/.test(path) && withdrawals.has(path.split('/')[2]));
    if (!own)
      return opts.passthrough
        ? opts.passthrough(input, init)
        : json(404, { title: 'Not Found', status: 404, type: 'about:blank' });
    opts.calls?.push({ method, path, body });

    // classic form (zinc #145): the refundable pool with the PayNow room, the policy, and a create that enforces the room
    if (classic) {
      if (method === 'GET' && path === '/Withdrawal/settings/current')
        return json(200, {
          cardRefundEnabled: true,
          payNowMode: 'FallbackOnly',
          sweepEnabled: false,
          minWithdrawalAmount: 1,
        });
      if (method === 'GET' && path.startsWith('/Withdrawal/refundable/')) return json(200, classic);
      // POST Withdrawal/{userId}: the classic create
      if (method === 'POST' && /^\/Withdrawal\/[^/]+$/.test(path) && path !== '/Withdrawal/quote') {
        const f = forced('create');
        if (f) return f;
        const req = body as { amount: number; method?: string };
        const ceiling = Math.max(classic.payNowRoom ?? 0, classic.refundRejectedByCard ?? 0);
        if (req.method === 'PayNow' && classic.payNowRoom != null && cents(req.amount) > cents(ceiling))
          return json(400, {
            type: 'about:blank',
            title: 'Bad Request',
            status: 400,
            detail: `PayNow can carry up to SGD ${ceiling.toFixed(2)} of this wallet`,
          });
        return json(201, { id: `dddddddd-0000-4000-8000-${String(++created).padStart(12, '0')}` });
      }
    }

    if (method === 'GET' && path === '/Withdrawal/sources') {
      const f = forced('sources');
      if (f) return f;
      if (opts.scenario === 'notEnabled') return json(400, problemBody('pieces_not_enabled'));
      if (opts.scenario === 'notDeployed') return json(404, { type: 'about:blank', title: 'Not Found', status: 404 });
      if (opts.scenario === 'serverError')
        return json(503, { type: 'about:blank', title: 'Service Unavailable', status: 503 });
      const pr = piecesRes();
      return pr
        ? json(200, sourcesOf(pr, { allCards: opts.scenario === 'twoChoices' }))
        : json(400, problemBody('pieces_not_enabled'));
    }
    if (method === 'POST' && path === '/Withdrawal/quote' && typeof (body as Json | null)?.source === 'string') {
      const f = forced('quote');
      if (f) return f;
      const pr = piecesRes();
      if (!pr) return json(400, problemBody('pieces_not_enabled'));
      const b = body as { source: string; amount: number };
      const r = computeSourceQuote({
        pieces: pr.pieces,
        feeSpec: spec(pr.feeSpec),
        source: b.source,
        amount: b.amount,
        verified: pr.verified,
      });
      return 'quote' in r
        ? json(200, r.quote)
        : json(STATUS_FOR[r.problem], problemBody(r.problem, r.data ?? {}, r.detail));
    }
    if (method === 'POST' && path === '/Withdrawal' && typeof (body as Json | null)?.source === 'string') {
      const f = forced('create');
      if (f) return f;
      const pr = piecesRes();
      if (!pr) return json(400, problemBody('pieces_not_enabled'));
      const req = body as CreateSourceWithdrawalReq;
      const fingerprint = `source:${req.source}:${cents(req.amount)}#${req.payNowFullName ?? ''}#${req.payNowPhone ?? ''}`;
      const seen = req.clientRequestId ? idempotency.get(req.clientRequestId) : undefined;
      if (seen) {
        if (seen.picks !== fingerprint)
          return json(409, problemBody('idempotency_conflict', { withdrawalId: seen.withdrawalId }));
        return json(200, withdrawals.get(seen.withdrawalId));
      }
      if (changed) {
        changed = false;
        feeBump = 0.5;
      }
      const isPayNow = req.source === 'paynow';
      if (isPayNow && (!req.payNowFullName || !req.payNowPhone))
        return json(400, problemBody('paynow_details_required'));
      const r = computeSourceQuote({
        pieces: pr.pieces,
        feeSpec: spec(pr.feeSpec),
        source: req.source,
        amount: req.amount,
        verified: pr.verified,
      });
      if (!('quote' in r)) return json(STATUS_FOR[r.problem], problemBody(r.problem, r.data ?? {}, r.detail));
      if (r.quote.quoteHash !== req.quoteHash) return json(409, problemBody('quote_changed', { quote: r.quote }));
      const id = `eeeeeeee-0000-4000-8000-${String(++created).padStart(12, '0')}`;
      const first = r.quote.cardLegs[0];
      const source: WithdrawalSourceRefRes = isPayNow
        ? { key: 'paynow', kind: 'paynow', card: null }
        : req.source === 'card'
          ? { key: 'card', kind: 'card', card: { brand: null, last4: null } }
          : { key: req.source, kind: 'card', card: first?.card ?? null };
      const legs: WithdrawalLegRes[] = isPayNow
        ? [
            samplePayNowLeg({
              payNow: { fullName: req.payNowFullName!, phone: req.payNowPhone! },
              slices: r.quote.payNowLeg!.parts.map(p => ({
                lotId: p.lotId,
                amount: p.amount,
                source: pr.pieces.find(x => x.id === p.lotId)?.source ?? 'PayNow',
                pieceCreatedAt: pr.pieces.find(x => x.id === p.lotId)?.createdAt ?? NOW,
              })),
              gross: r.quote.payNowLeg!.gross,
              fee: r.quote.payNowLeg!.fee,
              net: r.quote.payNowLeg!.net,
              absorbedByFee: false,
            }),
          ]
        : r.quote.cardLegs.map((l, i) =>
            sampleCardLeg({
              id: `ffffffff-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
              gross: l.gross,
              fee: l.fee,
              net: l.net,
              absorbedByFee: l.absorbedByFee,
              executable: !l.absorbedByFee,
              card: l.via ? { brand: l.card.brand, last4: null } : l.card,
              verified: l.verified,
              via: l.via ?? null,
              topUpAt: l.pieceCreatedAt,
              paymentRef: l.paymentRef ?? null,
              slices: [{ lotId: l.lotId, amount: l.gross, source: 'Card', pieceCreatedAt: l.pieceCreatedAt }],
            }),
          );
      const w = sampleWithdrawal(
        samplePrincipal(
          id,
          {
            quoteHash: r.quote.quoteHash,
            clientRequestId: req.clientRequestId ?? null,
            payNowFullName: req.payNowFullName ?? null,
            payNowPhone: req.payNowPhone ?? null,
            source,
          },
          { gross: r.quote.totalGross, phone: req.payNowPhone ?? null },
        ),
        legs,
      );
      withdrawals.set(id, w);
      if (req.clientRequestId) idempotency.set(req.clientRequestId, { withdrawalId: id, picks: fingerprint });
      return json(201, w);
    }
    if (method === 'GET' && path === '/Withdrawal/pieces') {
      const f = forced('pieces');
      if (f) return f;
      if (opts.scenario === 'notEnabled' || classic) return json(400, problemBody('pieces_not_enabled'));
      if (opts.scenario === 'notDeployed') return json(404, { type: 'about:blank', title: 'Not Found', status: 404 });
      if (opts.scenario === 'serverError')
        return json(503, { type: 'about:blank', title: 'Service Unavailable', status: 503 });
      return json(200, piecesRes());
    }
    if (method === 'POST' && path === '/Withdrawal/quote') {
      const f = forced('quote');
      if (f) return f;
      const pr = piecesRes();
      if (!pr) return json(400, problemBody('pieces_not_enabled'));
      const r = computeQuote({
        pieces: pr.pieces,
        feeSpec: spec(pr.feeSpec),
        picks: (body as Json).picks as never,
        verified: pr.verified,
      });
      return 'quote' in r ? json(200, r.quote) : json(STATUS_FOR[r.problem], problemBody(r.problem, {}, r.detail));
    }
    if (method === 'POST' && path === '/Withdrawal') {
      const f = forced('create');
      if (f) return f;
      const pr = piecesRes();
      if (!pr) return json(400, problemBody('pieces_not_enabled'));
      const req = body as CreatePiecesWithdrawalReq;
      // the replay fingerprint: the picks AND the beneficiary (normalised), not the quote hash
      const picksKey = `${(req.picks ?? []).map(p => `${p.lotId}:${cents(p.amount)}`).join('|')}#${req.payNowFullName ?? ''}#${req.payNowPhone ?? ''}`;
      const seen = req.clientRequestId ? idempotency.get(req.clientRequestId) : undefined;
      if (seen) {
        // same key + same picks: the ORIGINAL withdrawal, nothing reserved twice; a different body is a conflict
        if (seen.picks !== picksKey)
          return json(409, problemBody('idempotency_conflict', { withdrawalId: seen.withdrawalId }));
        return json(200, withdrawals.get(seen.withdrawalId));
      }
      if (changed) {
        changed = false;
        feeBump = 0.5;
      }
      const r = computeQuote({ pieces: pr.pieces, feeSpec: spec(pr.feeSpec), picks: req.picks, verified: pr.verified });
      if (!('quote' in r)) return json(STATUS_FOR[r.problem], problemBody(r.problem, {}, r.detail));
      if (r.quote.quoteHash !== req.quoteHash) return json(409, problemBody('quote_changed', { quote: r.quote }));
      if (r.quote.needsPayNowDetails && (!req.payNowFullName || !req.payNowPhone))
        return json(400, problemBody('paynow_details_required'));
      const id = `eeeeeeee-0000-4000-8000-${String(++created).padStart(12, '0')}`;
      const legs: WithdrawalLegRes[] = [
        ...r.quote.cardLegs.map((l, i) =>
          sampleCardLeg({
            id: `ffffffff-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
            gross: l.gross,
            fee: l.fee,
            net: l.net,
            absorbedByFee: l.absorbedByFee,
            card: l.card,
            verified: l.verified,
            slices: [{ lotId: l.lotId, amount: l.gross, source: 'Card', pieceCreatedAt: l.pieceCreatedAt }],
          }),
        ),
        ...(r.quote.payNowLeg
          ? [
              samplePayNowLeg({
                payNow:
                  req.payNowFullName && req.payNowPhone
                    ? { fullName: req.payNowFullName, phone: req.payNowPhone }
                    : null,
                slices: r.quote.payNowLeg.parts.map(p => ({
                  lotId: p.lotId,
                  amount: p.amount,
                  source: 'PayNow' as const,
                  pieceCreatedAt: pr.pieces.find(x => x.id === p.lotId)?.createdAt ?? NOW,
                })),
                gross: r.quote.payNowLeg.gross,
                fee: r.quote.payNowLeg.fee,
                net: r.quote.payNowLeg.net,
                absorbedByFee: r.quote.payNowLeg.absorbedByFee,
              }),
            ]
          : []),
      ];
      const w = sampleWithdrawal(
        samplePrincipal(
          id,
          {
            quoteHash: r.quote.quoteHash,
            clientRequestId: req.clientRequestId ?? null,
            payNowFullName: req.payNowFullName ?? null,
            payNowPhone: req.payNowPhone ?? null,
          },
          { gross: r.quote.totalGross, phone: req.payNowPhone ?? null },
        ),
        legs,
      );
      withdrawals.set(id, w);
      if (req.clientRequestId) idempotency.set(req.clientRequestId, { withdrawalId: id, picks: picksKey });
      return json(201, w);
    }
    if (method === 'GET' && /^\/admin\/wallets\/[^/]+\/pieces$/.test(path)) {
      const f = forced('adminPieces');
      if (f) return f;
      const pr = piecesRes() ?? SCENARIOS.mixed;
      const res: AdminWalletPiecesRes = {
        walletId: path.split('/')[3] ?? WALLET_ID,
        piecesBroken: false,
        balance: { usable: pr.totals.available, bookingReserve: 0, withdrawReserve: 0 },
        pieces: pr.pieces.map(p => ({
          id: p.id,
          source: p.source,
          createdAt: p.createdAt,
          original: p.original,
          usable: p.available,
          bookingReserve: 0,
          withdrawReserve: 0,
        })),
        movements: pr.pieces.map((p, i) => ({
          id: `99999999-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
          lotId: p.id,
          transactionId: `88888888-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
          from: null,
          to: 'Usable',
          amount: p.original,
          createdAt: p.createdAt,
        })),
        nextMovementSkip: null,
      };
      return json(200, res);
    }

    const m = path.match(/^\/Withdrawal\/([^/]+)(?:\/(.*))?$/);
    const id = m?.[1] ?? '';
    const rest = m?.[2] ?? '';
    const cur = withdrawals.get(id);
    if (!cur) return json(404, { type: 'about:blank', title: 'Not Found', status: 404 });
    const redact = (w: WithdrawalRes): WithdrawalRes => {
      if (opts.admin) return w;
      const c = structuredClone(w);
      c.principal.syncDiff = null;
      for (const leg of c.legs ?? []) {
        if (leg.payout) leg.payout.lastError = null;
        if (leg.refund) leg.refund.lastError = null;
      }
      return c;
    };
    if (method === 'GET' && rest === '') {
      return forced('detail') ?? json(200, redact(cur));
    }
    if (method === 'PUT' && rest === 'paynow-details') {
      const f = forced('details');
      if (f) return f;
      const b = body as { payNowFullName: string; payNowPhone: string };
      const next = update(id, w => {
        w.principal.payNowFullName = b.payNowFullName;
        w.principal.payNowPhone = b.payNowPhone;
        // an unattempted PayNow leg follows the stored details (a frozen one keeps its own)
        for (const l of w.legs ?? [])
          if (l.rail === 'PayNow' && l.payout == null && l.status === 'Pending')
            l.payNow = { fullName: b.payNowFullName, phone: b.payNowPhone };
        if (w.principal.manualReason === 'paynow_details_required') {
          w.principal.status = { status: 'Processing' };
          w.principal.manualReason = null;
        }
        return w;
      });
      return json(200, redact(next as WithdrawalRes));
    }
    if (method === 'POST' && rest === 'sync') {
      const f = forced('sync');
      if (f) return f;
      return json(
        200,
        redact(
          update(id, w => {
            w.principal.verified = true;
            w.principal.syncedAt = new Date().toISOString();
            for (const l of w.legs ?? []) l.verified = true;
            return w;
          }) as WithdrawalRes,
        ),
      );
    }
    if (method === 'POST' && rest === 'approve') {
      const f = forced('approve');
      if (f) return f;
      // the legs this press would pay: still Pending, not absorbed, not retired
      const executable = (cur.legs ?? []).filter(l => l.executable === true);
      // v1.12: a Pieces approve takes no payeeName override
      if ((body as { payeeName?: unknown } | null)?.payeeName) return json(400, problemBody('payee_name_invalid'));
      const expected = (
        body as {
          expectedLegs?: {
            legId: string;
            status: string;
            gross: number;
            net: number;
            payNow?: { fullName: string; phone: string };
          }[];
        } | null
      )?.expectedLegs;
      // v1.15: expectedLegs is REQUIRED for a Pieces approve (missing => legs_changed)
      if (
        !expected ||
        expected.length !== executable.length ||
        executable.some(
          l =>
            !expected.some(
              e =>
                e.legId === l.id &&
                e.status === l.status &&
                cents(e.gross) === cents(l.gross) &&
                cents(e.net) === cents(l.net),
            ),
        )
      )
        return json(409, problemBody('legs_changed'));
      // v1.12: each PayNow entry carries the beneficiary shown for THAT leg
      const wrongBeneficiary = executable.some(l => {
        const e = expected?.find(x => x.legId === l.id);
        return (
          l.rail === 'PayNow' &&
          e?.payNow &&
          (e.payNow.fullName !== l.payNow?.fullName || e.payNow.phone !== l.payNow?.phone)
        );
      });
      if (wrongBeneficiary) return json(409, problemBody('beneficiary_changed'));
      if (executable.some(l => l.rail === 'Card' && l.railChanged === true))
        return json(409, problemBody('leg_rail_changed'));
      if (executable.some(l => !l.verified)) return json(409, problemBody('sync_unverified'));
      return json(
        200,
        redact(
          update(id, w => {
            w.principal.status = { status: 'Processing' };
            // only the legs that were Pending start; siblings that are done, in flight or retired are left alone
            for (const l of w.legs ?? []) {
              if (l.executable !== true) continue;
              l.status = 'Processing';
              l.executable = false;
              // Airwallex confirmed it (ids), so a later press does not re-drive it
              if (l.rail === 'Card')
                l.refund = {
                  paymentIntentId: 'int_mock',
                  airwallexRefundId: 'rf_mock',
                  amount: l.gross,
                  status: 'Created',
                  createdAt: new Date().toISOString(),
                  gatewayStatus: 'RECEIVED',
                };
              else
                l.payout = {
                  fee: l.fee,
                  reconcileAttempts: 0,
                  attempt: 1,
                  transferId: 'tr_mock',
                  gatewayStatus: 'PROCESSING',
                  lastError: null,
                  postSettlementFailure: false,
                  definitivelyFailed: false,
                };
            }
            return w;
          }) as WithdrawalRes,
        ),
      );
    }
    const leg = rest.match(/^legs\/([^/]+)\/(switch-to-paynow|mark-paid)$/);
    if (method === 'POST' && leg) {
      const f = forced(leg[2] === 'mark-paid' ? 'markPaid' : 'switch');
      if (f) return f;
      const target = (cur.legs ?? []).find(l => l.id === leg[1]);
      const allowed =
        leg[2] === 'mark-paid'
          ? target?.definitivelyFailed
          : target?.definitivelyFailed ||
            (target?.rail === 'Card' && target.status === 'Pending' && target.railChanged === true);
      if (!allowed) return json(409, problemBody('leg_not_failed'));
      return json(
        200,
        redact(
          update(id, w => {
            const l = (w.legs ?? []).find(x => x.id === leg[1]);
            if (l) {
              l.status = leg[2] === 'mark-paid' ? 'Completed' : 'SwitchedToPayNow';
              l.definitivelyFailed = false;
              l.executable = false;
              if (leg[2] === 'switch-to-paynow') {
                // contract v1.2: merge into a still-Pending PayNow leg (no new fee), else add a NEW PayNow leg with fee 0
                const pending = (w.legs ?? []).find(x => x.rail === 'PayNow' && x.status === 'Pending');
                if (pending) {
                  pending.gross = (cents(pending.gross) + cents(l.net)) / 100;
                  pending.net = (cents(pending.net) + cents(l.net)) / 100;
                  pending.slices = [
                    ...pending.slices,
                    ...(l.slices.length > 0 ? [{ ...l.slices[0], amount: l.net }] : []),
                  ];
                } else {
                  (w.legs ??= []).push(
                    samplePayNowLeg({
                      id: `dddddddd-0000-4000-8000-${String((w.legs?.length ?? 0) + 1).padStart(12, '0')}`,
                      gross: l.net,
                      fee: 0,
                      net: l.net,
                      // the net moves over (a fee-bearing leg keeps its fee): the new leg is funded by net slices
                      slices: l.slices.length > 0 ? [{ ...l.slices[0], amount: l.net }] : [],
                    }),
                  );
                }
              }
            }
            return w;
          }) as WithdrawalRes,
        ),
      );
    }
    return json(404, { type: 'about:blank', title: 'Not Found', status: 404 });
  };
}
