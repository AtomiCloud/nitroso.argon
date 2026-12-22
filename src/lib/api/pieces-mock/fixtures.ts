/**
 * Fixtures for the withdrawal-pieces API contract v1 (zinc PR #88).
 *
 * TEST / DEV ONLY. Nothing here may be imported by production code paths; the
 * dev switch in ./dev.ts is dead-code-eliminated from production builds.
 * Every value is a made-up sample: no real card, name or phone number.
 */
import type {
  WithdrawalPayoutRes,
  WithdrawalPrincipalRes,
  WithdrawalFeeSpecRes,
  WithdrawalLegRes,
  WithdrawalPieceRes,
  WithdrawalPiecesRes,
  WithdrawalRes,
  WithdrawalSourceRes,
  WithdrawalSourcesRes,
  WithdrawalSourceRefRes,
} from '$lib/api/core/data-contracts';

export const NOW = '2026-12-18T03:12:44Z';
export const FEE_SPEC: WithdrawalFeeSpecRes = { percentage: 2.5, flatAmount: 0, cap: null };

export const LOT = {
  card: '8c0a0000-0000-4000-8000-000000000001',
  cardNew: '8c0a0000-0000-4000-8000-000000000002',
  payNow: '1f3e0000-0000-4000-8000-000000000003',
  tiny: '1f3e0000-0000-4000-8000-000000000004',
  promo: '5e100000-0000-4000-8000-000000000005',
  old: '0d100000-0000-4000-8000-000000000006',
  room: '2a200000-0000-4000-8000-000000000007',
  admin: '3b300000-0000-4000-8000-000000000008',
  /** three Google Pay top-ups: one card, but each payment carries its own device token (own last4) */
  gpay1: '6a700000-0000-4000-8000-000000000009',
  gpay2: '6a700000-0000-4000-8000-00000000000a',
  gpay3: '6a700000-0000-4000-8000-00000000000b',
} as const;

/** The key zinc gives every Google Pay Visa payment, whatever its device token: one source. */
export const WALLET_SOURCE_KEY = 'wallet:googlepay:visa';
/** pieces paid through Google Pay (zinc groups them into WALLET_SOURCE_KEY) */
const WALLET_LOTS: ReadonlySet<string> = new Set([LOT.gpay1, LOT.gpay2, LOT.gpay3]);

const gpay = (id: string, last4: string) =>
  base({
    id,
    source: 'Card',
    createdAt: '2026-12-19T03:00:00Z',
    original: 5,
    available: 5,
    cardAmount: 5,
    card: { brand: 'visa', last4 },
    cardRailUntil: '2027-06-14T03:00:00Z',
  });

const base = (
  over: Partial<WithdrawalPieceRes> & Pick<WithdrawalPieceRes, 'id' | 'source' | 'createdAt'>,
): WithdrawalPieceRes => ({
  original: over.available ?? 0,
  available: 0,
  cardAmount: 0,
  payNowAmount: 0,
  blockedAmount: 0,
  payNowReason: null,
  blockedReason: null,
  card: null,
  cardRailUntil: null,
  verified: true,
  ...over,
});

