import type { PageServerLoad } from './$types';
import { guardAdmin } from '$lib/server/admin-guard';

// Top-up search by Airwallex intent id is admin-only (zinc Payment reads are OnlyAdmin). The nav hides the link for
// non-admins; this guard makes the URL obey the same rule (404, so the page's existence is not advertised).
export const load: PageServerLoad = async ({ parent }) => {
  const { session } = await parent();
  guardAdmin(session);
  return {};
};
