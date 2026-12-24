import { goto, invalidate } from '$app/navigation';

/**
 * What an admin types to find a person. A list page keeps it here rather than in its address, and its load function
 * reads it back with `depends(TYPED_FILTERS)`. Only ever filled in the browser; a page's `snapshot` brings it back
 * after a reload or Back.
 */
export const TYPED_FILTERS = 'filters:typed';

let typed: Record<string, string> = {};

export const typedFilter = (key: string): string => typed[key] ?? '';

export function setTypedFilters(values: Record<string, string>): void {
  typed = { ...typed, ...values };
}

/** Show the list for these filters: `query` goes into the address, `values` do not. */
export async function applyFilters(current: URL, query: string, values: Record<string, string>): Promise<void> {
  setTypedFilters(values);
  if (current.search === (query && `?${query}`)) await invalidate(TYPED_FILTERS);
  else await goto(`?${query}`, { keepFocus: true, noScroll: true });
}

/** Put back what a snapshot kept, and reload the list only if that changes it. */
export async function restoreTypedFilters(values: Record<string, string>): Promise<void> {
  const same = Object.entries(values).every(([key, value]) => typedFilter(key) === value);
  setTypedFilters(values);
  if (!same) await invalidate(TYPED_FILTERS);
}
