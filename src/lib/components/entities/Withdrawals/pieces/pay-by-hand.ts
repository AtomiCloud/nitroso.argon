// Pay by hand: an admin pays ONE part of a new-style withdrawal outside Airwallex and uploads its receipt.
// Two steps, like the manual claim: 1) "Start paying by hand" HOLDS the part for this admin (zinc reads Airwallex first
// for a stuck or failed part, and Approve, a cancel, a reject and every other admin leave the part alone while it is
// held); 2) pay it, then upload the receipt. Pure rules only: which parts may be started, why a part cannot be, what
// the form must hold. Nothing here moves money: zinc decides every step.
import type { WithdrawalLegRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import { isPiecesFlow } from '../approval';
import { cardMoneyOnPayNow, legsOf } from './legs';
import { problemCode, type ProblemLike } from './problem';

/** what the form rules need of a part: its rail, and whether its money is card money */
type CardMoneyLeg = Pick<WithdrawalLegRes, 'rail'> &
  Partial<Pick<WithdrawalLegRes, 'railChanged' | 'slices' | 'handHeld' | 'handHoldPaidVia' | 'handHoldCardMoney'>>;

export type HandVia = 'paynow' | 'bank' | 'card_manual_refund';

/** zinc: a card part paid out as PayNow / bank cash needs a typed reason of at least this many characters */
export const CASH_OUT_NOTE_MIN = 10;
export const NOTE_MAX = 500;

const TERMINAL = new Set(['Completed', 'Rejected', 'Cancel']);
const GONE = new Set(['Completed', 'SwitchedToPayNow', 'Cancelled', 'Skipped', 'ReturnedToWallet']);

/** who is looking: the signed-in admin's id (a hold names the admin by id) and whether they are an owner */
export interface Viewer {
  id: string | null;
  owner: boolean;
  /** zinc's App:PayByHand:Enabled (settings/current). Only an explicit false switches it off here (zinc answers anyway). */
  switchedOn?: boolean;
}
export const NO_VIEWER: Viewer = { id: null, owner: false };

export type PartReason =
  | 'frozen'
  | 'finance'
  | 'notPending'
  | 'approveStarted'
  | 'notProven'
  | 'heldOther'
  /** zinc's server switch is off (it is turned on once every zinc pod is new) */
  | 'switchedOff'
  /** card money Approve would not send as cash: only an owner may pay it out */
  | 'ownerOnly';

/** a hold older than this is flagged: the admin may have paid, so it never expires by itself */
export const HELD_STALE_MS = 24 * 60 * 60 * 1000;

/**
 * The server's own decision, kept in the hold since Start: does holding this PayNow part pay card money out as cash? zinc
 * reads that stored decision back when the receipt is recorded (never the slices as they are by then), so the receipt form of
 * a held part follows it too, whatever the slices look like now. null when the part is a card part (its way of paying decides
 * there), is not held (a left-over value is never read), or its hold has none (a legacy hold, an older zinc): the part is
 * then read as it is now, which is what zinc does then as well.
 */
export const cardMoneyHeld = (leg: CardMoneyLeg): boolean | null =>
  leg.rail === 'PayNow' && leg.handHeld === true && typeof leg.handHoldCardMoney === 'boolean'
    ? leg.handHoldCardMoney
    : null;

/**
 * A PayNow part funded by card money (any card slice, e.g. one a card part was switched onto, or one Approve refused as
 * leg_rail_changed) is a cash-out of card money, whatever rail it is on: owner only, with the red warning, the tick and a
 * typed reason. zinc decides this itself, fresh from the slices, at Start, and keeps the decision with the hold: a held part
 * goes by that (`cardMoneyHeld`), a free part by its slices.
 */
export const needsOwner = (leg: CardMoneyLeg): boolean => cardMoneyHeld(leg) ?? cardMoneyOnPayNow(leg);

/** is paying this part this way a cash-out of card money? */
export const isCashOutVia = (leg: CardMoneyLeg, via: string): boolean =>
  leg.rail === 'Card' ? via === 'paynow' || via === 'bank' : needsOwner(leg);

export const isHeldStale = (leg: Pick<WithdrawalLegRes, 'handHeld' | 'handHeldAt'>, now: Date): boolean => {
  const t = at(leg.handHeldAt);
  return leg.handHeld === true && Number.isFinite(t) && now.getTime() - t > HELD_STALE_MS;
};

/** how many withdrawals on screen hold a part for a hand payment, and how many of those for more than a day */
export function summariseHolds(ws: (WithdrawalRes | null | undefined)[], now: Date): { held: number; stale: number } {
  let held = 0;
  let stale = 0;
  for (const w of ws) {
    const legs = w ? legsOf(w).filter(l => l.handHeld === true) : [];
    if (legs.length === 0) continue;
    held++;
    if (legs.some(l => isHeldStale(l, now))) stale++;
  }
  return { held, stale };
}

/** zinc refuses Reject and Cancel while a part is held for a hand payment (an admin may be paying it now): the screens say so up front */
export const heldBlocksActions = (legs: ReadonlyArray<{ handHeld?: boolean | null }> | null | undefined): boolean =>
  (legs ?? []).some(l => l.handHeld === true);
/** i18n key of the one-line reason shown under a disabled Reject / Cancel */
export const HELD_BLOCKS_KEY = 'withdrawals.payByHand.heldBlocksActions';

export type PartState =
  | { kind: 'hidden' }
  /** can be STARTED (taken for this admin) */
  | { kind: 'ready' }
  /** held by the viewer: pay it, then upload the receipt (or release it) */
  | { kind: 'holding' }
  /** held by somebody else: only they (or an owner) can release it */
  | { kind: 'heldByOther'; by: string | null; canRelease: boolean }
  | { kind: 'disabled'; reason: PartReason };

const at = (v: string | null | undefined): number => {
  const t = v ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : NaN;
};

/**
 * A Processing part may be paid by hand only from `handPayableFrom` (zinc: a day after Airwallex was asked to send it;
 * before that Airwallex may still pay it) and only if Airwallex did not pay it (zinc reads the gateway on Start).
 * Without that time (an older zinc, or nothing to count from) it is never offered.
 */
export function isStuck(leg: Pick<WithdrawalLegRes, 'status' | 'handPayableFrom'>, now: Date): boolean {
  if (leg.status !== 'Processing') return false;
  const from = at(leg.handPayableFrom);
  return Number.isFinite(from) && now.getTime() >= from;
}

/**
 * What can be done with this part now. Hidden = nothing to pay (done, returned, not needed) or too early to call it
 * stuck. A part that cannot be used stays VISIBLE and disabled with a reason.
 */
export function legHandPayState(
  w: WithdrawalRes,
  leg: WithdrawalLegRes,
  now: Date,
  viewer: Viewer = NO_VIEWER,
): PartState {
  if (!isPiecesFlow(w.principal)) return { kind: 'hidden' };
  const status = w.principal.status?.status ?? '';
  if (TERMINAL.has(status) || leg.absorbedByFee || GONE.has(leg.status)) return { kind: 'hidden' };
  // a held part keeps its upload form and Release whatever the switch says (zinc: only START obeys the switch)
  if (leg.handHeld === true) {
    if (viewer.id != null && leg.handHeldBy === viewer.id) return { kind: 'holding' };
    return { kind: 'heldByOther', by: leg.handHeldBy ?? null, canRelease: viewer.owner };
  }
  if (viewer.switchedOn === false) return { kind: 'disabled', reason: 'switchedOff' };
  const legs = legsOf(w);
  if (leg.lateSettlementOpen === true || legs.some(l => l.lateSettlementOpen === true))
    return { kind: 'disabled', reason: 'frozen' };
  if (leg.postSettlementFailure === true) return { kind: 'disabled', reason: 'finance' };
  if (leg.status === 'Pending') {
    // zinc: an untouched part (nothing sent, no attempt) is guarded by its OWN row under the lock, whatever happened to
    // its siblings and whether the withdrawal is Pending or Processing: Approve claims every non-held Pending part at once
    if (!!leg.payout || !!leg.refund) return { kind: 'disabled', reason: 'approveStarted' };
    if (needsOwner(leg) && !viewer.owner) return { kind: 'disabled', reason: 'ownerOnly' };
    return { kind: 'ready' };
  }
  if (leg.status === 'Failed') {
    // zinc takes the hold only after Airwallex confirmed the failure (and a hold suppresses the automatic return)
    if (leg.definitivelyFailed !== true) return { kind: 'disabled', reason: 'notProven' };
    // card money paid out as cash is for owners: the same rule as a Pending part (zinc answers 403 to a plain admin at Start)
    return needsOwner(leg) && !viewer.owner ? { kind: 'disabled', reason: 'ownerOnly' } : { kind: 'ready' };
  }
  if (leg.status === 'Processing') {
    if (!isStuck(leg, now)) return { kind: 'hidden' };
    return needsOwner(leg) && !viewer.owner ? { kind: 'disabled', reason: 'ownerOnly' } : { kind: 'ready' };
  }
  return { kind: 'hidden' };
}

export interface PayablePart {
  leg: WithdrawalLegRes;
  state: PartState;
}

/** Every part the dialog lists (anything but hidden), in leg order. */
export function payableParts(w: WithdrawalRes, now: Date, viewer: Viewer = NO_VIEWER): PayablePart[] {
  return legsOf(w)
    .map(leg => ({ leg, state: legHandPayState(w, leg, now, viewer) }))
    .filter(p => p.state.kind !== 'hidden');
}

/** The button in the Action card of a Pending withdrawal is always on screen; the dialog says what can be done. */
export function actionCardOffer(
  w: WithdrawalRes,
  now: Date,
  viewer: Viewer = NO_VIEWER,
): { show: boolean; enabled: boolean; reason: PartReason | 'nothing' | null } {
  if (!isPiecesFlow(w.principal)) return { show: false, enabled: false, reason: null };
  const status = w.principal.status?.status ?? '';
  if (TERMINAL.has(status)) return { show: false, enabled: false, reason: null };
  const parts = payableParts(w, now, viewer);
  // a part the viewer holds keeps the button live so the receipt can be uploaded; so does a hold an owner may release
  // (with the switch off a free part reads 'disabled: switchedOff', so only holds are live then)
  const live = parts.some(
    p =>
      p.state.kind === 'ready' || p.state.kind === 'holding' || (p.state.kind === 'heldByOther' && p.state.canRelease),
  );
  if (live) return { show: true, enabled: true, reason: null };
  if (viewer.switchedOn === false)
    return { show: status === 'Pending' || parts.length > 0, enabled: false, reason: 'switchedOff' };
  const first = parts.find(p => p.state.kind === 'disabled' || p.state.kind === 'heldByOther');
  const reason: PartReason | 'nothing' =
    first?.state.kind === 'disabled'
      ? first.state.reason
      : first?.state.kind === 'heldByOther'
        ? 'heldOther'
        : 'nothing';
  // a Pending withdrawal always shows it (disabled, with the reason); a busy one only when a part is waiting
  return { show: status === 'Pending' || parts.length > 0, enabled: false, reason };
}

/** A small button on a leg that failed, is stuck or needs attention, and on any part that is held (always shown there). */
export function showOnLeg(w: WithdrawalRes, leg: WithdrawalLegRes, now: Date, viewer: Viewer = NO_VIEWER): boolean {
  const s = legHandPayState(w, leg, now, viewer);
  if (s.kind === 'hidden') return false;
  if (s.kind === 'holding' || s.kind === 'heldByOther') return true;
  return (
    leg.status === 'Failed' ||
    leg.status === 'Processing' ||
    leg.lateSettlementOpen === true ||
    leg.railChanged === true
  );
}

export interface Choice {
  via: HandVia;
  /** a card part paid out as cash: owner only, red warning, tick and a typed reason */
  cashOut: boolean;
}

/**
 * How this part may be paid. A PayNow part: PayNow or bank. A card part: refunded to the same card by hand (any admin);
 * paying the card money out as PayNow / bank cash is OWNER only (zinc answers 403 to anyone else).
 */
export function choicesFor(leg: CardMoneyLeg, owner: boolean): Choice[] {
  const all = allChoicesFor(leg, owner);
  // a HELD part keeps the way declared at Start: only choices of the same class (zinc refuses the other class at Submit).
  // A legacy hold (no declared way) offers everything: zinc decides.
  const held = heldVia(leg);
  return held ? all.filter(c => sameClass(c.via, held)) : all;
}

/** the way of paying declared at Start, while the part is held; null = not held, or a legacy hold without one */
export const heldVia = (leg: CardMoneyLeg): HandVia | null =>
  leg.handHeld === true &&
  (leg.handHoldPaidVia === 'paynow' || leg.handHoldPaidVia === 'bank' || leg.handHoldPaidVia === 'card_manual_refund')
    ? leg.handHoldPaidVia
    : null;

/** paynow + bank are one class (cash), a card refund is its own */
export const sameClass = (a: HandVia, b: HandVia): boolean =>
  (a === 'card_manual_refund') === (b === 'card_manual_refund');

function allChoicesFor(leg: CardMoneyLeg, owner: boolean): Choice[] {
  // card money Approve refuses to pay as cash: a cash-out, owner only
  if (needsOwner(leg))
    return owner
      ? [
          { via: 'paynow', cashOut: true },
          { via: 'bank', cashOut: true },
        ]
      : [];
  if (leg.rail === 'PayNow')
    return [
      { via: 'paynow', cashOut: false },
      { via: 'bank', cashOut: false },
    ];
  const choices: Choice[] = [{ via: 'card_manual_refund', cashOut: false }];
  if (owner) choices.push({ via: 'paynow', cashOut: true }, { via: 'bank', cashOut: true });
  return choices;
}

export interface PartForm {
  via: HandVia | '';
  note: string;
  acknowledge: boolean;
  refundId: string;
  file: File | null;
}

// no default way of paying: zinc round 4 wants it chosen on purpose BEFORE Start
// (a held part starts from the way declared at Start, so a reload of the dialog shows it)
export const emptyForm = (leg?: CardMoneyLeg): PartForm => ({
  via: (leg && heldVia(leg)) || '',
  note: '',
  acknowledge: false,
  refundId: '',
  file: null,
});

export type FormError = 'via' | 'file' | 'refundId' | 'ack' | 'noteShort' | 'noteLong' | 'ownerOnly';

/** What is still missing before the part can be sent (zinc checks all of it again). Empty = ready to send. */
export function formErrors(leg: CardMoneyLeg, f: PartForm, owner: boolean): FormError[] {
  const errors: FormError[] = [];
  const choice = choicesFor(leg, owner).find(c => c.via === f.via);
  const asked = isCashOutVia(leg, f.via);
  if (!choice) {
    errors.push(asked && !owner ? 'ownerOnly' : 'via');
    return errors;
  }
  if (!f.file) errors.push('file');
  const note = f.note.trim();
  if (note.length > NOTE_MAX) errors.push('noteLong');
  if (f.via === 'card_manual_refund' && f.refundId.trim() === '') errors.push('refundId');
  if (choice.cashOut) {
    if (!f.acknowledge) errors.push('ack');
    if (note.length < CASH_OUT_NOTE_MIN) errors.push('noteShort');
  }
  return errors;
}

/** The multipart fields zinc reads (the file goes separately). Text is trimmed; a card refund sends no ack. */
export function formFields(
  leg: CardMoneyLeg,
  f: PartForm,
  owner: boolean,
): {
  paidVia: HandVia;
  note?: string;
  acknowledgeCardCashOut: boolean;
  refundId?: string;
} {
  const choice = choicesFor(leg, owner).find(c => c.via === f.via);
  const note = f.note.trim();
  return {
    paidVia: f.via as HandVia,
    ...(note ? { note } : {}),
    acknowledgeCardCashOut: choice?.cashOut === true && f.acknowledge,
    ...(f.via === 'card_manual_refund' ? { refundId: f.refundId.trim() } : {}),
  };
}

/** i18n key of "Paid by hand via ..." for a hand-paid part */
export const viaLabelKey = (via: string | null | undefined): string | null =>
  via === 'paynow' || via === 'bank' || via === 'card_manual_refund' ? `withdrawals.payByHand.via.${via}` : null;

export type DialogPart = { leg: WithdrawalLegRes; state: PartState | { kind: 'done'; hand: boolean } };

/**
 * What the dialog lists: parts already paid (shown as done, so progress is visible; "by hand" only when an admin paid
 * it by hand, plain "paid" when Airwallex did) and every part that can still be started, held or is blocked.
 */
export function dialogParts(w: WithdrawalRes, now: Date, viewer: Viewer = NO_VIEWER): DialogPart[] {
  if (!isPiecesFlow(w.principal)) return [];
  return legsOf(w)
    .filter(l => !l.absorbedByFee)
    .map(
      (leg): DialogPart => ({
        leg,
        state:
          leg.status === 'Completed' ? { kind: 'done', hand: !!leg.handPaidVia } : legHandPayState(w, leg, now, viewer),
      }),
    )
    .filter(p => p.state.kind !== 'hidden');
}

/**
 * "N of M parts paid" of the parts the dialog lists: a part counts once it is Completed, paid by hand OR by Airwallex.
 * Computed from the SAME list the rows are drawn from, in the same render, so the counter can never disagree with a row.
 */
export function partsProgress(parts: DialogPart[]): { done: number; total: number } {
  return {
    done: parts.filter(p => p.state.kind === 'done' || p.leg.status === 'Completed').length,
    total: parts.length,
  };
}

/** the plain-words i18n key of a disabled part's reason */
export const reasonKey = (reason: PartReason | 'nothing' | null): string =>
  `withdrawals.payByHand.reason.${reason ?? 'nothing'}`;

/** the i18n key of a form error (the fix the admin must make) */
export const errorKey = (e: FormError): string => `withdrawals.payByHand.error.${e}`;

/** zinc: a reason of at least this many characters closes a part Airwallex paid after it had failed */
export const RESOLVE_NOTE_MIN = 10;
export const resolveNoteOk = (note: string): boolean => {
  const n = note.trim().length;
  return n >= RESOLVE_NOTE_MIN && n <= NOTE_MAX;
};

/**
 * zinc round 3: a retained card refund was asked for but Airwallex lists none (its existence is UNKNOWN). Only an OWNER may resolve past
 * it: they state they checked the Airwallex dashboard (the red warning), retype the exact request key and give a reason of 10+ characters.
 * zinc re-checks every word (403 owner_only, override_key_mismatch, override_reason_required, refund_outcome_changed).
 */
export interface UnknownRefundOverride {
  /** the part has an unknown refund */
  unknown: boolean;
  /** the request key to show and to retype */
  key: string | null;
  /** a plain admin: told why they cannot continue */
  ownerOnly: boolean;
  /** the owner may press Resolve: key retyped exactly, reason long enough */
  ready: boolean;
}
export const unknownRefundOverride = (
  leg: Pick<WithdrawalLegRes, 'unknownRefundRequestKey'>,
  viewerOwner: boolean,
  note: string,
  typedKey: string,
): UnknownRefundOverride => {
  const key = leg.unknownRefundRequestKey?.trim() || null;
  if (key == null) return { unknown: false, key: null, ownerOnly: false, ready: false };
  return {
    unknown: true,
    key,
    ownerOnly: !viewerOwner,
    ready: viewerOwner && typedKey.trim() === key && resolveNoteOk(note),
  };
};

/**
 * A held PayNow part whose FAILED transfer Airwallex PAID after all: zinc parks it for finance (a post-settlement failure whose payout
 * says PAID / SETTLED; a genuine PAID-then-FAILED says FAILED and is not this). An owner closes it with a reason.
 */
export const isPaidAfterFailure = (
  leg: Pick<WithdrawalLegRes, 'rail' | 'status' | 'postSettlementFailure' | 'payout'>,
): boolean =>
  leg.rail === 'PayNow' &&
  leg.status === 'Failed' &&
  leg.postSettlementFailure === true &&
  ['PAID', 'SETTLED'].includes((leg.payout?.gatewayStatus ?? '').toUpperCase());

/**
 * The whole parked family of a held PayNow part (zinc IsParkedHeldPayNow): a post-settlement failure on a part an admin still holds.
 * The word on the payout says which: PAID / SETTLED (Airwallex paid it after it had failed) or FAILED (paid, then failed AGAIN). An owner
 * resolves both after a fresh Airwallex read; a normal post-settlement failure has no hold and stays finance's.
 */
export const isParkedHeldPayNow = (
  leg: Pick<WithdrawalLegRes, 'rail' | 'status' | 'postSettlementFailure' | 'handHeld' | 'payout'>,
): boolean =>
  leg.rail === 'PayNow' &&
  leg.status === 'Failed' &&
  leg.postSettlementFailure === true &&
  leg.handHeld === true &&
  leg.payout?.postSettlementFailure === true;

// ---- Step 1 (Start) now carries the decision: zinc round 4 wants the way of paying (and, for a card-money cash-out, the
// owner's tick and reason) BEFORE the hold, never after the admin paid. The same form feeds Start and the receipt.

export type StartError = 'via' | 'ack' | 'noteShort' | 'noteLong' | 'ownerOnly';

/** What is missing before Start can be pressed: the way of paying, and for a card-money cash-out the owner's tick + reason (10+). */
export function startErrors(leg: CardMoneyLeg, f: PartForm, owner: boolean): StartError[] {
  const choice = choicesFor(leg, owner).find(c => c.via === f.via);
  if (!choice) return [isCashOutVia(leg, f.via) && !owner ? 'ownerOnly' : 'via'];
  const errors: StartError[] = [];
  if (choice.cashOut) {
    const note = f.note.trim();
    if (!f.acknowledge) errors.push('ack');
    if (note.length < CASH_OUT_NOTE_MIN) errors.push('noteShort');
    if (note.length > NOTE_MAX) errors.push('noteLong');
  }
  return errors;
}

/** What Start sends: always paidVia; a card-money cash-out also the tick and the trimmed reason (zinc re-checks both at Submit). */
export function startFields(
  leg: CardMoneyLeg,
  f: PartForm,
  owner: boolean,
): { paidVia: HandVia; acknowledgeCardCashOut?: boolean; note?: string } {
  const choice = choicesFor(leg, owner).find(c => c.via === f.via);
  const note = f.note.trim();
  return {
    paidVia: f.via as HandVia,
    ...(choice?.cashOut === true ? { acknowledgeCardCashOut: f.acknowledge, ...(note ? { note } : {}) } : {}),
  };
}

/** i18n key of a Start error */
export const startErrorKey = (e: StartError): string => `withdrawals.payByHand.error.${e}`;

/**
 * zinc round 5 (1b): the receipt step of a hold. A submit refused for one of these EVIDENCE reasons keeps the hold on the server and writes
 * nothing, but the admin may ALREADY have paid cash outside: the screen says "do not pay again, keep the receipt, finance resolves it first".
 * (A refusal for any other reason, a validation 400 for one, never says it.)
 */
export const RECEIPT_EVIDENCE_CODES = [
  'card_funding_not_backed',
  'card_funding_unverified',
  'hand_pay_evidence_changed',
  'withdrawals_frozen',
  'funding_frozen',
  'airwallex_already_paid',
  'airwallex_in_flight',
  'leg_unverified',
  'late_check_unavailable',
  'refund_failed',
  'refund_outcome_changed',
] as const;

export const isReceiptEvidenceRefusal = (e: ProblemLike | null | undefined): boolean => {
  const code = problemCode(e);
  return code != null && (RECEIPT_EVIDENCE_CODES as readonly string[]).includes(code);
};

/**
 * zinc round 6 (B4): a HELD part with a finance incident (a late settlement open on it or a sibling, a failure after settlement, a parked part)
 * never says "Pay it now": paying it again could pay the customer twice. The hold stays visible with a finance warning; the receipt step stays
 * (record the receipt after finance has resolved it). Decided from the withdrawal as read now, so a fresh open and a reload say the same.
 */
export const heldIncident = (w: WithdrawalRes, leg: WithdrawalLegRes): boolean =>
  leg.handHeld === true &&
  (leg.lateSettlementOpen === true ||
    legsOf(w).some(l => l.lateSettlementOpen === true) ||
    leg.postSettlementFailure === true ||
    leg.payout?.postSettlementFailure === true);
