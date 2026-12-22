// Pay by hand: an admin pays ONE part of a new-style withdrawal outside Airwallex and uploads its receipt.
// Pure rules only: which parts may be offered, why a part is disabled (in plain words), what the form must hold.
// Nothing here moves money: zinc decides (and re-checks the gateway of a stuck part) when the form is sent.
import type { WithdrawalLegRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import { isPiecesFlow } from '../approval';
import { isSingleSource, legsOf } from './legs';

export type HandVia = 'paynow' | 'bank' | 'card_manual_refund';

/** zinc: a card part paid out as PayNow / bank cash needs a typed reason of at least this many characters */
export const CASH_OUT_NOTE_MIN = 10;
export const NOTE_MAX = 500;
/** a part still Processing after this long counts as stuck: the button is on it (zinc checks the gateway on click) */
export const STUCK_AFTER_MS = 24 * 60 * 60 * 1000;

const TERMINAL = new Set(['Completed', 'Rejected', 'Cancel']);
const GONE = new Set(['Completed', 'SwitchedToPayNow', 'Cancelled', 'Skipped', 'ReturnedToWallet']);

export type PartReason = 'frozen' | 'finance' | 'notPending' | 'approveStarted' | 'claimFirst' | 'notProven';

export type PartState = { kind: 'hidden' } | { kind: 'ready' } | { kind: 'disabled'; reason: PartReason };

const at = (v: string | null | undefined): number => {
  const t = v ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : NaN;
};

/**
 * Processing for more than a day. A card refund says when it was created; a PayNow transfer carries no start time in the
 * contract, so every Processing PayNow part is offered (zinc asks Airwallex first and refuses a payment that is paid or
 * still in flight, so offering it early can never pay twice).
 */
export function isStuck(leg: Pick<WithdrawalLegRes, 'status' | 'rail' | 'refund'>, now: Date): boolean {
  if (leg.status !== 'Processing') return false;
  if (leg.rail === 'PayNow') return true;
  const t = at((leg.refund as { createdAt?: string | null } | null | undefined)?.createdAt);
  return Number.isFinite(t) && now.getTime() - t > STUCK_AFTER_MS;
}

/**
 * Is this part offered, and if it is shown but cannot be used right now, why. Hidden = nothing to pay (done, returned,
 * not needed) or too early to call it stuck. A part that cannot be used stays VISIBLE and disabled with a reason.
 */
export function legHandPayState(w: WithdrawalRes, leg: WithdrawalLegRes, now: Date): PartState {
  if (!isPiecesFlow(w.principal)) return { kind: 'hidden' };
  const status = w.principal.status?.status ?? '';
  if (TERMINAL.has(status) || leg.absorbedByFee || GONE.has(leg.status)) return { kind: 'hidden' };
  const legs = legsOf(w);
  if (leg.lateSettlementOpen === true || legs.some(l => l.lateSettlementOpen === true))
    return { kind: 'disabled', reason: 'frozen' };
  if (leg.postSettlementFailure === true) return { kind: 'disabled', reason: 'finance' };
  if (leg.status === 'Pending') {
    if (status !== 'Pending') return { kind: 'disabled', reason: 'notPending' };
    const touched = (l: WithdrawalLegRes) =>
      l.handPaidVia == null &&
      (['Processing', 'Failed', 'ReturnedToWallet', 'SwitchedToPayNow'].includes(l.status) || !!l.payout || !!l.refund);
    if (legs.some(touched)) return { kind: 'disabled', reason: 'approveStarted' };
    return { kind: 'ready' };
  }
  if (leg.status === 'Failed') {
    if (leg.definitivelyFailed !== true) return { kind: 'disabled', reason: 'notProven' };
    // a failed single-source card leg goes back to the wallet by itself: claim it first (the claim button is on the leg)
    if (isSingleSource(w) && leg.rail === 'Card' && leg.manualClaimed !== true)
      return { kind: 'disabled', reason: 'claimFirst' };
    return { kind: 'ready' };
  }
  if (leg.status === 'Processing') return isStuck(leg, now) ? { kind: 'ready' } : { kind: 'hidden' };
  return { kind: 'hidden' };
}

export interface PayablePart {
  leg: WithdrawalLegRes;
  state: PartState;
}

/** Every part the dialog lists (ready or disabled), in leg order. */
export function payableParts(w: WithdrawalRes, now: Date): PayablePart[] {
  return legsOf(w)
    .map(leg => ({ leg, state: legHandPayState(w, leg, now) }))
    .filter(p => p.state.kind !== 'hidden');
}

/** The button in the Action card of a Pending withdrawal is always on screen; the dialog says what can be done. */
export function actionCardOffer(
  w: WithdrawalRes,
  now: Date,
): { show: boolean; enabled: boolean; reason: PartReason | 'nothing' | null } {
  if (!isPiecesFlow(w.principal)) return { show: false, enabled: false, reason: null };
  const status = w.principal.status?.status ?? '';
  if (TERMINAL.has(status)) return { show: false, enabled: false, reason: null };
  const parts = payableParts(w, now);
  const ready = parts.some(p => p.state.kind === 'ready');
  if (ready) return { show: true, enabled: true, reason: null };
  const first = parts.find(p => p.state.kind === 'disabled');
  const reason = first && first.state.kind === 'disabled' ? first.state.reason : 'nothing';
  // a Pending withdrawal always shows it (disabled, with the reason); a busy one only when a part is waiting
  return { show: status === 'Pending' || parts.length > 0, enabled: false, reason };
}

/** A small button on a leg that failed, needs attention or is stuck (always shown there, disabled when it cannot be used). */
export function showOnLeg(w: WithdrawalRes, leg: WithdrawalLegRes, now: Date): boolean {
  const s = legHandPayState(w, leg, now);
  if (s.kind === 'hidden') return false;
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
export function choicesFor(leg: Pick<WithdrawalLegRes, 'rail'>, owner: boolean): Choice[] {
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

export const emptyForm = (leg: Pick<WithdrawalLegRes, 'rail'>): PartForm => ({
  via: leg.rail === 'PayNow' ? 'paynow' : 'card_manual_refund',
  note: '',
  acknowledge: false,
  refundId: '',
  file: null,
});

export type FormError = 'via' | 'file' | 'refundId' | 'ack' | 'noteShort' | 'noteLong' | 'ownerOnly';

/** What is still missing before the part can be sent (zinc checks all of it again). Empty = ready to send. */
export function formErrors(leg: Pick<WithdrawalLegRes, 'rail'>, f: PartForm, owner: boolean): FormError[] {
  const errors: FormError[] = [];
  const choice = choicesFor(leg, owner).find(c => c.via === f.via);
  const asked = leg.rail === 'Card' && (f.via === 'paynow' || f.via === 'bank');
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
  leg: Pick<WithdrawalLegRes, 'rail'>,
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

export type DialogPart = { leg: WithdrawalLegRes; state: PartState | { kind: 'done' } };

/** What the dialog lists: parts already paid (shown as done, so progress is visible) and parts that can still be paid. */
export function dialogParts(w: WithdrawalRes, now: Date): DialogPart[] {
  if (!isPiecesFlow(w.principal)) return [];
  return legsOf(w)
    .filter(l => !l.absorbedByFee)
    .map(
      (leg): DialogPart => ({
        leg,
        state: leg.status === 'Completed' ? { kind: 'done' } : legHandPayState(w, leg, now),
      }),
    )
    .filter(p => p.state.kind !== 'hidden');
}

/** the plain-words i18n key of a disabled part's reason */
export const reasonKey = (reason: PartReason | 'nothing' | null): string =>
  `withdrawals.payByHand.reason.${reason ?? 'nothing'}`;

/** the i18n key of a form error (the fix the admin must make) */
export const errorKey = (e: FormError): string => `withdrawals.payByHand.error.${e}`;
