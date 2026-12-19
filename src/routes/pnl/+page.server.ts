import type { PageServerLoad } from './$types';
import { guardAdmin } from '$lib/server/admin-guard';
import { guardOwner } from '$lib/server/owner-guard';

// The P&L page is OWNER only (!A174: zinc's pnl/terminal is OnlyOwner). The
// nav hides the link for non-owners; these guards make the URL obey the same
// rule. 404 rather than 403 so the page's existence is not advertised.
export const load: PageServerLoad = async ({ parent }) => {
  const { session } = await parent();
  guardAdmin(session);
  guardOwner(session);
  return {};
};
