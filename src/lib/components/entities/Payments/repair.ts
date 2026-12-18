// "Repair payments" (admin): fix stored payments whose status went backwards
// after the wallet was already credited. Pure logic + a small store-backed
// controller so the page stays a thin view and the flow is unit-testable.
//
// Flow (zinc POST Admin/payments/resync, scope "credited"):
//   1. dry run  -> plan for one page + confirmToken
//   2. apply    -> dryRun:false with THAT token and the SAME cursor/pageSize
//   3. next page (if nextCursor) -> a NEW dry run for the next cursor
// Restoring only rewrites the payment status: no money moves, no balance
// changes. An apply is never retried automatically.
import { get, writable, type Readable } from 'svelte/store';
import type {
  ResyncCountRes,
  ResyncPaymentsReq,
  ResyncPaymentsRes,
  ResyncRepairRes,
} from '$lib/api/core/data-contracts';
import type { ProblemDetails } from '../../../../errors/problem_details';

export const REPAIR_SCOPE = 'credited';
export const REPAIR_PAGE_SIZE = 200;

// zinc accepts a confirm token for 30 minutes; stop offering Apply a little
// before that so a click near the edge is not refused in flight
export const CONFIRM_MAX_AGE_MS = 30 * 60 * 1000;
export const CONFIRM_SAFETY_MS = 30 * 1000;

export const HUMAN_LOOK_REASONS = ['gateway_not_found', 'amount_mismatch', 'unverified', 'other'] as const;
export type HumanLookReason = (typeof HUMAN_LOOK_REASONS)[number];

export type RowOutcome = 'planned' | 'applied' | 'skipped';

export interface RestoreRow {
  paymentId: string;
  createdAt: string | null;
  amount: number;
  fromStatus: string;
  toStatus: string;
  outcome: RowOutcome;
  skipReason: string | null;
}

export interface HumanLookRow {
  paymentId: string;
  createdAt: string | null;
  amount: number;
  status: string;
  reason: HumanLookReason;
}

export interface PageSummary {
  restore: RestoreRow[];
  restoreCount: number;
  restoreTotal: number;
  humanLook: HumanLookRow[];
  appliedCount: number;
  skippedCount: number;
  hasNext: boolean;
}

// ---- row classification ----

// zinc's flag wins; an older zinc without the flag still never applies a
// report-only row, so treat that as needing a person too
export function needsHumanLook(r: ResyncRepairRes): boolean {
  if (r.needsHumanLook != null) return r.needsHumanLook;
  return r.disposition === 'report-only';
}

export function humanLookReason(r: ResyncRepairRes): HumanLookReason {
  const given = r.needsHumanLookReason;
  if (given != null && (HUMAN_LOOK_REASONS as readonly string[]).includes(given)) return given as HumanLookReason;
  if (r.kind === 'amount-mismatch') return 'amount_mismatch';
  if (!r.verified) return 'unverified';
  return 'other';
}

export function rowOutcome(disposition: string): { outcome: RowOutcome; skipReason: string | null } {
  const d = disposition.trim();
  if (d === 'applied') return { outcome: 'applied', skipReason: null };
  if (d.startsWith('skipped')) {
    const why = d.slice('skipped'.length).replace(/^:\s*/, '').trim();
    return { outcome: 'skipped', skipReason: why.length > 0 ? why : null };
  }
  return { outcome: 'planned', skipReason: null };
}

// money the payment is restored with (the gateway-captured figure); fall back
// to the stored one when the plan carries no new figure
function amountOf(r: ResyncRepairRes): number {
  return r.newCaptured > 0 ? r.newCaptured : r.oldCaptured;
}

function roundCents(n: number): number {
  return Math.round(n * 100) / 100;
}

export function summarizePage(res: ResyncPaymentsRes): PageSummary {
  const restore: RestoreRow[] = [];
  const humanLook: HumanLookRow[] = [];
  for (const r of res.repairs ?? []) {
    if (needsHumanLook(r)) {
      humanLook.push({
        paymentId: r.paymentId,
        createdAt: r.createdAt ?? null,
        amount: amountOf(r),
        status: r.oldStatus,
        reason: humanLookReason(r),
      });
    } else if (r.kind === 'restore-succeeded') {
      const { outcome, skipReason } = rowOutcome(r.disposition);
      restore.push({
        paymentId: r.paymentId,
        createdAt: r.createdAt ?? null,
        amount: amountOf(r),
        fromStatus: r.oldStatus,
        toStatus: r.newStatus,
        outcome,
        skipReason,
      });
    }
  }
  const restoreTotal = roundCents(restore.reduce((s, x) => s + x.amount, 0));
  // zinc also lists rows that moved under the lock in `skipped`; count those
  // even when the repair row itself did not say so
  const skippedIds = new Set([
    ...restore.filter(x => x.outcome === 'skipped').map(x => x.paymentId),
    ...(res.dryRun ? [] : (res.skipped ?? []).map(s => s.paymentId)),
  ]);
  return {
    restore,
    restoreCount: restore.length,
    restoreTotal,
    humanLook,
    appliedCount: res.dryRun ? 0 : res.applied,
    skippedCount: res.dryRun ? 0 : skippedIds.size,
    hasNext: res.nextCursor != null && res.nextCursor !== '',
  };
}

// ---- requests ----

export function dryRunReq(cursor: string | null, pageSize: number = REPAIR_PAGE_SIZE): ResyncPaymentsReq {
  const req: ResyncPaymentsReq = { scope: REPAIR_SCOPE, dryRun: true, pageSize };
  if (cursor != null) req.cursor = cursor;
  return req;
}