export const PIECES = {
  /** a recent card deposit: refunds to the card */
  card: base({
    id: LOT.card,
    source: 'Card',
    createdAt: '2026-10-01T09:30:00Z',
    original: 50,
    available: 30,
    cardAmount: 30,
    card: { brand: 'visa', last4: '4242' },
    cardRailUntil: '2027-03-27T09:30:00Z',
  }),
  /** a newer card deposit on another card */
  cardNew: base({
    id: LOT.cardNew,
    source: 'Card',
    createdAt: '2026-12-01T09:30:00Z',
    original: 20,
    available: 20,
    cardAmount: 20,
    card: { brand: 'mastercard', last4: '5100' },
    cardRailUntil: '2027-05-30T09:30:00Z',
  }),
  payNow: base({
    id: LOT.payNow,
    source: 'PayNow',
    createdAt: '2026-11-02T10:00:00Z',
    original: 26,
    available: 26,
    payNowAmount: 26,
    payNowReason: 'paynow_deposit',
  }),
  /** small enough that the fee swallows it */
  tiny: base({
    id: LOT.tiny,
    source: 'PayNow',
    createdAt: '2026-11-03T10:00:00Z',
    original: 0.02,
    available: 0.02,
    payNowAmount: 0.02,
    payNowReason: 'paynow_deposit',
  }),
  promo: base({
    id: LOT.promo,
    source: 'Promo',
    createdAt: '2026-11-10T10:00:00Z',
    original: 5,
    available: 5,
    blockedAmount: 5,
    blockedReason: 'promo',
  }),
  /** card deposit past the card-refund window: goes by PayNow */
  old: base({
    id: LOT.old,
    source: 'Card',
    createdAt: '2026-04-01T09:30:00Z',
    original: 40,
    available: 40,
    payNowAmount: 40,
    payNowReason: 'too_old',
    card: { brand: 'visa', last4: '1881' },
    cardRailUntil: null,
  }),
  /** card deposit already mostly refunded: part card, part PayNow */
  room: base({
    id: LOT.room,
    source: 'Card',
    createdAt: '2026-09-01T09:30:00Z',
    original: 30,
    available: 30,
    cardAmount: 10,
    payNowAmount: 20,
    payNowReason: 'no_refund_room',
    card: { brand: 'amex', last4: '0005' },
    cardRailUntil: '2027-02-26T09:30:00Z',
  }),
  gpay1: gpay(LOT.gpay1, '2267'),
  gpay2: gpay(LOT.gpay2, '1041'),
  gpay3: gpay(LOT.gpay3, '2246'),
  admin: base({
    id: LOT.admin,
    source: 'AdminCredit',
    createdAt: '2026-11-20T10:00:00Z',
    original: 8,
    available: 8,
    payNowAmount: 8,
    payNowReason: 'admin_credit',
  }),
} satisfies Record<string, WithdrawalPieceRes>;

export function totalsOf(pieces: readonly WithdrawalPieceRes[]) {
  const cents = (n: number) => Math.round(n * 100);
  const sum = (f: (p: WithdrawalPieceRes) => number) => pieces.reduce((a, p) => a + cents(f(p)), 0) / 100;
  return {
    available: sum(p => p.available),
    card: sum(p => p.cardAmount),
    payNow: sum(p => p.payNowAmount),
    blocked: sum(p => p.blockedAmount),
  };
}

const piecesRes = (pieces: WithdrawalPieceRes[], over: Partial<WithdrawalPiecesRes> = {}): WithdrawalPiecesRes => ({
  syncedAt: NOW,
  verified: true,
  feeSpec: FEE_SPEC,
  totals: totalsOf(pieces),
  pieces,
  ...over,
});

/**
 * The CLASSIC (old-style) withdraw form's refundable-pool answers (zinc #145). These scenarios serve
 * GET Withdrawal/refundable + settings/current + a classic create, and answer pieces_not_enabled, so the legacy
 * form opens.
 *
 * - classicRoom: card 100 + PayNow 5 (pool 100, room 5): the H2 case
 * - classicRoomNone: all the money is card money (room 0)
 * - classicRoomRefused: room 5, but a card refused S$30 (always PayNow-able)
 * - classicOldZinc: no payNowRoom field at all (older zinc: the old "above the pool" rule)
 */
export type ClassicScenario = 'classicRoom' | 'classicRoomNone' | 'classicRoomRefused' | 'classicOldZinc';

export const CLASSIC_POOLS: Record<
  ClassicScenario,
  { pool: number; windowDays: number; refundRejectedByCard?: number; payNowRoom?: number }
