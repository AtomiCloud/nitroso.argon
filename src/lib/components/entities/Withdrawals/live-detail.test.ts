// @vitest-environment jsdom
/**
 * The withdrawal detail while a payout is in flight: it re-reads itself on a timer and updates IN PLACE (no
 * remount, so open dialogs / scroll survive), stops once the withdrawal is terminal, pauses in a hidden tab and
 * stops when the page is destroyed.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import type { WithdrawalRes } from '$lib/api/core/data-contracts';
import { WID, WITHDRAWALS, failedPayout } from '$lib/api/pieces-mock/fixtures';

/* eslint-disable @typescript-eslint/no-explicit-any */
const m = vi.hoisted(() => ({ detail: null as unknown as Mock<any[], any> }));

// Under vitest's node conditions `svelte` resolves to its SSR runtime, where onMount is a no-op; use the client one.
vi.mock('svelte', async () => {
  const actual = await vi.importActual<typeof import('svelte')>('svelte');
  // @ts-expect-error svelte/internal ships no type declarations
  const client = (await import('svelte/internal')) as unknown as typeof import('svelte');
  return { ...actual, onMount: client.onMount, onDestroy: client.onDestroy };
});
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: { locale: 'en' } }), navigating: readable(null), updated: readable(false) };
});
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn(() => Promise.resolve()) }));
vi.mock('svelte-sonner', () => ({ toast: { info: vi.fn(), error: vi.fn() } }));
vi.mock('../../../../store', async () => {
  const { readable } = await import('svelte/store');
  return {
    api: readable({
      vWithdrawalDetail2: (...a: unknown[]) => m.detail(...a),
      vWithdrawalReconcileCreate: vi.fn(),
    }),
  };
});

const { default: Withdrawal } = await import('./Withdrawal.svelte');
const { default: ApprovePieces } = await import('./pieces/ApprovePiecesWithdrawal.svelte');
const liveStatus = await import('./live-status');
type Comp = { $destroy(): void };
const mounted: Comp[] = [];
const mount = (props: Record<string, unknown>) => {
  const c = new (Withdrawal as unknown as new (o: { target: Element; props: unknown }) => Comp)({
    target: document.body,
    props,
  });
  mounted.push(c);
  return c;
};
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const text = () => document.body.textContent ?? '';
const flush = async () => {
  await vi.advanceTimersByTimeAsync(0);
  await tick();
};

const legacy = (status: string): WithdrawalRes =>
  ({
    principal: {
      id: 'c0ffee00-0000-4000-8000-0000000000aa',
      createAt: '2026-12-18T03:13:10Z',
      status: { status },
      record: { amount: 100, method: 'PayNow', payNowNumber: '91234567' },
      complete: status === 'Completed' ? { completedAt: '2026-12-18T03:20:00Z', note: 'paid', receipt: null } : null,
      payout:
        status === 'Processing'
          ? {
              ...failedPayout,
              gatewayStatus: 'PROCESSING',
              transferId: 'tr_waiting',
              confirmationNumber: 'tr_waiting',
              definitivelyFailed: false,
              lastError: null,
            }
          : null,
      payeeName: 'Tan Ah Kow',
      payoutReceipt: null,
      flow: 'Legacy',
    },
    user: { id: 'u1', username: 'sample.user', email: 'sample.user@example.com' },
    wallet: { id: 'w1' },
    refunds: [],
    legs: [],
  }) as unknown as WithdrawalRes;

const piecesProcessing = (): WithdrawalRes => {
  const w = WITHDRAWALS[WID.payNowOnly]();
  w.principal.status = { status: 'Processing' } as never;
  for (const l of w.legs!)
    if (!l.absorbedByFee) {
      l.status = 'Processing';
      if (l.rail === 'PayNow')
        l.payout = {
          ...failedPayout,
          gatewayStatus: 'PROCESSING',
          transferId: 'tr_waiting',
          confirmationNumber: 'tr_waiting',
          definitivelyFailed: false,
          lastError: null,
        };
    }
  return w;
};

