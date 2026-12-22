import { CARD_REFUND_MAX_DAYS } from './waiting-window';
import { z } from 'zod';
import { formatSgd, formatStandalone, type SupportedLocale } from '$lib/i18n';
import { roundToEvenCents } from '$lib/api/rounding';
import { isServerRejection } from '$lib/problem-message';
import { belowMinimum, resolveMinimum } from './minimum';
import { isDefinitiveRejection, type ProblemLike } from './pieces/problem';
import type { ProblemDetails } from '../../../../errors/problem_details';
import type {
  CreateWithdrawalReq,
  RefundablePoolRes,
  WithdrawalRecordRes,
  WithdrawalPrincipalRes,
  WithdrawalRefundRes,
  WithdrawalRes,
  WithdrawalSettingsRes,
} from '$lib/api/core/data-contracts';

/**
 * The two withdrawal rails zinc supports (zinc PR #36): "CardRefund" refunds
 * the money back onto the cards that funded the wallet (fragmented,
 * oldest-first, capped by the refundable pool); "PayNow" is the original
 * payout to an 8-digit PayNow mobile number.
 */
export type WithdrawalMethod = 'CardRefund' | 'PayNow';

/**
 * zinc's defaults when no withdrawal-settings row exists (and our fallback
 * when GET settings/current fails — the server re-enforces the real policy on
 * create, so an optimistic default only ever costs a clean server rejection).
 */
export const DEFAULT_WITHDRAWAL_SETTINGS: WithdrawalSettingsRes = {
  cardRefundEnabled: true,
  payNowMode: 'FallbackOnly',
  sweepEnabled: false,
};

/**
 * How each method option should render given the platform policy and the
 * user's live input.
 *
 * - card: 'selectable' | 'disabled' | 'empty' — the card option always stays
 *   visible. 'disabled' = the policy turns card refunds off (note: currently
 *   unavailable). 'empty' = the policy allows it but the user has nothing
 *   refundable to a card (pool loaded and 0 — zinc sums an empty set of card
 *   payments to 0) AND PayNow is open as the alternative, so the card option is
 *   greyed out with a "no refundable card payments" note instead of being a
 *   dead-end selection.
 * - payNow: 'selectable' | 'locked' | 'hidden' — mode Disabled hides the
 *   option entirely; FallbackOnly renders it 'locked' (disabled, with a note)
 *   until zinc would take the typed amount. Since zinc #145 the server sends
 *   the exact room (`payNowRoom`): PayNow opens for 0 < amount <= max(room,
 *   money a card refused). An older zinc sends no room, and the old rule
 *   stays: open once the amount strictly exceeds the refundable pool. A pool
 *   of 0 can never cover any valid (> 0) amount, so FallbackOnly PayNow opens
 *   straight away in that case — no need to type an amount first.
 * - unavailable: no method can ever be selected (card off + PayNow hidden) —
 *   the dialog shows a "withdrawals are currently unavailable" alert and
 *   blocks submission.
 */
export interface MethodAvailability {
  card: 'selectable' | 'disabled' | 'empty';
  payNow: 'selectable' | 'locked' | 'hidden';
  unavailable: boolean;
}

/**
 * What GET Withdrawal/refundable/{userId} says about classic PayNow (zinc #145). Both fields are absent on an older
 * zinc, and then the form keeps the old rule (PayNow opens once the amount is above the card pool).
 */
export type PayNowRoomInput = Pick<RefundablePoolRes, 'payNowRoom' | 'refundRejectedByCard'>;

const toWholeCents = (v: number) => Math.round(v * 100);

/**
 * The most a classic PayNow withdrawal may take under FallbackOnly (SGD, whole cents), or null when the room rule
 * does not apply: an older zinc (no payNowRoom), or a mode other than FallbackOnly (Enabled and Disabled keep
 * their plain behaviour; zinc enforces the rest on create). Money a card refused is always PayNow-able on top of
 * the room, so the ceiling is the larger of the two — the same pair of rules zinc checks on create.
 */