> = {
  classicRoom: { pool: 100, windowDays: 90, refundRejectedByCard: 0, payNowRoom: 5 },
  classicRoomNone: { pool: 100, windowDays: 90, refundRejectedByCard: 0, payNowRoom: 0 },
  classicRoomRefused: { pool: 70, windowDays: 90, refundRejectedByCard: 30, payNowRoom: 5 },
  classicOldZinc: { pool: 100, windowDays: 90 },
};

export const isClassicScenario = (s: string): s is ClassicScenario => s in CLASSIC_POOLS;

export type PiecesScenario =
  | ClassicScenario
  | 'cardOnly'
  | 'payNowOnly'
  | 'mixed'
  | 'wallet'
  | 'twoChoices'
  | 'feeBiggerThanPayNow'
  | 'absorbedByFee'
  | 'restricted'
  | 'unverified'
  | 'notEnabled'
  | 'notDeployed'
  | 'serverError';

export const SCENARIOS: Record<
  Exclude<PiecesScenario, ClassicScenario | 'notEnabled' | 'notDeployed' | 'serverError'>,
  WithdrawalPiecesRes
> = {
  cardOnly: piecesRes([PIECES.card, PIECES.cardNew]),
  payNowOnly: piecesRes([PIECES.payNow, PIECES.admin]),
  mixed: piecesRes([PIECES.card, PIECES.payNow]),
  /** Google Pay x3 (one wallet source, S$15), a plain card and PayNow */
  wallet: piecesRes([PIECES.gpay1, PIECES.gpay2, PIECES.gpay3, PIECES.card, PIECES.payNow]),
  /** zinc #125: the same money, offered as TWO choices (Back to card = every card, PayNow) */
  twoChoices: piecesRes([PIECES.card, PIECES.gpay1, PIECES.gpay2, PIECES.gpay3, PIECES.payNow]),
  /** fee (2.5% of 46 = 1.15) is bigger than the tiny PayNow leg */
  feeBiggerThanPayNow: piecesRes([PIECES.card, PIECES.tiny], { feeSpec: { percentage: 0, flatAmount: 1, cap: null } }),
  /** the PayNow leg is smaller than the fee, so the fee eats it whole */
  absorbedByFee: piecesRes([PIECES.cardNew, PIECES.tiny], { feeSpec: { percentage: 0, flatAmount: 0.5, cap: null } }),
  /** promo (blocked), too_old and no_refund_room pieces */
  restricted: piecesRes([PIECES.old, PIECES.room, PIECES.promo, PIECES.card]),
  unverified: piecesRes(
    [PIECES.card, PIECES.payNow].map(p => ({ ...p, verified: false })),
    { verified: false },
  ),
};

// ---------------------------------------------------------------------------
// Sources (contract v2.0): one row per card + one PayNow row, derived from the pieces
// ---------------------------------------------------------------------------

/** The source key of a card piece, as the contract builds it when there is no fingerprint. */
export const cardSourceKey = (p: Pick<WithdrawalPieceRes, 'card' | 'id'>): string =>
  WALLET_LOTS.has(p.id) ? WALLET_SOURCE_KEY : p.card ? `card:${p.card.brand}-${p.card.last4}` : `intent:pi_${p.id}`;

/** the phone wallet a mock card piece was paid with (zinc #125 leg `via`) */
export const pieceVia = (p: Pick<WithdrawalPieceRes, 'id'>): string | null =>
  WALLET_LOTS.has(p.id) ? 'googlepay' : null;