const setVisibility = (state: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
};

beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  m.detail = vi.fn();
  setVisibility('visible');
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.$destroy();
  document.body.innerHTML = '';
  sessionStorage.clear();
  vi.useRealTimers();
});

describe('legacy withdrawal detail', () => {
  it('polls while Processing, updates in place, and stops at Completed', async () => {
    m.detail.mockResolvedValue({ ok: true, data: legacy('Completed') });
    mount({ withdrawal: legacy('Processing'), admin: false });
    await flush();
    expect(q('live-hint')).not.toBeNull();
    expect(text()).toContain('Usually arrives within a minute');
    const card = document.body.firstElementChild;
    expect(m.detail).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(3_000);
    await flush();
    expect(m.detail).toHaveBeenCalledTimes(1);
    // the id is read with no-store, and a customer reads its own withdrawal
    expect(m.detail.mock.calls[0][0]).toBe('c0ffee00-0000-4000-8000-0000000000aa');
    expect(m.detail.mock.calls[0][3]).toEqual({ cache: 'no-store' });
    // updated in place: same DOM root, the hint is gone, the badge says Completed
    expect(document.body.firstElementChild).toBe(card);
    expect(q('live-hint')).toBeNull();
    expect(q('status-title')?.textContent).toContain('Paid');

    await vi.advanceTimersByTimeAsync(60_000);
    expect(m.detail).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not poll a Pending, parked or terminal withdrawal', async () => {
    for (const status of ['Pending', 'RequireManualIntervention', 'Completed', 'Cancel', 'Rejected']) {
      mount({ withdrawal: legacy(status), admin: true });
    }
    await vi.advanceTimersByTimeAsync(60_000);
    expect(m.detail).not.toHaveBeenCalled();
  });

  it('keeps polling at 3 s, then 10 s, while it stays in flight', async () => {
    m.detail.mockResolvedValue({ ok: true, data: legacy('Processing') });
    mount({ withdrawal: legacy('Processing'), admin: false });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(m.detail).toHaveBeenCalledTimes(20);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(m.detail).toHaveBeenCalledTimes(23);
  });

  it('pauses in a hidden tab and catches up when it is visible again', async () => {
    m.detail.mockResolvedValue({ ok: true, data: legacy('Processing') });
    mount({ withdrawal: legacy('Processing'), admin: false });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(m.detail).toHaveBeenCalledTimes(1);
    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(120_000);
    expect(m.detail).toHaveBeenCalledTimes(1);
    setVisibility('visible');
    await flush();
    expect(m.detail).toHaveBeenCalledTimes(2);
  });

  it('stops polling when the page is destroyed', async () => {
    m.detail.mockResolvedValue({ ok: true, data: legacy('Processing') });
    const c = mount({ withdrawal: legacy('Processing'), admin: false });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(m.detail).toHaveBeenCalledTimes(1);
    c.$destroy();
    mounted.length = 0;
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(m.detail).toHaveBeenCalledTimes(1);
  });

  it('ignores a failed or partial read and keeps what it has', async () => {
    m.detail.mockResolvedValueOnce({ ok: false });
    m.detail.mockResolvedValueOnce({ ok: true, data: { principal: { id: 'c0ffee00-0000-4000-8000-0000000000aa' } } });
    m.detail.mockResolvedValue({ ok: true, data: legacy('Completed') });
    mount({ withdrawal: legacy('Processing'), admin: false });
    await vi.advanceTimersByTimeAsync(3_000);
    await flush();
    expect(q('live-hint')).not.toBeNull();
    // the failed read doubled the wait: 6 s
    await vi.advanceTimersByTimeAsync(6_000);
    await flush();
    expect(q('live-hint')).not.toBeNull();
    await vi.advanceTimersByTimeAsync(3_000);
    await flush();
    expect(q('live-hint')).toBeNull();
    expect(m.detail).toHaveBeenCalledTimes(3);
  });
});

