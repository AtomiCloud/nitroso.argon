import type { PageServerLoad } from './$types';
import { guardAdmin } from '$lib/server/admin-guard';
import { guardOwner } from '$lib/server/owner-guard';

// The admin money "Audit trail" (!A162) is OWNER only — zinc's read API is owner-only too (a plain admin gets 403).
// 404 rather than 403 so the page's existence is not advertised; the data is never fetched for anyone else.
export const load: PageServerLoad = async ({ parent }) => {
  const { session } = await parent();
  guardAdmin(session);
  guardOwner(session);
  return {};
};
