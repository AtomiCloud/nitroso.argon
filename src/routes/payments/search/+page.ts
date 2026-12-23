import { NewApi } from '../../../store';
import { toResult } from '$lib/utility';
import { loadError } from '$lib/i18n';
import {
  runIntentSearch,
  type IntentSearchDeps,
  type SearchResult,
} from '$lib/components/entities/Payments/intent-search';
import type { PageLoad } from './$types';

// The id lives in the URL (?ref=int_...) so a link can be shared. READ ONLY: never the DELETE-by-reference route.
export const load = (async ({ parent, url, fetch }): Promise<{ ref: string; result: SearchResult }> => {
  const { session, locale } = await parent();
  const api = NewApi({ data: { session }, fetch });
  const msg = await loadError(locale, 'errors.load.payments');
  const deps: IntentSearchDeps = {
    byReference: ref => toResult(() => api.vPaymentReferenceDetail(encodeURIComponent(ref), '1'), msg).serial(),
    search: (ref, limit) => toResult(() => api.vPaymentDetail('1', { Reference: ref, Limit: limit }), msg).serial(),
    user: id => toResult(() => api.vUserDetail('1', { Id: id, Limit: 1 }), msg).serial(),
  };
  const ref = url.searchParams.get('ref') ?? '';
  return { ref, result: await runIntentSearch(ref, deps) };
}) satisfies PageLoad;
