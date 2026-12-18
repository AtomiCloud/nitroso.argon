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
// each candidate costs ~3 Airwallex GETs; 50 keeps one dry run or apply well
// inside the ingress timeout
export const REPAIR_PAGE_SIZE = 50;

// zinc accepts a confirm token for 30 minutes; stop offering Apply a little
// before that so a click near the edge is not refused in flight
export const CONFIRM_MAX_AGE_MS = 30 * 60 * 1000;
export const CONFIRM_SAFETY_MS = 30 * 1000;

// zinc HumanLookReasons wire values, plus 'other' for anything newer
export const HUMAN_LOOK_REASONS = [
  'gateway_not_found',
  'gateway_not_paid',
  'amount_mismatch',
  'missed_credit',
  'unexpected_state',
  'unverified',
  'other',
] as const;
export type HumanLookReason = (typeof HUMAN_LOOK_REASONS)[number];

// repair kind (kebab) -> reason, for a zinc that sends no reason
const KIND_REASON: Record<string, HumanLookReason> = {
  'gateway-not-found': 'gateway_not_found',
  'gateway-not-paid': 'gateway_not_paid',
  'amount-mismatch': 'amount_mismatch',
  'missed-credit': 'missed_credit',
  'unexpected-state': 'unexpected_state',
  unverified: 'unverified',
};

export type RowOutcome = 'planned' | 'applied' | 'skipped';

export interface RestoreRow {
  paymentId: string;
  intentId: string;
  amount: number;
  fromStatus: string;
  toStatus: string;
  outcome: RowOutcome;
  skipReason: string | null;
}

export interface HumanLookRow {
  paymentId: string;
  // the Airwallex payment intent id, to search Airwallex with
  intentId: string;
  status: string;
  reason: HumanLookReason;
  // what the wallet was credited (Deposit ledger row); null = none / unknown
  deposit: number | null;
  // what Airwallex says was captured; null = unknown
  gatewayCaptured: number | null;
  // Airwallex intent status, when zinc could read it
  gatewayStatus: string | null;
  // zinc's raw gateway facts, shown as-is
  evidence: string;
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
  if (given != null)
    return (HUMAN_LOOK_REASONS as readonly string[]).includes(given) ? (given as HumanLookReason) : 'other';
  if (!r.verified) return 'unverified';
  return KIND_REASON[r.kind] ?? 'other';
}

export interface EvidenceFacts {
  deposit: number | null;
  gatewayCaptured: number | null;
  gatewayStatus: string | null;
}

// zinc's evidence is free text such as
//   "intent=SUCCEEDED intent-captured=10.00 captured=10.00 deposit=12.00 attempts=…"
//   "gateway: intent=REQUIRES_PAYMENT_METHOD, no attempt took money deposit=12.00"
//   "gateway: intent not found (HTTP 404) deposit=none"
// pull out the figures the admin compares; anything missing stays null
export function parseEvidence(evidence: string | null | undefined): EvidenceFacts {
  const e = evidence ?? '';
  const num = (re: RegExp): number | null => {
    const m = e.match(re);
    if (m == null) return null;
    const n = Number(m[1]);
    return Number.isFinite(n) ? n : null;
  };
  const status = e.match(/(?:^|[\s(])intent=([A-Za-z_]+)/);
  return {
    deposit: num(/(?:^|\s)deposit=(-?\d+(?:\.\d+)?)/),
    gatewayCaptured: num(/(?:^|\s)captured=(-?\d+(?:\.\d+)?)/),
    gatewayStatus: status ? status[1] : null,
  };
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
        intentId: r.intentId,
        status: r.oldStatus,
        reason: humanLookReason(r),
        ...parseEvidence(r.evidence),
        evidence: r.evidence ?? '',
      });
    } else if (r.kind === 'restore-succeeded') {
      const { outcome, skipReason } = rowOutcome(r.disposition);
      restore.push({
        paymentId: r.paymentId,
        intentId: r.intentId,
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
  // 1-based page of the dry run on screen (Next page counts up)
  pageNumber: number;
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
    pageNumber: 0,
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
    const pageNumber = cursor == null ? 1 : get(state).pageNumber + 1;
    const r = await deps.resync(req);
    if (r.ok) {
      patch({
        busy: null,
        pageNumber,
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
      // unknown outcome (network / 5xx): the apply may or may not have run.
      // Lock Apply until a fresh Check shows what is left.
      patch({ busy: null, canApply: false, error: { kind: 'problem', action: 'apply', problem: r.problem } });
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