export function payNowCeiling(
  settings: Pick<WithdrawalSettingsRes, 'payNowMode'>,
  room: PayNowRoomInput | null | undefined,
): number | null {
  if (settings.payNowMode === 'Enabled' || settings.payNowMode === 'Disabled') return null;
  const r = room?.payNowRoom;
  if (typeof r !== 'number' || !Number.isFinite(r)) return null;
  const refused = room?.refundRejectedByCard;
  const refusedOk = typeof refused === 'number' && Number.isFinite(refused) ? refused : 0;
  // floor to the cent: never promise a fraction of a cent zinc would refuse
  return Math.max(0, Math.floor(Math.max(r, refusedOk) * 100 + 1e-6)) / 100;
}

/** True when a valid typed amount is above the ceiling (a ceiling of null never is). */
export function amountAboveCeiling(ceiling: number | null, amount: number): boolean {
  return ceiling != null && Number.isFinite(amount) && amount > 0 && toWholeCents(amount) > toWholeCents(ceiling);
}

/**
 * Pure policy → UI-availability mapping, recomputed on every amount keystroke
 * so the FallbackOnly unlock is live. `pool` is null while the refundable
 * pool is loading or failed to load: fallback PayNow then stays locked and the
 * card option stays selectable (we cannot prove the pool is empty or
 * insufficient; the server would reject anyway) — so nothing flips while the
 * pool loads. An unrecognized payNowMode is treated as FallbackOnly — zinc's
 * default and the most conservative visible option (never shows an always-on
 * PayNow, never hides a rail the server might allow).
 */
export function methodAvailability(
  settings: Pick<WithdrawalSettingsRes, 'cardRefundEnabled' | 'payNowMode'>,
  pool: number | null,
  amount: number,
  room?: PayNowRoomInput | null,
): MethodAvailability {
  // loaded and nothing refundable to a card (a user with no card payments
  // in the window gets exactly 0 from zinc)
  const noCardMoney = pool != null && pool <= 0;

  let payNow: MethodAvailability['payNow'];
  if (settings.payNowMode === 'Enabled') {
    payNow = 'selectable';
  } else if (settings.payNowMode === 'Disabled') {
    payNow = 'hidden';
  } else {
    // FallbackOnly (and unknown modes)
    const ceiling = payNowCeiling(settings, room);
    if (ceiling != null) {
      // zinc #145: PayNow may take only the money the cards cannot take (plus money a card refused), so it opens
      // for 0 < amount <= ceiling. With no amount typed yet it is open only when no card money is refundable at all
      // (PayNow is then the only way out and the default); a ceiling of 0 never opens
      const typed = Number.isFinite(amount) && amount > 0;
      payNow = ceiling > 0 && (typed ? !amountAboveCeiling(ceiling, amount) : noCardMoney) ? 'selectable' : 'locked';
    } else {
      // older zinc: unlocked once the typed amount strictly exceeds the known pool — the strict inequality zinc used
      // then — or straight away when the pool is empty (every valid amount exceeds 0)
      const exceeds = pool != null && Number.isFinite(amount) && amount > pool;
      payNow = noCardMoney || exceeds ? 'selectable' : 'locked';
    }
  }

  // card is only greyed out for an empty pool when PayNow is there to take
  // over; with PayNow hidden the card stays the (explained, blocked) option
  const card = !settings.cardRefundEnabled
    ? 'disabled'
    : noCardMoney && payNow === 'selectable'
      ? 'empty'
      : 'selectable';

  return { card, payNow, unavailable: card === 'disabled' && payNow === 'hidden' };
}

/**
 * Reconcile the selected method with (re)computed availability. Returns the
 * method to select and whether to announce a flip back to card.
 *
 * - PayNow selected, then the amount drops back within the pool (or PayNow
 *   turns off): flip back to card; announced only when it was the live
 *   fallback unlock re-locking (amount lowered) — not a mode/policy change.
 * - card selected but not selectable (policy off, or nothing refundable to a
 *   card) while PayNow is open: move over to PayNow — this is what makes
 *   PayNow the default when the pool is empty.
 * - otherwise the user's choice stands (never silently switched).
 */
export function reconcileMethod(
  method: WithdrawalMethod,
  a: MethodAvailability,
): { method: WithdrawalMethod; announceBackToCard: boolean } {
  if (method === 'PayNow' && a.payNow !== 'selectable' && a.card === 'selectable') {
    return { method: 'CardRefund', announceBackToCard: a.payNow === 'locked' };
  }
  if (method === 'CardRefund' && a.card !== 'selectable' && a.payNow === 'selectable') {
    return { method: 'PayNow', announceBackToCard: false };
  }
  return { method, announceBackToCard: false };
}

