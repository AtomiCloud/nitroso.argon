import type { WithdrawalLegRes, WithdrawalRefundRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import { isPiecesFlow } from './approval';
import { withdrawalInFlight } from './live-status';
import { payoutReceiptUrl } from './payout';
import { cardBrand, cardLast4, cardLabel } from './pieces/badges';
import { walletVia, type RefundCard } from './pieces/sheet';
import { ALL_CARDS_SOURCE } from './pieces/sources';
import { isReturningToWallet, legReceiptUrl, legsOf, withdrawalSource } from './pieces/legs';
import { isCardRefund, withdrawalNet } from './withdrawal';
import { CARD_REFUND_MAX_DAYS, refundWasSent } from './waiting';

/**
 * What the CUSTOMER sees on the full-page withdrawal status: one pure mapping from a withdrawal (legacy or
 * Pieces) to the headline, the vertical timeline, the money rows and the receipt / "Withdraw by PayNow" buttons.
 *
 * No Svelte, no i18n, no formatting: every text is a {@link Msg} (an i18n key + plain values + money amounts)
 * that the component translates and formats. Nothing here reads admin diagnostics (lastError, gateway status,
 * transfer ids): the customer page cannot show what this module never returns.
 *
 * It only DESCRIBES the state the server reported; it never decides anything about approving or paying.
 */

/** A text to translate: `text` values go in as they are, `money` values are formatted as S$ amounts. */
export interface Msg {
  key: string;
  text?: Record<string, string>;
  money?: Record<string, number>;
}

/**
 * - done: finished (dark tick)
 * - now: happening right now (blue ring)
 * - todo: not yet (grey ring)
 * - fail: failed (red cross)
 * - back: the money is back in the wallet (green wallet)
 * - stop: the withdrawal ended here (cancelled / not approved)
 * - warn: needs a person's look (amber)
 */
export type StepState = 'done' | 'now' | 'todo' | 'fail' | 'back' | 'stop' | 'warn';

export interface TimelineStep {
  id: string;
  state: StepState;
  title: Msg;
  detail: Msg | null;
  /** ISO time the step happened, only when the server told us */
  at: string | null;
}

/** Where the money goes: PayNow, a card refund, or both (older Pieces withdrawals made before single-source). */
export type Rail = 'paynow' | 'card' | 'mixed';

/**
 * - pending: not approved yet
 * - inFlight: money is moving
 * - paid / refunded / completed: delivered (PayNow / card / mixed rails)
 * - refused: the card refused every refund; the money is back in the wallet
 * - partial: some refunds worked, some were refused and are back in the wallet
 * - returning: a card refund was refused and the money is on its way back to the wallet
 * - rejected / cancelled: ended without sending; the money is back in the wallet
 * - needsDetails: the customer has to give PayNow details
 * - review: parked for a person; nothing for the customer to do
 */
export type Outcome =
  | 'pending'
  | 'inFlight'
  | 'paid'
  | 'refunded'
  | 'completed'
  | 'refused'
  | 'partial'
  | 'returning'
  | 'rejected'
  | 'cancelled'
  | 'needsDetails'
  | 'review';

export type Tone = 'info' | 'ok' | 'bad' | 'warn' | 'neutral';

/** The small line under the headline. `live` is the "Updating automatically" one. */
export type StatusLine = 'live' | 'done' | 'choice' | 'waiting' | 'checking' | 'wallet' | 'details';

export interface AmountRow {
  /** i18n key of the label */
  label: string;
  /** a money value, or `textKey` (e.g. "refunded") in its place */
  money: number | null;
  textKey: string | null;
  /** shown with a minus sign */
  negative: boolean;
  total: boolean;
}

export interface StatusView {
  rail: Rail;
  outcome: Outcome;
  tone: Tone;
  title: Msg;
  line: StatusLine;
  /** the page is re-reading this withdrawal by itself (the existing live poller is running) */
  live: boolean;
  steps: TimelineStep[];
  /** the big number */
  hero: number;
  rows: AmountRow[];
  /** receipt PDFs (PayNow, once paid) */
  receipts: string[];
  /** show a greyed "Receipt ready once paid" */
  receiptPending: boolean;
  /** parts the team paid by hand: the receipt they uploaded (an image), shown on the page itself */
  handPaid: { id: string; url: string }[];
  /** the "Withdraw S$X by PayNow" button: the money that came back to the wallet; null = no button */
  withdrawByPayNow: number | null;
  /**
   * "Back to card" over several payments (zinc #125): one line per card refund, each with its own card and state.
   * Empty for a single card, PayNow, legacy, or a withdrawal that was rejected / cancelled.
   */
  refunds: RefundLine[];
  /** every card refund's bank reference (ARN), known or pending: one line each, new-style and old-style */
  arns: ArnLine[];
  /** the withdrawal is final: the receipt (PDF) of the whole withdrawal can be downloaded */
  receiptDownload: boolean;
}

/** Where one card refund is: Pending (not started), Sending, Done, Failed, or back in the wallet (refused). */
export type RefundState = 'pending' | 'sending' | 'done' | 'failed' | 'back';

export interface RefundLine extends RefundCard {
  id: string;
  /** what goes to this card (the leg's net) */
  amount: number;
  /** when the refunded payment topped the wallet up; null if unknown */
  topUpAt: string | null;
  state: RefundState;
  /** short payment reference zinc sends (zinc #125); null on older zinc */
  paymentRef: string | null;
}

const c = (n: number): number => Math.round(n * 100);
const money = (cents: number): number => cents / 100;

/** legs that never carry money again and are replaced by another leg (or by nothing) */
const RETIRED = new Set(['SwitchedToPayNow', 'Cancelled', 'Skipped']);

/** "+65-91234567" or "91234567" → "+65 9123 4567"; anything else is shown as given. */
export function formatPhone(phone: string | null | undefined): string {
  const raw = (phone ?? '').trim();
  if (!raw) return '';
  const m = /^(?:\+?65)?[\s-]?(\d{4})[\s-]?(\d{4})$/.exec(raw);
  return m ? `+65 ${m[1]} ${m[2]}` : raw;
}

interface Totals {
  gross: number;
  /** null: the fee is not known (a legacy withdrawal that was not approved yet) */
  fee: number | null;
  net: number | null;
  back: number;
  /** a fee kept even though a leg went back (zinc's fair-share fee) */
  retained: number;
  consistent: boolean;
}

function piecesTotals(w: WithdrawalRes): Totals {
  const gross = c(w.principal.record.amount);
  let fee = 0;
  let net = 0;
  let back = 0;
  let retained = 0;
  for (const l of legsOf(w)) {
    if (l.status === 'ReturnedToWallet') {
      const kept = Math.min(c(l.feeRetained ?? 0), c(l.gross));
      back += c(l.gross) - kept;
      retained += kept;
      fee += kept;
    } else if (l.absorbedByFee) {
      // the fee swallowed this leg whole
      fee += c(l.gross) - c(l.net);
    } else if (l.status === 'SwitchedToPayNow') {
      // zinc: a switched card leg keeps only its fee here; its net money moved to a PayNow leg
      fee += c(l.fee);
    } else if (!RETIRED.has(l.status)) {
      fee += c(l.fee);
      net += c(l.net);
    }
  }
  // zinc stores the fee it really charged when the withdrawal settled (finalFee). It can be lower than the legs'
  // quoted fees: the part no longer due after a leg was refused went back to the wallet as well, on no leg. The
  // receipt PDF reads the same figure, so the page and the PDF agree.
  const final = w.principal.finalFee;
  if (w.principal.status?.status === 'Completed' && typeof final === 'number' && Number.isFinite(final)) {
    const finalCents = c(final);
    const returnedLegs = legsOf(w)
      .filter(l => l.status === 'ReturnedToWallet')
      .reduce((sum, l) => sum + c(l.gross) - Math.min(c(l.feeRetained ?? 0), c(l.gross)), 0);
    const wallet = gross - finalCents - net;
    return {
      gross: money(gross),
      fee: money(finalCents),
      net: money(net),
      back: money(wallet),
      // the refused view shows this as the fee row, so it must be the settled fee too
      retained: retained > 0 ? money(finalCents) : 0,
      // what the wallet got back must at least cover the legs that went back
      consistent: legsOf(w).length > 0 && finalCents >= 0 && wallet >= returnedLegs,
    };
  }
  return {
    gross: money(gross),
    fee: money(fee),
    net: money(net),
    back: money(back),
    retained: money(retained),
    consistent: legsOf(w).length > 0 && fee + net + back === gross,
  };
}

function legacyTotals(w: WithdrawalRes): Totals {
  const amount = w.principal.record.amount;
  // zinc stores the fee on the payout once the withdrawal is approved; before that it is not known
  const fee = w.principal.payout?.fee ?? null;
  const net = withdrawalNet(amount, fee);
  return { gross: amount, fee: net == null ? null : fee, net, back: 0, retained: 0, consistent: net != null };
}

interface Beneficiary {
  name: string;
  phone: string;
}

/** Who gets the PayNow money, as far as the customer's own data says. */
function beneficiaryOf(w: WithdrawalRes, leg: WithdrawalLegRes | null): Beneficiary | null {
  const p = w.principal;
  const name = (leg?.payNow?.fullName ?? p.payNowFullName ?? '').trim();
  const phone = formatPhone(leg?.payNow?.phone ?? p.payNowPhone ?? (isPiecesFlow(p) ? null : p.record.payNowNumber));
  return name || phone ? { name, phone } : null;
}

/** "Alex Tan · +65 8123 4567", or whichever half is known; null when nothing is */
const toText = (b: Beneficiary | null): string | null =>
  b ? [b.name, b.phone].filter(Boolean).join(' · ') || null : null;

function railOf(w: WithdrawalRes): Rail {
  const legacy = !isPiecesFlow(w.principal);
  if (legacy) return isCardRefund(w.principal.record) ? 'card' : 'paynow';
  const src = withdrawalSource(w);
  if (src) return src.kind === 'card' ? 'card' : 'paynow';
  const rails = new Set(
    legsOf(w)
      .filter(l => !l.absorbedByFee && !RETIRED.has(l.status))
      .map(l => l.rail),
  );
  // every live leg went back to the wallet: look at the legs that were returned
  if (rails.size === 0) for (const l of legsOf(w)) if (l.status === 'ReturnedToWallet') rails.add(l.rail);
  if (rails.size > 1) return 'mixed';
  return rails.has('Card') ? 'card' : 'paynow';
}

function cardRefundsOf(w: WithdrawalRes): WithdrawalRefundRes[] {
  return isPiecesFlow(w.principal)
    ? legsOf(w).flatMap(l => (l.rail === 'Card' && l.refund ? [l.refund] : []))
    : (w.refunds ?? []);
}

/** A timestamp is optional evidence about when, never evidence that a refund reached the gateway. */
function refundSentAt(w: WithdrawalRes): string | null {
  const times = cardRefundsOf(w)
    .filter(refundWasSent)
    .map(r => r.createdAt);
  const valid = times.filter(t => Number.isFinite(Date.parse(t))).sort((a, b) => Date.parse(a) - Date.parse(b));
  return valid[0] ?? null;
}

function cardLabelOf(w: WithdrawalRes): string {
  const src = withdrawalSource(w);
  if (src?.kind === 'card' && src.cardLabel) return src.cardLabel;
  const labels = [...new Set(legsOf(w).flatMap(l => (l.rail === 'Card' && l.card ? [cardLabel(l.card)] : [])))];
  return labels.length === 1 ? labels[0] : '';
}

function completedAt(w: WithdrawalRes): string | null {
  const own = w.principal.complete?.completedAt;
  if (own) return own;
  const times = legsOf(w).flatMap(l => (l.completedAt ? [l.completedAt] : []));
  return times.sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;
}

function outcomeOf(w: WithdrawalRes, rail: Rail, t: Totals): Outcome {
  const p = w.principal;
  const status = p.status?.status ?? '';
  if (status === 'Cancel') return 'cancelled';
  const pieces = isPiecesFlow(p);
  const legs = legsOf(w);
  // zinc rolls a withdrawal whose EVERY leg went back to the wallet up as Rejected (nothing is kept as fee): that is
  // the refused card, with its money back in the wallet, not an admin rejection
  if (status === 'Rejected' && pieces && legs.length > 0 && legs.every(l => l.status === 'ReturnedToWallet')) {
    return t.consistent ? 'refused' : 'review';
  }
  if (status === 'Rejected') return 'rejected';
  if (status === 'Pending') return 'pending';
  const returned = legs.some(l => l.status === 'ReturnedToWallet');
  // a refusal whose money is on its way back to the wallet: only a SINGLE-source card withdrawal, and only when zinc
  // says so (a failed leg of an older mixed withdrawal is resolved by an admin, it never goes back by itself)
  // (a STUCK return is parked for a person, who may still mark it paid: that is 'review', never a promise)
  const refusing =
    pieces &&
    status === 'Processing' &&
    rail === 'card' &&
    withdrawalSource(w)?.kind === 'card' &&
    isReturningToWallet(w);
  if (status === 'Completed') {
    if (returned) {
      // the amounts must add up before anything is promised about the wallet
      if (!t.consistent) return 'review';
      return t.net != null && t.net > 0 ? 'partial' : 'refused';
    }
    // pieces money that does not add up is never presented as "received"
    if (pieces && !t.consistent) return 'review';
    return rail === 'card' ? 'refunded' : rail === 'paynow' ? 'paid' : 'completed';
  }
  if (refusing) return 'returning';
  if (status === 'Processing') return 'inFlight';
  if (status === 'RequireManualIntervention') {
    return pieces && p.manualReason === 'paynow_details_required' ? 'needsDetails' : 'review';
  }
  // an unknown status is never shown as progress
  return 'review';
}

const TONE: Record<Outcome, Tone> = {
  pending: 'neutral',
  inFlight: 'info',
  paid: 'ok',
  refunded: 'ok',
  completed: 'ok',
  refused: 'bad',
  partial: 'warn',
  returning: 'bad',
  rejected: 'neutral',
  cancelled: 'neutral',
  needsDetails: 'warn',
  review: 'warn',
};

function titleOf(outcome: Outcome, rail: Rail): Msg {
  switch (outcome) {
    case 'inFlight':
      return { key: `withdrawals.timeline.title.inFlight.${rail}` };
    case 'paid':
    case 'refunded':
    case 'completed':
    case 'refused':
    case 'partial':
    case 'returning':
    case 'rejected':
    case 'cancelled':
    case 'needsDetails':
    case 'review':
    case 'pending':
      return { key: `withdrawals.timeline.title.${outcome}` };
  }
}

function lineOf(outcome: Outcome, live: boolean, canWithdraw: boolean): StatusLine {
  // asking for the customer's details matters more than "updating"
  if (outcome === 'needsDetails') return 'details';
  if (outcome === 'review' && live) return 'checking';
  if (live) return 'live';
  switch (outcome) {
    case 'pending':
      return 'waiting';
    case 'paid':
    case 'refunded':
    case 'completed':
      return 'done';
    case 'refused':
    case 'partial':
      return canWithdraw ? 'choice' : 'done';
    case 'returning':
    case 'review':
      return 'checking';
    case 'rejected':
    case 'cancelled':
      return 'wallet';
    case 'inFlight':
      return 'checking';
  }
}

const step = (
  id: string,
  state: StepState,
  title: Msg,
  detail: Msg | null = null,
  at: string | null = null,
): TimelineStep => ({
  id,
  state,
  title,
  detail,
  at,
});
const m = (key: string, text?: Record<string, string>, moneys?: Record<string, number>): Msg => ({
  key,
  ...(text ? { text } : {}),
  ...(moneys ? { money: moneys } : {}),
});
const T = (k: string) => `withdrawals.timeline.step.${k}`;
const D = (k: string) => `withdrawals.timeline.detail.${k}`;

/** Cancelled / not approved: it stops at "Requested" and the money is back in the wallet. */
function endedSteps(outcome: 'rejected' | 'cancelled', requestedAt: string, gross: number): TimelineStep[] {
  return [
    step('requested', 'done', m(T('requested')), null, requestedAt),
    step(outcome, 'stop', m(T(outcome)), m(D(outcome))),
    step('wallet', 'back', m(T('backInWallet')), m(D('backInWalletUsable'), undefined, { amount: gross })),
  ];
}

function payNowSteps(w: WithdrawalRes, outcome: Outcome, requestedAt: string): TimelineStep[] {
  const leg = legsOf(w).find(l => l.rail === 'PayNow' && !l.absorbedByFee && l.status !== 'SwitchedToPayNow') ?? null;
  const to = toText(beneficiaryOf(w, leg));
  const paidAt = leg?.completedAt ?? completedAt(w);
  const requested = step('requested', 'done', m(T('requested')), null, requestedAt);
  const approved = (state: StepState) => step('approved', state, m(T('approved')));
  switch (outcome) {
    case 'pending':
      return [
        requested,
        approved('todo'),
        step('sending', 'todo', m(T('sendingPayNow'))),
        step('paid', 'todo', m(T('paid')), m(D('paidBankApp'))),
      ];
    case 'inFlight':
      return [
        requested,
        approved('done'),
        step('sending', 'now', m(T('sendingPayNow')), to ? m(D('paidTo'), { to }) : null),
        step('paid', 'todo', m(T('paid')), m(D('paidBankApp'))),
      ];
    case 'paid':
    case 'completed':
      return [
        requested,
        approved('done'),
        step('sent', 'done', m(T('sentPayNow'))),
        step('paid', 'done', m(T('paidDone')), to ? m(D('paidTo'), { to }) : null, paidAt),
      ];
    case 'needsDetails':
      return [
        requested,
        step('details', 'now', m(T('detailsNeeded')), m(D('detailsNeeded'))),
        step('sending', 'todo', m(T('sendingPayNow'))),
        step('paid', 'todo', m(T('paid'))),
      ];
    case 'rejected':
    case 'cancelled':
      return endedSteps(outcome, requestedAt, w.principal.record.amount);
    default:
      return [
        requested,
        approved('done'),
        step('checking', 'warn', m(T('checking')), m(D('checking'))),
        step('paid', 'todo', m(T('paid'))),
      ];
  }
}

function cardSteps(w: WithdrawalRes, outcome: Outcome, t: Totals, requestedAt: string): TimelineStep[] {
  const card = cardLabelOf(w);
  const sent = cardRefundsOf(w).some(refundWasSent);
  const sentAt = refundSentAt(w);
  const done = completedAt(w);
  const requested = step('requested', 'done', m(T('requested')), null, requestedAt);
  const sentTo = card ? m(D('refundTo'), { card }) : null;
  const statement = m(D('statement'));
  switch (outcome) {
    case 'pending':
      return [requested, step('sent', 'todo', m(T('refundSent'))), step('back', 'todo', m(T('backOnCard')), statement)];
    case 'inFlight':
      return sent
        ? [
            requested,
            step('sent', 'done', m(T('refundSent')), sentTo, sentAt),
            step('back', 'now', m(T('backOnCard')), m(D('cardDays'), { max: String(CARD_REFUND_MAX_DAYS) })),
          ]
        : [
            requested,
            step('sent', 'now', m(T('refundSending')), m(D('refundSending'))),
            step('back', 'todo', m(T('backOnCard')), m(D('cardDays'), { max: String(CARD_REFUND_MAX_DAYS) })),
          ];
    case 'refunded':
    case 'completed':
      return [
        requested,
        step('sent', 'done', m(T('refundSent')), sentTo, sentAt),
        step('back', 'done', m(T('backOnCardDone')), m(D('cardDaysDone'), { max: String(CARD_REFUND_MAX_DAYS) }), done),
      ];
    case 'refused':
    case 'returning': {
      const out: TimelineStep[] = [
        requested,
        step('sent', 'done', m(T('refundSent')), sentTo, sentAt),
        step('refused', 'fail', m(T('cardRefused')), m(D('cardRefused'))),
      ];
      if (outcome === 'returning') {
        out.push(step('wallet', 'now', m(T('returning')), m(D('returning'))));
      } else if (t.retained > 0) {
        out.push(
          step('wallet', 'back', m(T('backInWallet')), m(D('backInWalletWithdraw'), undefined, { amount: t.back })),
        );
      } else {
        out.push(
          step('wallet', 'back', m(T('feeRefundedBack')), m(D('backInWalletWithdraw'), undefined, { amount: t.back })),
        );
      }
      return out;
    }
    case 'partial':
      return [
        requested,
        step('sent', 'done', m(T('refundSent')), sentTo, sentAt),
        step('back', 'done', m(T('backOnCardPart')), m(D('partOnCard'), undefined, { amount: t.net ?? 0 }), done),
        step('refused', 'fail', m(T('partRefused')), m(D('partRefused'))),
        step('wallet', 'back', m(T('backInWallet')), m(D('backInWalletWithdraw'), undefined, { amount: t.back })),
      ];
    case 'rejected':
    case 'cancelled':
      return endedSteps(outcome, requestedAt, w.principal.record.amount);
    default:
      return [
        requested,
        step('sent', sent ? 'done' : 'todo', m(T('refundSent')), sent ? sentTo : null, sentAt),
        step('checking', 'warn', m(T('checking')), m(D('checking'))),
      ];
  }
}

/** Older Pieces withdrawals (no single source) can carry a card leg AND a PayNow leg: one step per live leg. */
function mixedSteps(w: WithdrawalRes, outcome: Outcome, t: Totals, requestedAt: string): TimelineStep[] {
  if (outcome === 'rejected' || outcome === 'cancelled')
    return endedSteps(outcome, requestedAt, w.principal.record.amount);
  const out: TimelineStep[] = [step('requested', 'done', m(T('requested')), null, requestedAt)];
  const status = w.principal.status?.status ?? '';
  for (const l of legsOf(w)) {
    // a returned leg is the final "back in your wallet" step
    if (l.absorbedByFee || RETIRED.has(l.status) || l.status === 'ReturnedToWallet') continue;
    const card = l.rail === 'Card';
    let state: StepState = 'todo';
    if (l.status === 'Completed') state = 'done';
    else if (l.status === 'Processing') state = 'now';
    else if (l.status === 'Failed') state = 'fail';
    else if (status === 'RequireManualIntervention') state = 'warn';
    const to = !card ? toText(beneficiaryOf(w, l)) : null;
    const label = card ? cardLabel(l.card) : '';
    out.push(
      step(
        `leg-${l.id}`,
        state,
        m(
          card
            ? state === 'done'
              ? T('cardLegDone')
              : T('cardLeg')
            : state === 'done'
              ? T('payNowLegDone')
              : T('payNowLeg'),
        ),
        card
          ? label
            ? m(D('legCard'), { card: label }, { amount: l.net })
            : m(D('legAmount'), undefined, { amount: l.net })
          : to
            ? m(D('legPayNowTo'), { to }, { amount: l.net })
            : m(D('legAmount'), undefined, { amount: l.net }),
        l.completedAt ?? null,
      ),
    );
  }
  if (t.back > 0)
    out.push(step('wallet', 'back', m(T('backInWallet')), m(D('backInWalletWithdraw'), undefined, { amount: t.back })));
  return out;
}

function rowsOf(outcome: Outcome, t: Totals, gross: number): AmountRow[] {
  const row = (label: string, money: number | null, o: Partial<AmountRow> = {}): AmountRow => ({
    label,
    money,
    textKey: null,
    negative: false,
    total: false,
    ...o,
  });
  const withdrawn = row('withdrawals.timeline.rows.withdrawn', gross);
  if (outcome === 'rejected' || outcome === 'cancelled') {
    return [
      withdrawn,
      row('withdrawals.timeline.rows.fee', null, { textKey: 'withdrawals.timeline.rows.notCharged' }),
      row('withdrawals.timeline.rows.backInWallet', gross, { total: true }),
    ];
  }
  if (outcome === 'returning') {
    // nothing is back in the wallet yet: no total, no fee claim
    return [
      withdrawn,
      row('withdrawals.timeline.rows.backInWallet', null, {
        textKey: 'withdrawals.timeline.rows.onItsWay',
        total: true,
      }),
    ];
  }
  if (outcome === 'refused') {
    const kept = t.retained > 0;
    return [
      withdrawn,
      kept
        ? row('withdrawals.timeline.rows.fee', t.retained, { negative: true })
        : row('withdrawals.timeline.rows.fee', null, { textKey: 'withdrawals.timeline.rows.refunded' }),
      row('withdrawals.timeline.rows.backInWallet', t.back, { total: true }),
    ];
  }
  if (!t.consistent || t.fee == null || t.net == null) return [withdrawn];
  const rows = [withdrawn, row('withdrawals.timeline.rows.fee', t.fee, { negative: t.fee > 0 })];
  if (outcome === 'partial') rows.push(row('withdrawals.timeline.rows.backInWallet', t.back));
  rows.push(row('withdrawals.timeline.rows.youReceive', t.net, { total: true }));
  return rows;
}

function heroOf(outcome: Outcome, t: Totals, gross: number): number {
  if (outcome === 'rejected' || outcome === 'cancelled') return gross;
  if (outcome === 'refused') return t.back;
  if (outcome === 'returning') return gross;
  // the big number is what the customer receives only when the legs add up; otherwise it is the amount withdrawn
  return t.consistent && t.net != null ? t.net : gross;
}

const REFUND_STATE: Record<string, RefundState> = {
  Pending: 'pending',
  Processing: 'sending',
  Completed: 'done',
  Failed: 'failed',
  ReturnedToWallet: 'back',
};

/** One line per card refund of a "Back to card" withdrawal (or any Pieces withdrawal refunding 2+ card payments). */
export function refundLines(w: WithdrawalRes, outcome: Outcome): RefundLine[] {
  if (!isPiecesFlow(w.principal) || outcome === 'rejected' || outcome === 'cancelled') return [];
  const legs = legsOf(w).filter(l => l.rail === 'Card' && !l.absorbedByFee && REFUND_STATE[l.status] != null);
  const allCards = w.principal.source?.key === ALL_CARDS_SOURCE;
  if (legs.length === 0 || (!allCards && legs.length < 2)) return [];
  return legs.map(l => {
    const via = walletVia(l.via);
    const at = l.topUpAt ?? l.slices?.[0]?.pieceCreatedAt ?? null;
    return {
      id: l.id,
      amount: l.net,
      brand: cardBrand(l.card),
      last4: via ? '' : cardLast4(l.card),
      via,
      topUpAt: at && Number.isFinite(Date.parse(at)) ? at : null,
      state: REFUND_STATE[l.status],
      paymentRef: typeof l.paymentRef === 'string' && l.paymentRef !== '' ? l.paymentRef : null,
    };
  });
}

/**
 * One card refund's bank reference for the customer: "Bank reference (ARN): <arn>", or "pending" until the card
 * network publishes it. Shown for every card refund that is not failed / returned (zinc sends the ARN to the
 * owner of the withdrawal; it usually lands once the refund is accepted, before it settles).
 */
export interface ArnLine {
  id: string;
  /** what goes to this card */
  amount: number;
  /** the leg's card (new-style); null for an old-style refund, which only knows its payment */
  card: RefundCard | null;
  /** the ARN, trimmed; null = pending */
  arn: string | null;
}

const arnOf = (r: WithdrawalRefundRes | null | undefined): string | null => {
  const v = r?.acquirerReferenceNumber?.trim();
  return v ? v : null;
};

export function arnLines(w: WithdrawalRes): ArnLine[] {
  if (isPiecesFlow(w.principal)) {
    return legsOf(w)
      .filter(
        l =>
          l.rail === 'Card' &&
          !l.absorbedByFee &&
          l.refund != null &&
          l.refund.status !== 'Failed' &&
          !['ReturnedToWallet', 'Cancelled', 'Skipped', 'SwitchedToPayNow', 'Failed'].includes(l.status),
      )
      .map(l => {
        const via = walletVia(l.via);
        return {
          id: l.id,
          amount: l.net,
          card: { brand: cardBrand(l.card), last4: via ? '' : cardLast4(l.card), via },
          arn: arnOf(l.refund),
        };
      });
  }
  // an old-style PayNow withdrawal has refunds only when the refund reconciliation attached card refunds to it
  // (they carry their ARN as well)
  return (w.refunds ?? [])
    .filter(r => r.status !== 'Failed')
    .map((r, i) => ({
      id: r.airwallexRefundId ?? `${r.paymentIntentId}-${i}`,
      amount: r.amount,
      card: null,
      arn: arnOf(r),
    }));
}

/**
 * zinc issues the withdrawal receipt (PDF) only for a FINAL withdrawal: completed, or rejected / cancelled with
 * money that came back from a refused card. Mirrors zinc's rule so the button is not offered when it would only
 * answer 409 (zinc still decides: a 409 shows its message).
 */
export function receiptDownloadable(w: WithdrawalRes): boolean {
  const p = w.principal;
  const status = p.status?.status ?? '';
  const legs = legsOf(w);
  if (status === 'Completed') {
    return p.payout?.postSettlementFailure !== true && !legs.some(l => l.postSettlementFailure === true);
  }
  if (status !== 'Rejected' && status !== 'Cancel') return false;
  if (isPiecesFlow(p)) return legs.some(l => l.status === 'ReturnedToWallet' && !l.absorbedByFee);
  const refunds = w.refunds ?? [];
  return isCardRefund(p.record) && refunds.length > 0 && refunds.every(r => r.status === 'Failed');
}
/** Everything the customer status page shows for one withdrawal. */
export function buildStatusView(w: WithdrawalRes): StatusView {
  const p = w.principal;
  const pieces = isPiecesFlow(p);
  const rail = railOf(w);
  const t = pieces ? piecesTotals(w) : legacyTotals(w);
  const outcome = outcomeOf(w, rail, t);
  const live = withdrawalInFlight(w);
  const gross = p.record.amount;
  const requestedAt = p.createAt;

  const steps =
    rail === 'mixed'
      ? mixedSteps(w, outcome, t, requestedAt)
      : rail === 'card'
        ? cardSteps(w, outcome, t, requestedAt)
        : payNowSteps(w, outcome, requestedAt);

  const receipts: string[] = [];
  if (rail !== 'card') {
    const urls = pieces
      ? legsOf(w).flatMap(l => {
          // a hand-paid part's receipt is an uploaded picture, shown by itself below (handPaid), not as a PDF link
          const u = l.handPaidVia ? null : legReceiptUrl(w, l);
          return u ? [u] : [];
        })
      : [payoutReceiptUrl(p)].filter((u): u is string => !!u);
    for (const u of urls) if (!receipts.includes(u)) receipts.push(u);
  }
  const receiptPending =
    rail === 'paynow' && receipts.length === 0 && (outcome === 'pending' || outcome === 'inFlight');

  const handPaid = pieces
    ? legsOf(w).flatMap(l => {
        const url = l.handPaidVia && l.status === 'Completed' ? legReceiptUrl(w, l) : null;
        return url ? [{ id: l.id, url }] : [];
      })
    : [];

  const canWithdraw = (outcome === 'refused' || outcome === 'partial') && t.consistent && t.back > 0;
  return {
    rail,
    outcome,
    tone: TONE[outcome],
    title: titleOf(outcome, rail),
    line: lineOf(outcome, live, canWithdraw),
    live,
    steps,
    hero: heroOf(outcome, t, gross),
    rows: rowsOf(outcome, t, gross),
    receipts,
    receiptPending,
    handPaid,
    withdrawByPayNow: canWithdraw ? t.back : null,
    refunds: rail === 'paynow' ? [] : refundLines(w, outcome),
    arns: arnLines(w),
    receiptDownload: receiptDownloadable(w),
  };
}
