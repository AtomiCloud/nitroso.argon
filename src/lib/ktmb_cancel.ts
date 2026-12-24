import type { BookingTicketAfterRefundRes } from '$lib/api/core/data-contracts';

/** What the server sends when a refund from manual review needs KTMB's answer first. */
export type KtmbCheckRequiredProblem = {
  status?: number;
  type?: string;
  detail?: string;
  /** the problem's own fields sit under `data` */
  data?: { bookingId?: string; lastCheck?: string | null };
};

export type LastCheck = 'Pending' | 'Found' | 'NotFound' | 'Departed' | 'Error' | 'None';

/** True for a 409 whose problem id is `ktmb_check_required`. Anything else is a normal failure. */
export function isKtmbCheckRequired(e: unknown): boolean {
  if (e == null || typeof e !== 'object') return false;
  const p = e as KtmbCheckRequiredProblem;
  return p.status === 409 && typeof p.type === 'string' && /(^|\/)ktmb_check_required$/.test(p.type);
}

/** The `lastCheck` of such a problem, or 'None' when KTMB was never asked or the value is unknown. */
export function lastCheckOf(e: unknown): LastCheck {
  const v = e != null && typeof e === 'object' ? (e as KtmbCheckRequiredProblem).data?.lastCheck : undefined;
  return v === 'Pending' || v === 'Found' || v === 'NotFound' || v === 'Departed' || v === 'Error' ? v : 'None';
}

export type AdminCancelNotice = 'checking' | 'found' | 'departed' | 'error';

/** Which admin message follows a 409 from Cancel (Refund). Pending / NotFound(too old) / none = just "checking". */
export function adminCancelNotice(last: LastCheck): AdminCancelNotice {
  switch (last) {
    case 'Found':
      return 'found';
    case 'Departed':
      return 'departed';
    case 'Error':
      return 'error';
    default:
      return 'checking';
  }
}

export type BookingNoticeKind = 'none' | 'customerChecking';

/** Customers see a calm "we are checking" notice on a booking in manual review; admins get the action buttons. */
export function bookingNoticeFor(status: string | null | undefined, isAdmin: boolean): BookingNoticeKind {
  return status === 'RequireManualIntervention' && !isAdmin ? 'customerChecking' : 'none';
}

/** "Revert to Pending" sells the booking again: warn when KTMB may already have been paid for it. */
export function revertNeedsWarning(b: { status?: string | null; paymentStartedAt?: string | null }): boolean {
  return b.status === 'RequireManualIntervention' || b.paymentStartedAt != null;
}

export const OVERRIDE_REASON_MIN = 5;
export const OVERRIDE_REASON_MAX = 500;

export function trimmedReason(reason: string | null | undefined): string {
  return (reason ?? '').trim();
}

/** Same rule as the server: 5 to 500 characters after trimming. */
export function isValidOverrideReason(reason: string | null | undefined): boolean {
  const n = trimmedReason(reason).length;
  return n >= OVERRIDE_REASON_MIN && n <= OVERRIDE_REASON_MAX;
}

/** The after-refund list as the page shows it: any failure or odd answer shows nothing. */
export function afterRefundFromResponse(
  r: { ok: boolean; data?: unknown } | null | undefined,
): BookingTicketAfterRefundRes[] {
  if (r == null || !r.ok || !Array.isArray(r.data)) return [];
  return (r.data as BookingTicketAfterRefundRes[]).filter(x => x != null && typeof x.bookingId === 'string');
}

/** The entry for one booking (for the detail page), if the booking is in the list. */
export function afterRefundFor(
  list: BookingTicketAfterRefundRes[],
  bookingId: string,
): BookingTicketAfterRefundRes | null {
  return list.find(x => x.bookingId === bookingId) ?? null;
}
