// One read of a withdrawal per id for the audit page, one at a time: a page of fifty approve events must not
// fire fifty calls at once. A failed read is not cached (the next row, or a reload, tries again).
import type { WithdrawalRes } from '$lib/api/core/data-contracts';

type Reader = (id: string) => Promise<WithdrawalRes | null>;

const cache = new Map<string, Promise<WithdrawalRes | null>>();
let tail: Promise<unknown> = Promise.resolve();

export function lookupWithdrawal(id: string, read: Reader): Promise<WithdrawalRes | null> {
  const hit = cache.get(id);
  if (hit) return hit;
  const p = tail.then(() => read(id)).catch(() => null);
  tail = p;
  cache.set(id, p);
  void p.then(w => {
    if (w == null) cache.delete(id);
  });
  return p;
}

export const clearWithdrawalLookups = (): void => cache.clear();
