import { applyRefusal } from '$lib/api/service-status';
import { describeProblem, problemCode } from '$lib/components/entities/Withdrawals/pieces/problem';

type PurchaseError = Parameters<typeof describeProblem>[0] & { detail?: string | null; type?: string | null };

/**
 * The words for a refused purchase. zinc answers 409 `bookings_disabled` when new bookings are paused: that
 * closes the booking screens right away (the status read may be a few seconds old) and reads as the paused
 * sentence in the customer's language. Any other refusal keeps the server's text.
 *
 * Kept out of PurchaseBooking.svelte on purpose: a Svelte 4 component with more than 31 instance names
 * compiles to a list-style dirty flag that its dialog does not honour when it is re-opened while closing.
 */
export function purchaseErrorText(e: PurchaseError, t: Parameters<typeof describeProblem>[1]): string {
  const code = problemCode(e);
  applyRefusal(code);
  return code === 'bookings_disabled' ? describeProblem(e, t, '') : (e.detail ?? e.type ?? '');
}