/** zinc #125 "Back to card": every card piece with card money, as ONE row (key `card`) */
export function allCardsOf(res: WithdrawalPiecesRes): WithdrawalSourceRes {
  const cents = (n: number) => Math.round(n * 100);
  const cards = [...res.pieces]
    .filter(p => p.source === 'Card' && p.cardAmount > 0)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || (a.id < b.id ? -1 : 1));
  const untils = cards.flatMap(p => (p.cardRailUntil ? [p.cardRailUntil] : [])).sort();
  return {
    key: 'card',
    kind: 'card',
    card: { brand: null, last4: null },
    available: cards.reduce((a, p) => a + cents(p.cardAmount), 0) / 100,
    verified: cards.every(p => p.verified),
    availableUntil: untils[0] ?? null,
    reasons: null,
    firstTopUpAt: cards[0]?.createdAt ?? null,
    lastTopUpAt: cards.at(-1)?.createdAt ?? null,
    via: null,
    topUpCount: cards.length,
    afterAvailableUntil: 'paynow',
  };
}

export function sourcesOf(res: WithdrawalPiecesRes, opts: { allCards?: boolean } = {}): WithdrawalSourcesRes {
  const cents = (n: number) => Math.round(n * 100);
  const ordered = [...res.pieces].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || (a.id < b.id ? -1 : 1),
  );
  const cards = new Map<string, WithdrawalSourceRes>();
  for (const p of ordered) {
    if (p.source !== 'Card' || p.cardAmount <= 0) continue;
    const key = cardSourceKey(p);
    const cur = cards.get(key);
    const until = p.cardRailUntil ?? null;
    if (!cur) {
      const wallet = WALLET_LOTS.has(p.id);
      cards.set(key, {
        key,
        kind: 'card',
        // a wallet source is the brand only: the last4 belongs to one device token
        card: wallet && p.card ? { brand: p.card.brand, last4: null } : (p.card ?? null),
        available: p.cardAmount,
        verified: p.verified,
        availableUntil: until,
        firstTopUpAt: p.createdAt,
        lastTopUpAt: p.createdAt,
        via: wallet ? 'googlepay' : null,
        topUpCount: 1,
        afterAvailableUntil: 'paynow',
      });
    } else {
      cur.topUpCount = (cur.topUpCount ?? 0) + 1;
      cur.lastTopUpAt = p.createdAt;
      cur.available = (cents(cur.available) + cents(p.cardAmount)) / 100;
      cur.verified = cur.verified && p.verified;
      if (until && (!cur.availableUntil || Date.parse(until) < Date.parse(cur.availableUntil)))
        cur.availableUntil = until;
    }
  }
  const payNow = ordered.filter(p => p.payNowAmount > 0);
  return {
    syncedAt: res.syncedAt,
    verified: res.verified,
    feeSpec: res.feeSpec,
    sources: [
      ...cards.values(),
      {
        key: 'paynow',
        kind: 'paynow',
        available: payNow.reduce((a, p) => a + cents(p.payNowAmount), 0) / 100,
        verified: payNow.every(p => p.verified),
        reasons: [...new Set(payNow.map(p => p.payNowReason ?? 'paynow_deposit'))],
      },
    ],
    ...(opts.allCards ? { allCards: allCardsOf(res) } : {}),
  };
}

export const SOURCE_REF: Record<'visa' | 'payNow', WithdrawalSourceRefRes> = {
  visa: { key: 'card:visa-4242', kind: 'card', card: { brand: 'visa', last4: '4242' } },
  payNow: { key: 'paynow', kind: 'paynow', card: null },
};

// ---------------------------------------------------------------------------
// Withdrawals (WithdrawalRes with legs)
// ---------------------------------------------------------------------------

export const WID = {
  cardOnly: 'aaaaaaaa-0000-4000-8000-000000000001',
  mixed: 'aaaaaaaa-0000-4000-8000-000000000002',
  unverified: 'aaaaaaaa-0000-4000-8000-000000000003',
  cardFailed: 'aaaaaaaa-0000-4000-8000-000000000004',
  detailsRequired: 'aaaaaaaa-0000-4000-8000-000000000005',
  completed: 'aaaaaaaa-0000-4000-8000-000000000006',
  payNowOnly: 'aaaaaaaa-0000-4000-8000-000000000007',
  legacy: 'aaaaaaaa-0000-4000-8000-000000000008',
  failover: 'aaaaaaaa-0000-4000-8000-000000000009',
  railChanged: 'aaaaaaaa-0000-4000-8000-000000000010',
  // contract v2.0: single-source withdrawals
  singleCard: 'aaaaaaaa-0000-4000-8000-000000000011',
  singlePayNow: 'aaaaaaaa-0000-4000-8000-000000000012',
  singleReturned: 'aaaaaaaa-0000-4000-8000-000000000013',
  singleRailChanged: 'aaaaaaaa-0000-4000-8000-000000000014',
} as const;

