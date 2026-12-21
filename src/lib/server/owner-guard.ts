import { error } from '@sveltejs/kit';
import { isOwner } from '$lib/roles/roles';

// Server-side guard for owner-only views (P&L, invoices, partner P&L, the
// "Admins & owners" page). Hiding a navigation entry is presentation only;
// this ensures a direct URL cannot render the page for admins who are not
// owners. Session roles already include zinc grants and the canonical
// lowercase forms (hooks.server.ts); matched case-insensitively anyway.
// 404 so the page's existence is not advertised.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function guardOwner(session: any): void {
  if (!isOwner(session)) throw error(404, 'Not Found');
}
