export const TRANSACTION_PAGE_SIZE = 20;

/** Keep Skip inside zinc's signed 32-bit query contract. Invalid links start at page one. */
export function transactionPage(raw: string | null): number {
  const page = Number(raw);
  return Number.isSafeInteger(page) && page >= 1 && (page - 1) * TRANSACTION_PAGE_SIZE <= 2147483647 ? page : 1;
}

/** Preserve the owner and every active filter when moving through the history. */
export function transactionPageHref(url: URL, page: number): string {
  const params = new URLSearchParams(url.searchParams);
  if (page <= 1) params.delete('page');
  else params.set('page', String(page));
  const query = params.toString();
  return `${url.pathname}${query ? `?${query}` : ''}`;
}