export const WALLET_ID = 'bbbbbbbb-0000-4000-8000-000000000001';
export const USER_ID = 'cccccccc-0000-4000-8000-000000000001';

const user = { id: USER_ID, username: 'sample.user', email: 'sample.user@example.com' };

const cardLeg = (over: Partial<WithdrawalLegRes> = {}): WithdrawalLegRes => ({
  id: 'dddddddd-0000-4000-8000-0000000000c1',
  rail: 'Card',
  status: 'Pending',
  absorbedByFee: false,
  gross: 20,
  fee: 0,
  net: 20,
  verified: true,
  card: { brand: 'visa', last4: '4242' },
  slices: [{ lotId: LOT.card, amount: over.gross ?? 20, source: 'Card', pieceCreatedAt: '2026-10-01T09:30:00Z' }],
  refund: null,
  payout: null,
  definitivelyFailed: false,
  completedAt: null,
  receipt: null,
  railChanged: false,
  railChangedReason: null,
  redrivableUntil: null,
  postSettlementFailure: false,
  payNow: null,
  executable: (over.status ?? 'Pending') === 'Pending' && !(over.absorbedByFee ?? false),
  ...over,
});

const payNowLeg = (over: Partial<WithdrawalLegRes> = {}): WithdrawalLegRes => ({
  id: 'dddddddd-0000-4000-8000-0000000000e1',
  rail: 'PayNow',
  status: 'Pending',
  absorbedByFee: false,
  gross: 26,
  fee: 1.15,
  net: 24.85,
  verified: true,
  card: null,
  slices: [{ lotId: LOT.payNow, amount: over.gross ?? 26, source: 'PayNow', pieceCreatedAt: '2026-11-02T10:00:00Z' }],
  refund: null,
  payout: null,
  definitivelyFailed: false,
  completedAt: null,
  receipt: null,
  railChanged: false,
  railChangedReason: null,
  redrivableUntil: null,
  postSettlementFailure: false,
  payNow: { fullName: 'TAN AH KOW', phone: '+65-91234567' },
  executable: (over.status ?? 'Pending') === 'Pending' && !(over.absorbedByFee ?? false),
  ...over,
});

const principal = (
  id: string,
  over: Record<string, unknown> = {},
  totals: { gross: number; phone?: string | null } = { gross: 46, phone: '+65-91234567' },
): WithdrawalPrincipalRes => ({
  id,
  createAt: '2026-12-18T03:13:10Z',
  status: { status: 'Pending' },
  record: { amount: totals.gross, method: 'Pieces', payNowNumber: totals.phone ?? null },
  complete: null as never,
  payout: null,
  payeeName: null,
  payoutReceipt: null,
  flow: 'Pieces',
  quoteHash: 'sample-hash',
  syncedAt: NOW,
  verified: true,
  syncDiff: null,
  payNowFullName: 'TAN AH KOW',
  payNowPhone: totals.phone ?? null,
  manualReason: null,
  ...over,
});

const wrap = (p: WithdrawalPrincipalRes, legs: WithdrawalLegRes[]): WithdrawalRes =>
  ({
    principal: p,
    user,
    completer: null,
    wallet: { id: WALLET_ID },
    refunds: [],
    legs,
  }) as unknown as WithdrawalRes;

