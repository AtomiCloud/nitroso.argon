/**
 * Admin-only "Open in Airwallex" link for one PayNow payout (owner's ask, 26 Dec 2026).
 *
 * The address is the owner's PROVEN form (the one he opened by hand on 26 Dec 2026):
 *   https://www.airwallex.com/app/business-accounts/transfers?page=1&size=10&from=2024-12-26&to=<tomorrow>
 *     &dateType=CREATION_DATE&search=<first 8 characters of the withdrawal id>&tab=single
 * - No transferId: the Airwallex web app opens a transfer by ITS OWN id, which is not the id zinc gets back
 *   from the Airwallex API (the one shown as "Transfer ID" on our pages).
 * - search: the first 8 characters of our withdrawal id, as the owner searched; zinc writes the whole id
 *   into every PayNow transfer reference ("BUNNYBOOKER WITHDRAWAL $gross MINUS x% FEES <withdrawal id>").
 * - Dates are always set (nobody has seen what Airwallex picks without them): from a fixed day before the
 *   first BunnyBooker payout, to TOMORROW in Singapore, worked out when the link is shown.
 *
 * Customers never get this link: callers render it only for an admin (see AirwallexTransferLink.svelte).
 */
export const AIRWALLEX_TRANSFERS_URL = 'https://www.airwallex.com/app/business-accounts/transfers';
export const AIRWALLEX_FROM_DATE = '2024-12-26';

const WITHDRAWAL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The calendar day (YYYY-MM-DD) in Singapore one day after `now`. */
export function singaporeTomorrow(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Singapore',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(now.getTime() + DAY_MS));
  const part = (type: string) => parts.find(p => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** The Airwallex transfers page for this withdrawal, or null for anything that is not a withdrawal id. */
export function airwallexTransferUrl(withdrawalId: string | null | undefined, now: Date = new Date()): string | null {
  const id = withdrawalId?.trim() ?? '';
  if (!WITHDRAWAL_ID.test(id) || Number.isNaN(now.getTime())) return null;
  const url = new URL(AIRWALLEX_TRANSFERS_URL);
  url.searchParams.set('page', '1');
  url.searchParams.set('size', '10');
  url.searchParams.set('from', AIRWALLEX_FROM_DATE);
  url.searchParams.set('to', singaporeTomorrow(now));
  url.searchParams.set('dateType', 'CREATION_DATE');
  url.searchParams.set('search', id.slice(0, 8).toLowerCase());
  url.searchParams.set('tab', 'single');
  return url.toString();
}