describe('Pieces withdrawal detail', () => {
  it('polls while a leg is being sent, updates the legs in place, stops once settled', async () => {
    const done = piecesProcessing();
    done.principal.status = { status: 'Completed' } as never;
    for (const l of done.legs!) if (!l.absorbedByFee) l.status = 'Completed';
    m.detail.mockResolvedValue({ ok: true, data: done });
    mount({ withdrawal: piecesProcessing(), admin: true });
    await flush();
    expect(q('live-hint')).not.toBeNull();
    const legs = q('legs');
    await vi.advanceTimersByTimeAsync(3_000);
    await flush();
    expect(m.detail).toHaveBeenCalledTimes(1);
    expect(q('legs')).toBe(legs);
    expect(q('live-hint')).toBeNull();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(m.detail).toHaveBeenCalledTimes(1);
  });
});

describe('Approve stays locked; only the words change', () => {
  let seq = 0;
  const mountApprove = (w: WithdrawalRes) => {
    // an unresolved earlier attempt (e.g. after a reload): the lock reads "unknown" until a fresh GET is read
    w.principal.id = `${w.principal.id}-${++seq}`;
    sessionStorage.setItem(`withdrawal-approval-unresolved:${w.principal.id}`, '1');
    const c = new (ApprovePieces as unknown as new (o: { target: Element; props: unknown }) => Comp)({
      target: document.body,
      props: { withdrawal: w },
    });
    mounted.push(c);
  };
  const confirm = () => document.querySelector<HTMLButtonElement>('[data-testid="approve-confirm"]');

  it('a normal in-flight payout shows the calm note, not the red "Status unknown"', async () => {
    mountApprove(piecesProcessing());
    await flush();
    const n = q('approval-notice');
    expect(n?.getAttribute('data-tone')).toBe('calm');
    expect(text()).toContain('Usually arrives within a minute');
    expect(text()).not.toContain('Status unknown');
    expect(n?.querySelector('.text-destructive')).toBeNull();
    // still strictly locked: the trigger is disabled and there is no confirm button to press
    const trigger = [...document.querySelectorAll('button')].find(
      b => b.textContent?.includes('Pay remaining') || b.textContent?.includes('Approve'),
    );
    expect(trigger?.hasAttribute('disabled')).toBe(true);
    expect(confirm()).toBeNull();
  });

  it('a parked withdrawal keeps the red "Status unknown"', async () => {
    const w = piecesProcessing();
    w.principal.status = { status: 'RequireManualIntervention' } as never;
    mountApprove(w);
    await flush();
    expect(q('approval-notice')?.getAttribute('data-tone')).toBe('danger');
    expect(text()).toContain('Status unknown');
    expect(text()).not.toContain('Sending to the bank');
  });

  it('an unresolved attempt with nothing in flight keeps the red "Status unknown"', async () => {
    mountApprove(WITHDRAWALS[WID.mixed]());
    await flush();
    expect(q('approval-notice')?.getAttribute('data-tone')).toBe('danger');
    expect(text()).toContain('Status unknown');
  });

  it('an unclear outcome keeps the small refresh link and re-reads the withdrawal', async () => {
    const w = piecesProcessing();
    w.principal.status.status = 'RequireManualIntervention';
    mountApprove(w);
    m.detail.mockResolvedValue({ ok: true, data: w });
    await flush();
    const link = q('approval-refresh') as HTMLButtonElement;
    expect(link.className).toContain('underline-offset-4');
    expect(link.textContent).toContain('Refresh status');
    link.click();
    await flush();
    expect(m.detail).toHaveBeenCalledTimes(1);
  });
});

