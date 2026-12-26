/**
 * Admin-only "Open in Airwallex" link for one PayNow payout (owner's ask, 26 Dec 2026).
 *
 * The Airwallex web app opens a transfer by ITS OWN `transferId`, which is not the id zinc gets back
 * from the Airwallex API (the one shown as "Transfer ID" on our pages). So the link does not carry a
 * transferId: it opens the transfers list on the single-transfer tab, searched by our withdrawal id,
 * which zinc writes into every PayNow transfer reference
 * ("BUNNYBOOKER WITHDRAWAL $gross MINUS x% FEES <withdrawal id>"). No dates are set, so no range can
 * hide an old payout.
 *
 * Customers never get this link: callers render it only for an admin (see AirwallexTransferLink.svelte).
 */
export const AIRWALLEX_TRANSFERS_URL = 'https://www.airwallex.com/app/business-accounts/transfers';

const WITHDRAWAL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The Airwallex transfers page searched by this withdrawal's id, or null for anything that is not a withdrawal id. */
export function airwallexTransferUrl(withdrawalId: string | null | undefined): string | null {
  const id = withdrawalId?.trim() ?? '';
  if (!WITHDRAWAL_ID.test(id)) return null;
  const url = new URL(AIRWALLEX_TRANSFERS_URL);
  url.searchParams.set('search', id.toLowerCase());
  url.searchParams.set('tab', 'single');
  return url.toString();
}
