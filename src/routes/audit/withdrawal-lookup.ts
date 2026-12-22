// One read of a withdrawal per id for the audit page, one at a time: a page of fifty approve events must not
// fire fifty calls at once. A failed or stalled read is not cached (the next row, or a reload, tries again), a
// good one is reused only for a short while so a later visit never shows an old payee or refund list.
import type { WithdrawalRes } from '$lib/api/core/data-contracts';

type Reader = (id: string) => Promise<WithdrawalRes | null>;

/** how long one answer is reused (one page of rows is read within seconds) */
export const LOOKUP_TTL_MS = 30_000;
/** a read that has not answered by then counts as failed, so it cannot hold up the rows queued behind it */
export const LOOKUP_TIMEOUT_MS = 15_000;

const cache = new Map<string, { at: number; p: Promise<WithdrawalRes | null> }>();
let tail: Promise<unknown> = Promise.resolve();

const withTimeout = (p: Promise<WithdrawalRes | null>): Promise<WithdrawalRes | null> =>
  new Promise(resolve => {
    const t = setTimeout(() => resolve(null), LOOKUP_TIMEOUT_MS);
    p.then(
      v => {
        clearTimeout(t);
        resolve(v);
      },
      () => {
        clearTimeout(t);
        resolve(null);
      },
    );
  });

export function lookupWithdrawal(id: string, read: Reader): Promise<WithdrawalRes | null> {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < LOOKUP_TTL_MS) return hit.p;
  const p = tail.then(() => withTimeout(read(id)));
  tail = p;
  const entry = { at: Date.now(), p };
  cache.set(id, entry);
  void p.then(w => {
    if (w == null && cache.get(id) === entry) cache.delete(id);
  });
  return p;
}

export const clearWithdrawalLookups = (): void => cache.clear();