describe('stale reads, refused reads, and the lock', () => {
  const { noteAction } = liveStatus;
  const refused = (status: number) => Object.assign(new Error(`http ${status}`), { status });

  it('a read that an action overtook is dropped; the next one is applied', async () => {
    let release: (v: unknown) => void = () => {};
    m.detail.mockReturnValueOnce(new Promise(r => (release = r)));
    m.detail.mockResolvedValue({ ok: true, data: legacy('Completed') });
    mount({ withdrawal: legacy('Processing'), admin: false });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(m.detail).toHaveBeenCalledTimes(1);
    // an action (Reject, Cancel, …) ran while that read was out
    noteAction();
    release({ ok: true, data: legacy('Completed') });
    await flush();
    expect(q('live-hint')).not.toBeNull();
    // the very next poll is fresh and is applied
    await vi.advanceTimersByTimeAsync(3_000);
    await flush();
    expect(q('live-hint')).toBeNull();
    expect(q('status-title')?.textContent).toContain('Paid');
  });

  it.each([401, 403, 404])('a %i stops network polling without prompting early for a PayNow refresh', async status => {
    m.detail.mockRejectedValue(refused(status));
    mount({ withdrawal: legacy('Processing'), admin: false });
    await vi.advanceTimersByTimeAsync(3_000);
    await flush();
    expect(q('live-stalled')).not.toBeNull();
    expect(text()).toContain('Live updates paused');
    // a stalled page is not updating by itself: it must not claim it is
    expect(q('live-hint')).toBeNull();
    expect(text()).not.toContain('Updating automatically');
    expect(q('waiting-hint')?.textContent).toContain('Usually arrives within a minute');
    expect(q('live-refresh')).toBeNull();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(m.detail).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    expect(m.detail).toHaveBeenCalledTimes(1);
    expect(text()).toContain('Still not arrived? Contact us');
    expect(q('live-refresh')).toBeNull();
  });

  it('a server error backs off instead of hammering: 3 s, then 6 s, then 12 s', async () => {
    m.detail.mockRejectedValue(refused(503));
    mount({ withdrawal: legacy('Processing'), admin: false });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(m.detail).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5_999);
    expect(m.detail).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(m.detail).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(m.detail).toHaveBeenCalledTimes(3);
  });

  it('Pieces: a fresh read the existing policy accepts releases a waiting Approve lock; Approve is open again', async () => {
    const stuck = piecesProcessing();
    stuck.principal.id = `${stuck.principal.id}-lock-1`;
    const safe = structuredClone(WITHDRAWALS[WID.mixed]());
    safe.principal.id = stuck.principal.id;
    // a lock waiting for a fresh read (e.g. after a reload)
    sessionStorage.setItem(`withdrawal-approval-unresolved:${stuck.principal.id}`, '1');
    m.detail.mockResolvedValue({ ok: true, data: safe });
    mount({ withdrawal: stuck, admin: true });
    await flush();
    await vi.advanceTimersByTimeAsync(3_000);
    await flush();
    await flush();
    expect(m.detail).toHaveBeenCalledTimes(1);
    expect(q('approval-notice')).toBeNull();
    // the admin panel's lead button names what the press pays (it was "Auto approve (Airwallex)")
    const trigger = q('approve-trigger');
    expect(trigger).toBeTruthy();
    expect(trigger!.textContent).toContain('Approve & pay');
    expect(trigger!.hasAttribute('disabled')).toBe(false);
  });

  it('Pieces: a fresh read that does NOT pass the policy leaves the lock in place', async () => {
    const stuck = piecesProcessing();
    stuck.principal.id = `${stuck.principal.id}-lock-2`;
    // still being sent, and not finished: nothing to pay, so the existing policy keeps Approve closed
    const still = structuredClone(stuck);
    sessionStorage.setItem(`withdrawal-approval-unresolved:${stuck.principal.id}`, '1');
    m.detail.mockResolvedValue({ ok: true, data: still });
    mount({ withdrawal: stuck, admin: true });
    await vi.advanceTimersByTimeAsync(3_000);
    await flush();
    await flush();
    const trigger = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('Pay remaining'));
    expect(trigger?.hasAttribute('disabled')).toBe(true);
    // judged by the existing policy and kept closed, with its own reason shown
    expect(q('approve-blocked-reason')).not.toBeNull();
  });
});
