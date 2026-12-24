import { writable } from 'svelte/store';

export interface LastPurchase {
  userId: string;
  name: string;
  passport: string;
}

/**
 * The booking just made in this tab, for the page that confirms it. Kept in memory so the confirmation page's address
 * holds only the trip; set in the browser only, and gone after a reload.
 */
export const lastPurchase = writable<LastPurchase | null>(null);
