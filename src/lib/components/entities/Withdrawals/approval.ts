import type { WithdrawalPrincipalRes } from '$lib/api/core/data-contracts';
import { get, readonly, writable } from 'svelte/store';

export type ApprovalState = 'ready' | 'submitting' | 'refreshing' | 'unknown' | 'blocked' | 'complete';

// In-memory states drive rendering; sessionStorage retains unresolved attempts
// across document reloads. SSR and unavailable storage always fail closed.
const states = writable<Readonly<Record<string, ApprovalState>>>({});
export const approvalStates = readonly(states);

export interface ApprovalStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function sessionStorageOrNull(): ApprovalStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

const storageKey = (id: string) => `withdrawal-approval-unresolved:${id}`;

export function approvalStateFor(
  id: string,
  current: Readonly<Record<string, ApprovalState>>,
  storage: ApprovalStorage | null = sessionStorageOrNull(),
): ApprovalState {
  const state = current[id];
  if (state === 'submitting' || state === 'refreshing') return state;
  try {
    if (!storage) return 'unknown';
    const unresolved = storage.getItem(storageKey(id)) !== null;
    if (state && state !== 'ready') return state;
    return unresolved ? 'unknown' : (state ?? 'ready');
  } catch {
    return 'unknown';
  }
}

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const date = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));
const nullableString = (value: unknown) => value == null || typeof value === 'string';
const failureStatuses = new Set(['FAILED', 'CANCELLED', 'REJECTED', 'RETURNED']);

/** Reject partial HTTP payloads before they can prove that another payment is safe. */
export function parseWithdrawalPrincipal(value: unknown): WithdrawalPrincipalRes | null {
  if (
    !object(value) ||
    typeof value.id !== 'string' ||
    !value.id ||
    !date(value.createAt) ||
    !object(value.status) ||
    typeof value.status.status !== 'string' ||
    !['Pending', 'Processing', 'Completed', 'RequireManualIntervention', 'Cancel', 'Rejected'].includes(
      value.status.status,
    ) ||
    !object(value.record) ||
    !finite(value.record.amount) ||
    value.record.amount <= 0 ||
    typeof value.record.method !== 'string' ||
    !['PayNow', 'CardRefund'].includes(value.record.method) ||
    !nullableString(value.record.payNowNumber) ||
    (value.record.method === 'PayNow' && typeof value.record.payNowNumber !== 'string') ||
    !Object.prototype.hasOwnProperty.call(value, 'payout') ||
    !Object.prototype.hasOwnProperty.call(value, 'complete')
  )
    return null;
  const p = value.payout;
  if (p !== null) {
    if (
      !object(p) ||
      !finite(p.fee) ||
      p.fee < 0 ||
      !Number.isInteger(p.reconcileAttempts) ||
      Number(p.reconcileAttempts) < 0 ||
      !Number.isInteger(p.attempt) ||
      Number(p.attempt) < 0 ||
      typeof p.definitivelyFailed !== 'boolean' ||
      typeof p.postSettlementFailure !== 'boolean' ||
      !['confirmationNumber', 'transferId', 'gatewayStatus', 'lastError', 'reference', 'remarks'].every(key =>
        nullableString(p[key]),
      ) ||
      (p.gatewayCheckedAt != null && !date(p.gatewayCheckedAt)) ||
      (p.definitivelyFailed &&
        (p.postSettlementFailure || !failureStatuses.has(String(p.gatewayStatus).trim().toUpperCase())))
    )
      return null;
  }
  const complete = value.complete;
  if (
    complete !== null &&
    (!object(complete) ||
      !date(complete.completedAt) ||
      typeof complete.note !== 'string' ||
      !nullableString(complete.receipt))
  )
    return null;
  if (!nullableString(value.payeeName)) return null;
  const receipt = value.payoutReceipt;
  if (receipt != null && (!object(receipt) || typeof receipt.key !== 'string' || !nullableString(receipt.url)))
    return null;
  return value as unknown as WithdrawalPrincipalRes;
}

export function confirmedApprovalResponse(value: unknown, id: string): WithdrawalPrincipalRes | null {
  const principal = parseWithdrawalPrincipal(value);
  return principal?.id === id &&
    principal.payout != null &&
    (principal.payout.attempt ?? 0) > 0 &&
    ['Processing', 'Completed', 'RequireManualIntervention'].includes(principal.status.status ?? '')
    ? principal
    : null;
}

/** Pending alone is insufficient when a previous transfer may still exist. */
export function canApproveWithdrawal(w: WithdrawalPrincipalRes): boolean {
  if (!parseWithdrawalPrincipal(w)) return false;
  if (w.status.status !== 'Pending') return false;
  // Card-refund requeue/pool rejection retains old payout bookkeeping. That
  // record is not evidence of a PayNow transfer; the server checks fragments.
  if (w.record.method === 'CardRefund') return true;
  if (w.payout?.postSettlementFailure === true) return false;
  const p = w.payout;
  return p === null || p?.definitivelyFailed === true;
}

/** Applies to Approve and manual payment on both list and detail. */
export function pendingActionsAllowed(w: WithdrawalPrincipalRes, state: ApprovalState = 'ready'): boolean {
  return state === 'ready' && canApproveWithdrawal(w);
}

/** Reject/cancel do not send a payment; zinc revalidates retirement before releasing funds. */
export function pendingNonPaymentActionsAllowed(w: WithdrawalPrincipalRes, state: ApprovalState): boolean {
  return (
    (state === 'ready' || state === 'blocked') &&
    parseWithdrawalPrincipal(w) !== null &&
    w.status.status === 'Pending' &&
    (w.record.method === 'CardRefund' || w.payout?.postSettlementFailure !== true)
  );
}

/** An approve response can be lost after money moves. Only a fresh GET unlocks it. */
export class ApprovalSafety {
  constructor(
    readonly id: string,
    private readonly storage: ApprovalStorage | null = sessionStorageOrNull(),
  ) {}

  get state(): ApprovalState {
    return approvalStateFor(this.id, get(states), this.storage);
  }

  private setState(state: ApprovalState): void {
    states.update(current => ({ ...current, [this.id]: state }));
  }

  canSubmit(w: WithdrawalPrincipalRes): boolean {
    return w.id === this.id && pendingActionsAllowed(w, this.state);
  }

  begin(w: WithdrawalPrincipalRes): boolean {
    if (!this.canSubmit(w)) return false;
    try {
      if (!this.storage) throw new Error('Approval storage unavailable');
      this.storage.setItem(storageKey(this.id), '1');
    } catch {
      this.setState('unknown');
      return false;
    }
    this.setState('submitting');
    return true;
  }

  finish(): void {
    this.setState('complete');
  }

  fail(): void {
    this.setState('unknown');
  }

  async refresh(load: () => Promise<unknown>): Promise<WithdrawalPrincipalRes | null> {
    if (this.state === 'submitting' || this.state === 'refreshing') return null;
    this.setState('refreshing');
    try {
      const fresh = parseWithdrawalPrincipal(await load());
      if (!fresh || fresh.id !== this.id) throw new Error('Invalid withdrawal response');
      const safe = canApproveWithdrawal(fresh);
      if (!this.storage) throw new Error('Approval storage unavailable');
      if (safe) this.storage.removeItem(storageKey(this.id));
      else this.storage.setItem(storageKey(this.id), '1');
      this.setState(safe ? 'ready' : 'blocked');
      return fresh;
    } catch {
      this.setState('unknown');
      return null;
    }
  }
}
