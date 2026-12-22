// The admin withdrawals list shows a detail block per row, but the list endpoint only returns the principal. The detail
// (user, wallet, legs, refunds) is read per row of the page being looked at: bounded concurrency, cached by id, one
// inline error per row, and a row is read again when its principal changed (live poll / after an action).
import { writable, type Readable } from 'svelte/store';
import type { CardRefundPreviewRes, WithdrawalPrincipalRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import { isPiecesFlow } from './approval';
import { callPieces, type PiecesCall } from './pieces/call';
import { cardCheck, parseOwner, parsePool, type CardCheck } from './paynow-card-check';
import { parseCardRefundPreview } from './card-refund-preview';
import { isCardRefund } from './withdrawal';

export const LIST_DETAIL_CONCURRENCY = 4;

export type DetailEntry<T> =
  | { state: 'loading'; data: T | null; version: string }
  | { state: 'ready'; data: T; version: string }
  | { state: 'error'; data: T | null; version: string };

export interface DetailCache<T> {
  entries: Readable<Record<string, DetailEntry<T>>>;
  /** the rows on screen, in order: anything missing or out of date is queued, anything no longer wanted is dropped from the queue */
  sync(items: { id: string; version: string }[]): void;
  /** read one row again (the inline "Retry") */
  retry(id: string, version: string): void;
  stop(): void;
}

export function createDetailCache<T>(opts: { load: (id: string) => Promise<T>; concurrency?: number }): DetailCache<T> {
  const limit = opts.concurrency ?? LIST_DETAIL_CONCURRENCY;
  const store = writable<Record<string, DetailEntry<T>>>({});
  let entries: Record<string, DetailEntry<T>> = {};
  let queue: { id: string; version: string }[] = [];
  // the version each id is being read for right now
  const inFlight = new Map<string, string>();
  let active = 0;
  let stopped = false;

  const set = (id: string, e: DetailEntry<T>) => {
    entries = { ...entries, [id]: e };
    store.set(entries);
  };

  async function run(id: string, version: string) {
    active++;
    inFlight.set(id, version);
    try {
      const data = await opts.load(id);
      if (stopped) return;
      // a newer version was asked for while this read ran: that one is queued, this answer is stale
      if (entries[id]?.version === version) set(id, { state: 'ready', data, version });
    } catch {
      if (!stopped && entries[id]?.version === version)
        set(id, { state: 'error', data: entries[id]?.data ?? null, version });
    } finally {
      active--;
      if (inFlight.get(id) === version) inFlight.delete(id);
      pump();
    }
  }

  function pump() {
    while (!stopped && active < limit) {
      const next = queue.shift();
      if (!next) return;
      // already being read for this very version
      if (inFlight.get(next.id) === next.version) continue;
      void run(next.id, next.version);
    }
  }

  function want(id: string, version: string) {
    set(id, { state: 'loading', data: entries[id]?.data ?? null, version });
    queue.push({ id, version });
  }

  return {
    entries: { subscribe: store.subscribe },
    sync(items) {
      queue = [];
      for (const { id, version } of items) {
        const e = entries[id];
        if (e && e.version === version) {
          // a read still waiting in an earlier queue was dropped above: put it back
          if (e.state === 'loading' && inFlight.get(id) !== version) queue.push({ id, version });
          continue;
        }
        want(id, version);
      }
      pump();
    },
    retry(id, version) {
      if (inFlight.get(id) === version) return;
      want(id, version);
      pump();
    },
    stop() {
      stopped = true;
      queue = [];
    },
  };
}

/** what one row needs beyond its principal */
export interface ListDetail {
  withdrawal: WithdrawalRes;
  /** old-style PayNow, Pending: could part of it go back to a card instead? (null = no warning or not available) */
  check: CardCheck | null;
  /** old-style back-to-card, Pending: the refunds Approve would start */
  preview: CardRefundPreviewRes | null;
}

/** the row changed in a way that can change its legs, its refunds or the checks: read it again */
export function principalVersion(p: WithdrawalPrincipalRes): string {
  return [
    p.status?.status ?? '',
    p.flow ?? '',
    p.record?.amount,
    p.payout?.gatewayStatus ?? '',
    p.payout?.attempt ?? '',
    p.complete?.completedAt ?? '',
    p.syncedAt ?? '',
  ].join('|');
}

const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** the admin read of one withdrawal, validated just enough for the list block to render it */
export function parseListWithdrawal(v: unknown, id: string): WithdrawalRes | null {
  if (!object(v) || !object(v.principal) || v.principal.id !== id) return null;
  if (!object(v.user) || !object(v.wallet)) return null;
  if (isPiecesFlow(v.principal) && !Array.isArray(v.legs)) return null;
  return v as unknown as WithdrawalRes;
}

export interface ListApi {
  detail(id: string): Promise<{ data: unknown; status?: number }>;
  refundable(userId: string): Promise<{ data: unknown; status?: number }>;
  preview(id: string): Promise<{ data: unknown; status?: number }>;
}

const orNull = async <T>(call: Promise<PiecesCall<T>>): Promise<T | null> => {
  const r = await call;
  return r.kind === 'ok' ? r.data : null;
};

/**
 * One row: the detail (a failure is the row's inline error), then, only for a Pending old-style withdrawal, the one
 * extra read it needs. Those extras never fail the row: without them the block just shows no warning / no refund lines.
 */
export async function loadListDetail(api: ListApi, id: string): Promise<ListDetail> {
  const read = await callPieces(() => api.detail(id), '');
  const withdrawal = read.kind === 'ok' ? parseListWithdrawal(read.data, id) : null;
  if (!withdrawal) throw new Error('withdrawal detail unavailable');
  const p = withdrawal.principal;
  let check: CardCheck | null = null;
  let preview: CardRefundPreviewRes | null = null;
  if (p.status?.status === 'Pending' && !isPiecesFlow(p)) {
    if (isCardRefund(p.record)) {
      if ((withdrawal.refunds ?? []).length === 0)
        preview = parseCardRefundPreview(await orNull(callPieces(() => api.preview(id), '')));
    } else {
      const who = parseOwner(withdrawal);
      const pool = who ? parsePool(await orNull(callPieces(() => api.refundable(who.userId), ''))) : null;
      check = who && pool ? cardCheck(p.record.amount, who.wallet, pool) : null;
    }
  }
  return { withdrawal, check, preview };
}
