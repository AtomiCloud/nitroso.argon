import type { PageServerLoad } from './$types';
import { guardAdmin } from '$lib/server/admin-guard';
import { guardOwner } from '$lib/server/owner-guard';

// The "Cash float" page is OWNER only — every zinc cash-float route behind it is OnlyOwner.
// 404 rather than 403 so the page's existence is not advertised.
export const load: PageServerLoad = async ({ parent }) => {
  const { session } = await parent();
  guardAdmin(session);
  guardOwner(session);
  return {};
};
