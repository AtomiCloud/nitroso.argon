import type { WithdrawalPrincipalRes } from '$lib/api/core/data-contracts';
import { get, readonly, writable } from 'svelte/store';

export type ApprovalState = 'ready' | 'submitting' | 'refreshing' | 'unknown' | 'blocked' | 'complete';

// Browser-session state survives pagination and route remounts. No entries are
// written during SSR; only an approval or a fresh status request changes it.
const states = writable<Readonly<Record<string, ApprovalState>>>({});
export const approvalStates = readonly(states);

/** Pending alone is insufficient when a previous transfer may still exist. */
export function canApproveWithdrawal(w: WithdrawalPrincipalRes): boolean {
  if (w.status.status !== 'Pending' || w.payout?.postSettlementFailure === true) return false;
  const p = w.payout;
  return p == null || p.definitivelyFailed === true;
}

/** Applies to Approve, manual payment and rejection on both list and detail. */
export function pendingActionsAllowed(w: WithdrawalPrincipalRes, state: ApprovalState = 'ready'): boolean {
  return state === 'ready' && canApproveWithdrawal(w);
}

/** An approve response can be lost after money moves. Only a fresh GET unlocks it. */
export class ApprovalSafety {
  constructor(readonly id: string) {}

  get state(): ApprovalState {
    return get(states)[this.id] ?? 'ready';
  }

  private setState(state: ApprovalState): void {
    states.update(current => ({ ...current, [this.id]: state }));
  }

  canSubmit(w: WithdrawalPrincipalRes): boolean {
    return w.id === this.id && pendingActionsAllowed(w, this.state);
  }

  begin(w: WithdrawalPrincipalRes): boolean {
    if (!this.canSubmit(w)) return false;
    this.setState('submitting');
    return true;
  }

  finish(): void {
    this.setState('complete');
  }

  fail(): void {
    this.setState('unknown');
  }

  async refresh(load: () => Promise<WithdrawalPrincipalRes>): Promise<WithdrawalPrincipalRes | null> {
    if (this.state === 'submitting' || this.state === 'refreshing') return null;
    this.setState('refreshing');
    try {
      const fresh = await load();
      if (fresh.id !== this.id) throw new Error('Unexpected withdrawal');
      this.setState(canApproveWithdrawal(fresh) ? 'ready' : 'blocked');
      return fresh;
    } catch {
      this.setState('unknown');
      return null;
    }
  }
}
