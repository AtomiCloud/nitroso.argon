import type { PageServerLoad } from './$types';
import { guardAdmin } from '$lib/server/admin-guard';

// "Service switches": pause deposits / pause new bookings. Admins and owners (every zinc route behind it is
// OnlyAdmin). 404 rather than 403 so the page's existence is not advertised.
export const load: PageServerLoad = async ({ parent }) => {
  const { session } = await parent();
  guardAdmin(session);
  return {};
};