export const failedPayout: WithdrawalPayoutRes = {
  fee: 1.15,
  reconcileAttempts: 0,
  attempt: 1,
  transferId: 'tr_sample_1',
  gatewayStatus: 'FAILED',
  gatewayCheckedAt: NOW,
  lastError: 'ADMIN-ONLY: beneficiary bank rejected the transfer',
  confirmationNumber: null,
  reference: null,
  remarks: null,
  postSettlementFailure: false,
  definitivelyFailed: true,
};

export const WITHDRAWALS: Record<string, () => WithdrawalRes> = {
  [WID.cardOnly]: () => wrap(principal(WID.cardOnly, {}, { gross: 20, phone: null }), [cardLeg()]),
  [WID.mixed]: () =>
    wrap(principal(WID.mixed, { syncDiff: [{ lotId: LOT.card, field: 'refundRoom', before: 30, after: 25 }] }), [
      cardLeg(),
      payNowLeg(),
    ]),
  [WID.unverified]: () =>
    wrap(principal(WID.unverified, { verified: false }), [cardLeg({ verified: false }), payNowLeg()]),
  [WID.cardFailed]: () =>
    wrap(
      principal(WID.cardFailed, { status: { status: 'RequireManualIntervention' }, manualReason: 'payout_unknown' }),
      [
        cardLeg({
          status: 'Failed',
          definitivelyFailed: true,
          refund: {
            paymentIntentId: 'int_sample_1',
            airwallexRefundId: 'rf_failed_1',
            amount: 20,
            status: 'Failed',
            createdAt: '2026-12-18T03:20:00Z',
            lastError: 'ADMIN-ONLY: card scheme declined the refund',
            gatewayStatus: 'FAILED',
          },
        }),
        payNowLeg({ status: 'Pending' }),
      ],
    ),
  [WID.detailsRequired]: () =>
    wrap(
      principal(
        WID.detailsRequired,
        {
          status: { status: 'RequireManualIntervention' },
          manualReason: 'paynow_details_required',
          payNowFullName: null,
          payNowPhone: null,
        },
        { gross: 20, phone: null },
      ),
      [
        cardLeg({ status: 'SwitchedToPayNow' }),
        payNowLeg({
          gross: 20,
          fee: 0.5,
          net: 19.5,
          slices: [{ lotId: LOT.card, amount: 20, source: 'Card', pieceCreatedAt: '2026-10-01T09:30:00Z' }],
        }),
      ],
    ),
  [WID.completed]: () =>
    wrap(
      principal(WID.completed, {
        status: { status: 'Completed' },
        complete: { completedAt: '2026-12-19T01:00:00Z', note: 'ok', receipt: null },
      }),
      [
        cardLeg({
          status: 'Completed',
          completedAt: '2026-12-19T00:30:00Z',
          refund: {
            paymentIntentId: 'int_sample_1',
            amount: 20,
            status: 'Settled',
            createdAt: '2026-12-18T03:20:00Z',
            gatewayStatus: 'SETTLED',
          },
        }),
        payNowLeg({
          status: 'Completed',
          completedAt: '2026-12-19T01:00:00Z',
          payout: { ...failedPayout, gatewayStatus: 'PAID', definitivelyFailed: false, lastError: null, attempt: 1 },
          receipt: { key: 'r1', url: 'https://example.com/receipt.pdf' },
        }),
      ],
    ),
  [WID.payNowOnly]: () => wrap(principal(WID.payNowOnly, {}, { gross: 26, phone: '+65-91234567' }), [payNowLeg()]),
  /** card leg failed after the PayNow leg was already paid: switching adds a NEW PayNow leg (v1.2) */
  [WID.failover]: () =>
    wrap(principal(WID.failover, { status: { status: 'RequireManualIntervention' }, manualReason: 'payout_unknown' }), [
      cardLeg({
        status: 'Failed',
        definitivelyFailed: true,
        refund: {
          paymentIntentId: 'int_sample_1',
          amount: 20,
          status: 'Failed',
          createdAt: '2026-12-18T03:20:00Z',
          gatewayStatus: 'FAILED',
        },
      }),
      payNowLeg({
        status: 'Completed',
        completedAt: '2026-12-19T01:00:00Z',
        payout: { ...failedPayout, gatewayStatus: 'PAID', definitivelyFailed: false, lastError: null, attempt: 1 },
        receipt: { key: 'r-first', url: 'https://example.com/receipt-first.pdf' },
      }),
    ]),
  /** the card leg aged out of the refund window before approval: Approve refuses until it is switched */
  [WID.railChanged]: () =>
    wrap(principal(WID.railChanged), [cardLeg({ railChanged: true, railChangedReason: 'too_old' }), payNowLeg()]),
  /** v2.0: all of it back to one card */
  [WID.singleCard]: () =>
    wrap(principal(WID.singleCard, { source: SOURCE_REF.visa, payNowFullName: null }, { gross: 20, phone: null }), [
      cardLeg({ fee: 0.5, net: 19.5 }),
    ]),
  /** v2.0: PayNow only, with the beneficiary the customer typed on the form */
  [WID.singlePayNow]: () =>
    wrap(principal(WID.singlePayNow, { source: SOURCE_REF.payNow }, { gross: 26, phone: '+65-91234567' }), [
      payNowLeg(),
    ]),
  /** v2.0: one card leg refunded, the other definitively failed and went back to the wallet */
  [WID.singleReturned]: () =>
    wrap(
      principal(
        WID.singleReturned,
        { source: SOURCE_REF.visa, status: { status: 'Completed' }, payNowFullName: null },
        { gross: 30, phone: null },
      ),
      [
        cardLeg({
          status: 'Completed',
          gross: 20,
          fee: 0.75,
          net: 19.25,
          completedAt: '2026-12-19T00:30:00Z',
          refund: {
            paymentIntentId: 'int_sample_1',
            amount: 19.25,
            status: 'Settled',
            createdAt: '2026-12-18T03:20:00Z',
            gatewayStatus: 'SETTLED',
          },
        }),
        cardLeg({
          id: 'dddddddd-0000-4000-8000-0000000000c2',
          status: 'ReturnedToWallet',
          gross: 10,
          fee: 0,
          net: 10,
          definitivelyFailed: true,
          executable: false,
          slices: [{ lotId: LOT.cardNew, amount: 10, source: 'Card', pieceCreatedAt: '2026-12-01T09:30:00Z' }],
          refund: {
            paymentIntentId: 'int_sample_2',
            amount: 10,
            status: 'Failed',
            createdAt: '2026-12-18T03:20:00Z',
            lastError: 'ADMIN-ONLY: card closed',
            gatewayStatus: 'FAILED',
          },
        }),
      ],
    ),
  /** v2.0: the card aged out before approval; there is no switch to PayNow for a single-source withdrawal */
  [WID.singleRailChanged]: () =>
    wrap(
      principal(WID.singleRailChanged, { source: SOURCE_REF.visa, payNowFullName: null }, { gross: 20, phone: null }),
      [cardLeg({ railChanged: true, railChangedReason: 'too_old' })],
    ),
  [WID.legacy]: () =>
    ({
      principal: {
        id: WID.legacy,
        createAt: '2026-12-01T03:13:10Z',
        status: { status: 'Pending' },
        record: { amount: 10, method: 'PayNow', payNowNumber: '91234567' },
        complete: null,
        payout: null,
      },
      user,
      completer: null,
      wallet: { id: WALLET_ID },
      refunds: [],
      legs: [],
    }) as unknown as WithdrawalRes,
};

export {
  cardLeg as sampleCardLeg,
  payNowLeg as samplePayNowLeg,
  wrap as sampleWithdrawal,
  principal as samplePrincipal,
};