// the apply must echo the exact page the dry run was for
export function applyReq(page: DryRunPage): ResyncPaymentsReq {
  const req: ResyncPaymentsReq = {
    scope: REPAIR_SCOPE,
    dryRun: false,
    pageSize: page.pageSize,
    confirm: page.res.confirmToken,
  };
  if (page.cursor != null) req.cursor = page.cursor;
  return req;
}

export function isExpired(page: DryRunPage, now: number): boolean {
  return now - page.receivedAt >= CONFIRM_MAX_AGE_MS - CONFIRM_SAFETY_MS;
}

// zinc answers a stale / mismatched / expired confirm token with 409
export function isConfirmRejected(p: ProblemDetails): boolean {
  return p?.status === 409;
}

// ---- controller ----

// both arms carry both fields: this tsconfig does not narrow on `ok`
export type Outcome<T> =
  | { ok: true; data: T; problem?: undefined }
  | { ok: false; data?: undefined; problem: ProblemDetails };

export interface RepairDeps {
  count: () => Promise<Outcome<ResyncCountRes>>;
  resync: (req: ResyncPaymentsReq) => Promise<Outcome<ResyncPaymentsRes>>;
  now: () => number;
}

export interface DryRunPage {
  cursor: string | null;
  pageSize: number;
  res: ResyncPaymentsRes;
  receivedAt: number;
}

export type RepairError =
  // the token is too old or zinc refused it: run the dry run again
  { kind: 'expired' } | { kind: 'problem'; action: 'dryRun' | 'apply'; problem: ProblemDetails };

export type Busy = null | 'dryRun' | 'apply';

export interface RepairState {
  count: number | null;
  countLoading: boolean;
  countFailed: ProblemDetails | null;
  busy: Busy;
  // the dry run on screen (what Apply would send)
  dryRun: DryRunPage | null;
  // Apply is offered only for a dry run that has not been applied or refused
  canApply: boolean;
  // the result of applying `dryRun`
  applied: ResyncPaymentsRes | null;
  error: RepairError | null;
}

export interface RepairFlow extends Readable<RepairState> {
  loadCount(): Promise<void>;
  checkDryRun(cursor?: string | null): Promise<void>;
  apply(): Promise<void>;
  nextPage(): Promise<void>;
  nextCursor(): string | null;
}

export function initialRepairState(): RepairState {
  return {
    count: null,
    countLoading: false,
    countFailed: null,
    busy: null,
    dryRun: null,
    canApply: false,
    applied: null,
    error: null,
  };
}

// buttons: nothing is clickable while a request is in flight
export function dryRunEnabled(s: RepairState): boolean {
  return s.busy == null;
}

export function applyEnabled(s: RepairState): boolean {
  return s.busy == null && s.canApply && s.dryRun != null && summarizePage(s.dryRun.res).restoreCount > 0;
}
export function createRepairFlow(deps: RepairDeps): RepairFlow {
  const state = writable<RepairState>(initialRepairState());
  const patch = (p: Partial<RepairState>) => state.update(s => ({ ...s, ...p }));

  // only the latest count request may write: a slow earlier one (e.g. the
  // initial load) must not overwrite the refresh that follows an Apply
  let countSeq = 0;
  async function loadCount(): Promise<void> {
    const id = ++countSeq;
    patch({ countLoading: true });
    const r = await deps.count();
    if (id !== countSeq) return;
    if (r.ok) patch({ count: r.data.count, countFailed: null, countLoading: false });
    else patch({ countFailed: r.problem, countLoading: false });
  }

  async function checkDryRun(cursor: string | null = null): Promise<void> {
    if (get(state).busy != null) return;
    patch({ busy: 'dryRun', error: null });
    const req = dryRunReq(cursor);
    const r = await deps.resync(req);
    if (r.ok) {
      patch({
        busy: null,
        dryRun: { cursor, pageSize: req.pageSize, res: r.data, receivedAt: deps.now() },
        canApply: true,
        applied: null,
      });
    } else {
      patch({ busy: null, error: { kind: 'problem', action: 'dryRun', problem: r.problem } });
    }
  }

  // one click = one request; never retried here
  async function apply(): Promise<void> {
    const s = get(state);
    if (!applyEnabled(s) || s.dryRun == null) return;
    if (isExpired(s.dryRun, deps.now())) {
      patch({ canApply: false, error: { kind: 'expired' } });
      return;
    }
    patch({ busy: 'apply', error: null });
    const r = await deps.resync(applyReq(s.dryRun));
    if (r.ok) {
      patch({ busy: null, applied: r.data, canApply: false });
      void loadCount();
    } else if (isConfirmRejected(r.problem)) {
      patch({ busy: null, canApply: false, error: { kind: 'expired' } });
    } else {
      // unknown outcome (network / 5xx): leave Apply clickable. Re-sending the
      // same token is safe: zinc re-plans the page and refuses (409) if the
      // first attempt already changed it.
      patch({ busy: null, error: { kind: 'problem', action: 'apply', problem: r.problem } });
    }
  }

  function nextCursor(): string | null {
    const s = get(state);
    // after an Apply its answer is the truth, even when it says "no more pages"
    const c = s.applied != null ? s.applied.nextCursor : (s.dryRun?.res.nextCursor ?? null);
    return c != null && c !== '' ? c : null;
  }

  async function nextPage(): Promise<void> {
    const c = nextCursor();
    if (c == null) return;
    await checkDryRun(c);
  }

  return { subscribe: state.subscribe, loadCount, checkDryRun, apply, nextPage, nextCursor };
}
