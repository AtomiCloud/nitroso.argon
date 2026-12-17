import type { WithdrawalPrincipalRes } from '$lib/api/core/data-contracts';

export type ApprovalState = 'ready' | 'submitting' | 'refreshing' | 'unknown' | 'blocked' | 'complete';

/** Pending alone is insufficient when a previous transfer may still exist. */
export function canApproveWithdrawal(w: WithdrawalPrincipalRes): boolean {
  if (w.status.status !== 'Pending' || w.payout?.postSettlementFailure === true) return false;
  const p = w.payout;
  return p == null || p.definitivelyFailed === true;
}

/** An approve response can be lost after money moves. Only a fresh GET unlocks it. */
export class ApprovalSafety {
  state: ApprovalState = 'ready';

  constructor(readonly id: string) {}

  canSubmit(w: WithdrawalPrincipalRes): boolean {
    return this.state === 'ready' && w.id === this.id && canApproveWithdrawal(w);
  }

  begin(w: WithdrawalPrincipalRes): boolean {
    if (!this.canSubmit(w)) return false;
    this.state = 'submitting';
    return true;
  }

  finish(): void {
    this.state = 'complete';
  }

  fail(): void {
    this.state = 'unknown';
  }

  async refresh(load: () => Promise<WithdrawalPrincipalRes>): Promise<WithdrawalPrincipalRes | null> {
    if (this.state === 'submitting' || this.state === 'refreshing') return null;
    this.state = 'refreshing';
    try {
      const fresh = await load();
      if (fresh.id !== this.id) throw new Error('Unexpected withdrawal');
      this.state = canApproveWithdrawal(fresh) ? 'ready' : 'blocked';
      return fresh;
    } catch {
      this.state = 'unknown';
      return null;
    }
  }
}