/**
 * Whether the selected method can be submitted at all (independent of the
 * form fields). Card additionally needs the refundable pool loaded and
 * positive; when it is 0 or failed to load the submit stays blocked (unless
 * PayNow is selected instead).
 */
export function methodSubmittable(method: WithdrawalMethod, a: MethodAvailability, pool: number | null): boolean {
  return method === 'CardRefund' ? a.card === 'selectable' && pool != null && pool > 0 : a.payNow === 'selectable';
}

export const LEGAL_NAME_MIN = 2;
export const LEGAL_NAME_MAX = 140;
// letters in any script (with their combining marks), plain spaces and
// . , ' - only, at least one letter. Deliberately narrower than the admin
// payee rule (no / @ & ( )): this is a person typing their own bank-account
// name, and zinc's rule (a superset) re-validates it.
const LEGAL_NAME_CHARS = /^[\p{L}\p{M} .,'-]+$/u;
const HAS_LETTER = /\p{L}/u;

export type LegalNameError = 'required' | 'tooShort' | 'tooLong' | 'invalidChars';

/** Trim and collapse any run of whitespace to one space: " Tan \t Ah  Kow " → "Tan Ah Kow". */
export function normalizePayeeName(name: string | null | undefined): string {
  return (name ?? '').trim().replace(/\s+/g, ' ');
}

/**
 * The PayNow user's own full legal name (as on their bank account), checked
 * after normalizing (trim + collapse whitespace): 2–140 characters of letters
 * (any script, combining marks allowed), spaces and . , ' - with at least
 * one letter. Returns null when valid; the server re-validates.
 */
export function validateLegalName(name: string | null | undefined): LegalNameError | null {
  const v = normalizePayeeName(name);
  if (v.length === 0) return 'required';
  if (v.length < LEGAL_NAME_MIN) return 'tooShort';
  if (v.length > LEGAL_NAME_MAX) return 'tooLong';
  if (!LEGAL_NAME_CHARS.test(v) || !HAS_LETTER.test(v)) return 'invalidChars';
  return null;
}

/**
 * Build the create-withdrawal form schema for the selected method, with its
 * validation messages localized for `locale` (same standalone-formatter
 * pattern as `Wallets/transfer.ts` — no Svelte store access in plain `.ts`).
 *
 * - PayNow: amount + a mandatory 8-digit PayNow number + the user's full
 *   legal name (see validateLegalName), output normalized (trimmed,
 *   whitespace collapsed) so it is sent exactly as validated.
 * - CardRefund: amount only (the PayNow field is hidden), additionally capped
 *   at the user's refundable `pool` when it is known (`null` = still loading /
 *   failed to load — the component blocks submission separately, so the
 *   schema simply omits the pool bound rather than failing on a guess).
 *
 * The server re-validates everything; these bounds only exist for instant
 * feedback.
 */
export function makeCreateWithdrawalSchema(
  locale: SupportedLocale,
  opts: { usable: number; method: WithdrawalMethod; pool: number | null; minimum?: number | null },
): z.ZodType<{ amount: number; payNowNumber?: string; payeeName?: string }, z.ZodTypeDef, unknown> {
  // NOTE on the casts below: with this repo's `strictNullChecks: false`, zod
  // infers every object field as optional at the TYPE level even though the
  // schemas genuinely require them at runtime (z.coerce.number() rejects
  // undefined; the PayNow regex rejects a missing string). The explicit
  // return type restores the honest output shape for callers.
  const t = (key: string, values?: Record<string, string | number>) =>
    formatStandalone(`withdrawals.create.${key}`, { locale, values });
  const minimum = resolveMinimum(opts.minimum);

  const amount = z.coerce
    .number()
    .gt(0, t('amountGreaterThanZero'))
    .max(opts.usable, t('amountExceedsBalance'))
    .finite(t('amountFinite'))
    // zinc #107: at least the minimum, unless it is the wallet's WHOLE usable balance (a leftover is never stranded)
    .refine(v => !belowMinimum(v, opts.usable, minimum), {
      message: t('amountBelowMinimum', { minimum: formatSgd(minimum, locale) }),
    });

  if (opts.method === 'CardRefund') {
    const pool = opts.pool;
    // pool bound applied at the object level (path: amount) so the field
    // itself stays a plain number schema in both branches
    return z.object({ amount }).refine(v => pool == null || v.amount <= pool, {
      message: t('amountExceedsPool'),
      path: ['amount'],
    }) as unknown as z.ZodType<{ amount: number }, z.ZodTypeDef, unknown>;
  }

  const payeeName = z
    .string({ required_error: t('payeeName.required'), invalid_type_error: t('payeeName.required') })
    .transform(normalizePayeeName)
    .superRefine((v, ctx) => {
      const err = validateLegalName(v);
      if (err) ctx.addIssue({ code: z.ZodIssueCode.custom, message: t(`payeeName.${err}`) });
    });

  return z.object({
    amount,
    payNowNumber: z.string().regex(/^\d{8}$/, t('invalidPayNow')),
    payeeName,
  }) as unknown as z.ZodType<{ amount: number; payNowNumber: string; payeeName: string }, z.ZodTypeDef, unknown>;
}

/**
 * Assemble the POST body for the selected method. CardRefund must NOT carry a
 * payNowNumber or payeeName (zinc rejects the number; the name is a PayNow
 * payout detail); PayNow always sends both, the name normalized. The method
 * is sent explicitly in both cases even though zinc defaults an omitted
 * method to PayNow — explicit beats rollout-compat defaulting.
 */
export function toCreateWithdrawalReq(
  method: WithdrawalMethod,
  v: { amount: number; payNowNumber?: string; payeeName?: string },
): CreateWithdrawalReq {
  return method === 'CardRefund'
    ? { amount: v.amount, method: 'CardRefund' }
    : {
        amount: v.amount,
        payNowNumber: v.payNowNumber,
        payeeName: normalizePayeeName(v.payeeName),
        method: 'PayNow',
      };
}

/**
 * Whether a withdrawal record is a card refund. Responses predating the
 * method field (rollout compat) can only be PayNow withdrawals, so a missing
 * method safely reads as PayNow.
 */
export function isCardRefund(record: Pick<WithdrawalRecordRes, 'method'>): boolean {
  return record.method === 'CardRefund';
}

/**
 * Shorten a long gateway id for display (`int_hkdm…x9q2`); the full value
 * stays available via tooltip + copy-on-click. Ids at or under the shortened
 * length render untouched.
 */
export function shortenId(id: string, head = 10, tail = 4): string {
  return id.length <= head + tail + 1 ? id : `${id.slice(0, head)}…${id.slice(-tail)}`;
}

// The waiting window is shared with the admin and customer status pages.
export const REFUND_SLOW_DAYS = CARD_REFUND_MAX_DAYS;

/**
 * Where one refund slice is on its way to the card:
 * requested (zinc asked Airwallex) → accepted (Airwallex handed it to the card
 * network; an ARN exists) → settled. failed is terminal.
 */
export type RefundStage = 'requested' | 'accepted' | 'settled' | 'failed';

export interface RefundProgress {
  stage: RefundStage;
  /** whole days since the refund was requested; 0 once settled/failed */
  daysWaiting: number;
  /** still pending past the bank-dependent card-refund arrival window */
  slow: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Pure: the progress-indicator state for a refund slice. "accepted" is
 * inferred from Airwallex's status OR an issued ARN (the ARN only exists once
 * the card network has the refund), so it shows even when the status was
 * never recorded (older rows, or before the first reconcile).
 */
export function refundProgress(r: WithdrawalRefundRes, now: Date = new Date()): RefundProgress {
  if (r.status === 'Settled') return { stage: 'settled', daysWaiting: 0, slow: false };
  if (r.status === 'Failed') return { stage: 'failed', daysWaiting: 0, slow: false };
  const gateway = (r.gatewayStatus ?? '').toUpperCase();
  const accepted = gateway === 'ACCEPTED' || gateway === 'SETTLED' || !!r.acquirerReferenceNumber;
  const created = Date.parse(r.createdAt);
  const daysWaiting = Number.isNaN(created) ? 0 : Math.max(0, Math.floor((now.getTime() - created) / DAY_MS));
  return {
    stage: accepted ? 'accepted' : 'requested',
    daysWaiting,
    slow: Number.isFinite(created) && now.getTime() - created > REFUND_SLOW_DAYS * DAY_MS,
  };
}

/**
 * Badge colors for the refund-fragment statuses (zinc: Created → Settled |
 * Failed): amber while pending, green once Airwallex settles, red on failure.
 * Mirrors the WITHDRAWAL_STATUS_BADGE convention.
 */
export const REFUND_STATUS_BADGE: Record<string, string> = {
  Created: 'bg-amber-500',
  Settled: 'bg-green-500',
  Failed: 'bg-red-500',
};

/**
 * Card-refund terminal/issue states that we still label as "initiated" rather
 * than "refunded" — the money only reaches the card once Airwallex confirms
 * via webhook (`refund.settled`). Anything short of `Completed` is "initiated".
 */
export type CardRefundTitleStatus =
  | 'Pending'
  | 'Processing'
  | 'Completed'
  | 'Cancel'
  | 'Rejected'
  | 'RequireManualIntervention';

/**
 * The honest card-refund title for a withdrawal row.
 *
 * Airwallex refunds SETTLE DAYS LATER — we get a `refund.settled` webhook long
 * after the admin approves. Only a withdrawal that has actually `Completed`
 * may read "refunded to card"; every other state talks about a refund that
 * has been *initiated* (and points the user at Airwallex for the timeline).
 *
 * Accepts a loose `string | null | undefined` so callers don't have to
 * narrow `WithdrawalStatusRes.status` first; unknown values fall back to
 * the most conservative (Pending) wording rather than inventing a state.
 */
export function cardRefundTitleI18nKey(status: string | null | undefined): string {
  switch (status) {
    case 'Completed':
      return 'withdrawals.card.amountToCardCompleted';
    case 'Processing':
      return 'withdrawals.card.amountToCardProcessing';
    case 'Cancel':
      return 'withdrawals.card.amountToCardCancelled';
    case 'Rejected':
      return 'withdrawals.card.amountToCardRejected';
    case 'RequireManualIntervention':
      return 'withdrawals.card.amountToCardRmi';
    case 'Pending':
    default:
      return 'withdrawals.card.amountToCardPending';
  }
}

/**
 * The trimmed Airwallex rejection message for one refund slice, or null when
 * none is recorded (zinc clears `lastError` once a refund id is stored).
 */
export function sliceError(refund: Pick<WithdrawalRefundRes, 'lastError'>): string | null {
  const msg = refund.lastError?.trim();
  return msg ? msg : null;
}

/**
 * Every refund slice of a withdrawal that carries an Airwallex rejection
 * message, in fragment order. Only card refunds have slices, so PayNow (and
 * pre-#36 responses without `refunds`) always yield an empty list.
 */
export function sliceErrors(withdrawal: {
  principal: { record: Pick<WithdrawalRecordRes, 'method'> };
  refunds?: WithdrawalRes['refunds'] | null;
}): { paymentIntentId: string; message: string }[] {
  if (!isCardRefund(withdrawal.principal.record)) return [];
  return (withdrawal.refunds ?? []).flatMap(r => {
    const message = sliceError(r);
    return message ? [{ paymentIntentId: r.paymentIntentId, message }] : [];
  });
}

type ParkableWithdrawal = {
  status: Pick<WithdrawalPrincipalRes['status'], 'status'>;
  record: Pick<WithdrawalRecordRes, 'method'>;
};

/**
 * A card-refund withdrawal parked in RequireManualIntervention. Its automated
 * refunds are dead or unresolvable, so the admin finishes it by hand (e.g. a
 * refund on the Airwallex dashboard plus a PayNow transfer for the rest) and
 * closes it through the manual-completion (receipt upload) flow.
 */
export function isParkedCardRefund(w: ParkableWithdrawal): boolean {
  return w.status.status === 'RequireManualIntervention' && isCardRefund(w.record);
}

/**
 * zinc #110 (GuardCardRelease): may a parked CARD withdrawal be rejected (its reserve released to the wallet)?
 * Only when NO refund fragment is Settled and EVERY fragment is Failed, or Created without a refund id (it was
 * never sent). Anything else — a Settled slice, a slice that is (or may be) live at the gateway — would pay the
 * customer twice, so only manual completion is offered. A fragment status we do not know is never rejectable,
 * and neither is a withdrawal whose refunds were not loaded. The server stays authoritative: it re-reads the
 * gateway and refuses a Reject this gate lets through.
 */
export function canRejectParkedCardRefund(w: {
  status: Pick<WithdrawalPrincipalRes['status'], 'status'>;
  record: Pick<WithdrawalRecordRes, 'method'>;
  refunds?: readonly Pick<WithdrawalRefundRes, 'status' | 'airwallexRefundId'>[] | null;
}): boolean {
  if (!isParkedCardRefund(w) || !Array.isArray(w.refunds)) return false;
  return w.refunds.every(
    r => r.status === 'Failed' || (r.status === 'Created' && (r.airwallexRefundId ?? '').trim() === ''),
  );
}

/**
 * What the "Manual intervention required" alert offers. PayNow keeps its
 * original set (Force complete via the confirmation number). Card refunds
 * never carry a confirmation number, so the PayNow-specific Force complete
 * and its confirmation-number lines are replaced by the manual completion
 * with a receipt. Reject & refund and Requeue stay for both.
 */
export function rmiActions(w: ParkableWithdrawal): {
  forceComplete: boolean;
  completeManual: boolean;
  confirmationLines: boolean;
  chooseActionKey: string;
} {
  const card = isCardRefund(w.record);
  return {
    forceComplete: !card,
    completeManual: card,
    confirmationLines: !card,
    chooseActionKey: card ? 'withdrawals.rmi.chooseActionCard' : 'withdrawals.rmi.chooseAction',
  };
}

/**
 * The i18n prefix for the manual-completion dialog copy. A parked card refund
 * gets "hand-paid" wording: the admin confirms the full net already reached
 * the user by hand and uploads the evidence, rather than being told to send a
 * PayNow transfer now.
 */
export function completeManualI18nPrefix(w: ParkableWithdrawal): string {
  return isParkedCardRefund(w) ? 'withdrawals.completeManual.handPaid' : 'withdrawals.completeManual';
}

/**
 * The net the user receives: amount − fee, with banker's rounding to match
 * zinc cent-for-cent. null when the fee is unknown (never guess on money).
 */
export function withdrawalNet(amount: number, fee: number | null | undefined): number | null {
  return fee == null ? null : roundToEvenCents(amount - fee);
}

/**
 * What a failed create-withdrawal call means for the user.
 *
 * - 'rejected': zinc deliberately refused the request — a 4xx carrying its own
 *   message (e.g. the pool no longer covers the amount). Nothing was created,
 *   so the dialog may say "nothing was withdrawn" alongside zinc's reason.
 * - 'unconfirmed': everything else — 5xx, network errors, 502/504 from a
 *   proxy, unreadable or empty bodies. The withdrawal MAY exist: the commit
 *   can succeed while its acknowledgement is lost (zinc then answers 500), or
 *   zinc can commit and the response be lost on the way back (network drop,
 *   504). So never claim nothing moved; send the user to the (refreshed)
 *   withdrawals list — create has no idempotency key, so a quick retry could
 *   withdraw twice.
 */
export type CreateWithdrawalFailure = { kind: 'rejected'; reason: string } | { kind: 'unconfirmed' };

export function classifyCreateWithdrawalFailure(
  e: Partial<ProblemDetails> | null | undefined,
): CreateWithdrawalFailure {
  if (isServerRejection(e)) return { kind: 'rejected', reason: (e?.detail as string).trim() };
  // a code zinc refuses with BEFORE anything moves (429 rate limit, amount below the minimum, a frozen wallet…)
  // is a definitive refusal even when its body carries no detail text
  if (isDefinitiveRejection(e as ProblemLike | null | undefined)) return { kind: 'rejected', reason: '' };
  return { kind: 'unconfirmed' };
}

/**
 * Whether a 2xx create response actually carries the created withdrawal. A
 * success status with an empty / null / malformed body (or a blank id) cannot confirm the
 * withdrawal went through, so the dialog must not claim success.
 */
export function isCreatedWithdrawal(v: unknown): v is WithdrawalPrincipalRes {
  const id = typeof v === 'object' && v !== null ? (v as { id?: unknown }).id : undefined;
  return typeof id === 'string' && id.trim() !== '';
}
