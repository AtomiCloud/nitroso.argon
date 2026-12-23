// @vitest-environment jsdom
/**
 * The admin view of one Pieces withdrawal (AdminWithdrawal.svelte): one lead action, the legs with chips and the
 * gateway status, the in-flight note reusing ApprovalNotice + the page's live refresh, and an Activity card that
 * only an OWNER gets and that reads the existing audit API filtered by this withdrawal.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import type { WithdrawalRes } from '$lib/api/core/data-contracts';
import { USER_ID, WID, WITHDRAWALS, failedPayout } from '$lib/api/pieces-mock/fixtures';

/* eslint-disable @typescript-eslint/no-explicit-any */
const m = vi.hoisted(() => ({
  roles: ['admin'] as string[],
  audit: null as unknown as Mock<any[], any>,
  user: null as unknown as Mock<any[], any>,
}));

vi.mock('svelte', async () => {
  const actual = await vi.importActual<typeof import('svelte')>('svelte');
  // @ts-expect-error svelte/internal ships no type declarations
  const client = (await import('svelte/internal')) as unknown as typeof import('svelte');
  return { ...actual, onMount: client.onMount, onDestroy: client.onDestroy };
});
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return {
    page: {
      subscribe: (run: (v: unknown) => void) =>
        readable({ data: { locale: 'en', session: { roles: m.roles } } }).subscribe(run),
    },
    navigating: readable(null),
    updated: readable(false),
  };
});
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn(() => Promise.resolve()) }));
vi.mock('svelte-sonner', () => ({ toast: { info: vi.fn(), error: vi.fn() } }));
vi.mock('../../../../../store', async () => {
  const { readable } = await import('svelte/store');
  return {
    api: readable({
      vAdminAuditList: (...a: unknown[]) => m.audit(...a),
      vUserDetail2: (...a: unknown[]) => m.user(...a),
      vWithdrawalDetail2: vi.fn(),
    }),
  };
});

const { default: AdminWithdrawal } = await import('./AdminWithdrawal.svelte');
type Comp = { $destroy(): void };
const mounted: Comp[] = [];
const mount = (props: Record<string, unknown>) => {
  const c = new (AdminWithdrawal as unknown as new (o: { target: Element; props: unknown }) => Comp)({
    target: document.body,
    props,
  });
  mounted.push(c);
  return c;
};
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const text = () => document.body.textContent ?? '';
const flush = async () => {
  await new Promise(r => setTimeout(r, 0));
  await tick();
};

const mixed = (): WithdrawalRes => WITHDRAWALS[WID.mixed]();
const sending = (): WithdrawalRes => {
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
const page = (items: unknown[] = [], nextCursor: number | null = null) =>
  ({ ok: true, data: { items, nextCursor } }) as never;
const event = (over: Record<string, unknown> = {}) => ({
  id: 'ev-1',
  seq: 1,
  occurredAt: '2026-12-19T05:46:00Z',
  actorId: 'admin-aaaa-bbbb',
  actorKind: 'admin',
  type: 'withdrawal.approve',
  outcome: 'applied',
  withdrawalId: WID.mixed,
  direction: 'none',
  details: {},
  ...over,
});

beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(() => {
  m.roles = ['admin'];
  m.audit = vi.fn().mockResolvedValue(page());
  m.user = vi.fn().mockResolvedValue({ ok: true, data: { principal: { username: 'jamie' } } });
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.$destroy();
  document.body.innerHTML = '';
  sessionStorage.clear();
});

describe('header and legs', () => {
  it('shows the user, the status pill, requested / fee / user receives and one row per leg with its chip and gateway status', async () => {
    const w = sending();
    w.legs![0].payout = { gatewayStatus: 'PROCESSING' } as never;
    mount({ withdrawal: w, currentUserId: null });
    await flush();
    expect(q('admin-user')!.textContent).toContain('@sample.user');
    expect(text()).toContain('sample.user@example.com');
    expect(q('status-pill')!.getAttribute('data-tone')).toBe('info');
    expect(q('status-pill')!.textContent).toContain('Processing');
    // the amount is the hero: a small "Withdrawal" label over the big figure
    expect(q('admin-header')!.querySelector('h3')!.textContent).toBe('Withdrawal');
    expect(q('admin-amount')!.textContent).toMatch(/^S\$[\d,]+\.\d{2}$/);
    expect(q('admin-amount')!.className).toContain('text-3xl');
    expect(q('admin-totals')!.textContent).toContain('Requested');
    expect(q('admin-totals')!.textContent).toContain('User receives');
    const legs = q('legs')!;
    expect(legs.querySelectorAll('[data-testid="leg-chip"]')).toHaveLength(w.legs!.length);
    expect(legs.textContent).toContain('PROCESSING');
  });

  it('shows where each leg comes from on screen (never behind a fold) and the PayNow payee with the full phone', async () => {
    mount({ withdrawal: mixed(), currentUserId: null });
    await flush();
    const legs = q('legs')!;
    expect(legs.querySelector('details')).toBeNull();
    const sources = legs.querySelectorAll('[data-testid="leg-source"]');
    expect(sources).toHaveLength(2);
    expect(sources[0].textContent).toContain('Refund comes from');
    expect(sources[0].textContent).toContain('Top-up 1 Oct 2026');
    expect(sources[0].textContent).toContain('S$20.00 used');
    expect(sources[1].textContent).toContain('Paid out of');
    // admin reads the real phone (the dialog always did), not the masked one
    expect(legs.textContent).toContain('+65 9123 4567');
    expect(legs.textContent).not.toContain('XXXX');
    expect(legs.textContent).toContain('TAN AH KOW');
  });

  it('keeps every testid the page relied on (pieces-withdrawal, legs, pieces-admin)', async () => {
    mount({ withdrawal: mixed(), currentUserId: null });
    await flush();
    for (const id of ['pieces-withdrawal', 'legs', 'pieces-admin', 'admin-grid']) expect(q(id)).not.toBeNull();
  });

  it('lays out as one column below 900px and two columns from 900px', async () => {
    mount({ withdrawal: mixed(), currentUserId: null });
    await flush();
    const cls = q('admin-grid')!.className;
    expect(cls).toContain('flex-col');
    expect(cls).toContain('min-[900px]:grid');
    expect(cls).toContain('min-[900px]:grid-cols-');
  });
});

describe('ONE lead action', () => {
  it('a Pending withdrawal leads with "Approve & pay <net>"; Reject is the secondary; no live note', async () => {
    mount({ withdrawal: mixed(), currentUserId: null });
    await flush();
    const approve = q('approve-trigger') as HTMLButtonElement;
    expect(approve.textContent).toContain('Approve & pay');
    expect(approve.disabled).toBe(false);
    // the same legs the dialog lists: 20.00 + 24.85
    expect(approve.textContent).toContain('44.85');
    expect(q('reject-trigger')).not.toBeNull();
    expect(q('reject-trigger')!.className).toContain('border');
    expect(q('live-hint')).toBeNull();
    // Cancel is the owner's own action: not for an admin looking at someone else's withdrawal
    expect(q('cancel-trigger')).toBeNull();
  });

  it('Cancel shows as a secondary only for the withdrawal owner', async () => {
    mount({ withdrawal: mixed(), currentUserId: USER_ID });
    await flush();
    expect(q('cancel-trigger')).not.toBeNull();
    expect(q('reject-trigger')).not.toBeNull();
  });

  it('while a payout is in flight the note leads, Approve stays disabled, and early refresh prompts stay hidden', async () => {
    const refresh = vi.fn();
    mount({ withdrawal: sending(), currentUserId: null, onRefreshLive: refresh });
    await flush();
    const note = q('live-hint')!;
    expect(note.textContent).toContain('Usually arrives within a minute');
    expect(note.querySelector('[data-testid="approval-notice"]')!.getAttribute('data-tone')).toBe('calm');
    expect(note.textContent).not.toContain('Not moving?');
    expect((q('approve-trigger') as HTMLButtonElement).disabled).toBe(true);
    expect(q('reject-trigger')).toBeNull();
    expect(note.querySelector('[data-testid="approval-refresh"]')).toBeNull();
    expect(q('resync')).not.toBeNull();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('a finished withdrawal has no action at all', async () => {
    mount({ withdrawal: WITHDRAWALS[WID.completed](), currentUserId: null, onRefreshLive: vi.fn() });
    await flush();
    expect(q('approve-trigger')).toBeNull();
    expect(q('reject-trigger')).toBeNull();
    expect(q('live-hint')).toBeNull();
  });
});

describe('Activity (owner only, from the existing audit API)', () => {
  it('a plain admin gets no Activity card and the audit API is never called', async () => {
    m.roles = ['admin'];
    mount({ withdrawal: mixed(), currentUserId: null });
    await flush();
    expect(q('admin-activity-card')).toBeNull();
    expect(m.audit).not.toHaveBeenCalled();
  });

  it('an owner reads the audit trail filtered by this withdrawal and sees the events newest first', async () => {
    m.roles = ['admin', 'owner'];
    m.audit.mockResolvedValue(
      page([
        event({ id: 'ev-2', seq: 2, type: 'withdrawal.approve' }),
        event({ id: 'ev-1', type: 'withdrawal.paynow_details' }),
      ]),
    );
    mount({ withdrawal: mixed(), currentUserId: null });
    await flush();
    await flush();
    await flush();
    expect(m.audit).toHaveBeenCalledTimes(1);
    const [version, query] = m.audit.mock.calls[0];
    expect(version).toBe('1');
    expect(query).toMatchObject({ withdrawalId: WID.mixed, limit: 20 });
    const rows = [...document.querySelectorAll('[data-testid="activity-event"]')];
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('jamie');
    expect(q('activity-requested')!.textContent).toContain('Requested by @sample.user');
    // the deep link to the full trail is the same Audit page, filtered
    expect(q('activity-all')!.getAttribute('href')).toBe(`/audit?withdrawalId=${WID.mixed}`);
  });

  it('#481: each event row keeps its " · " between who did it and when, and between the action and its amount', async () => {
    m.roles = ['admin', 'owner'];
    m.audit.mockResolvedValue(
      page([
        event({
          id: 'ev-3',
          seq: 3,
          type: 'withdrawal.approve',
          amount: 44.85,
          direction: 'debit',
          occurredAt: '2026-12-19T05:46:00Z',
        }),
        event({
          id: 'ev-2',
          seq: 2,
          type: 'withdrawal.leg.paid_by_hand',
          amount: 24.85,
          direction: 'debit',
          reason: 'paid at the counter, receipt r-77',
          occurredAt: '2026-12-19T09:04:00Z',
        }),
        event({
          id: 'ev-1',
          type: 'withdrawal.paynow_details',
          occurredAt: '2026-12-18T23:30:00Z',
          actorId: '',
          actorKind: 'system',
        }),
      ]),
    );
    mount({ withdrawal: mixed(), currentUserId: null });
    await flush();
    await flush();
    await flush();
    // the words a person reads in each line of a row (EventTime's hidden sizing copy is left out)
    const readText = (el: Element): string => {
      const copy = el.cloneNode(true) as Element;
      copy.querySelectorAll('.reservation').forEach(r => r.remove());
      return (copy.textContent ?? '').trim();
    };
    const rows = [...document.querySelectorAll('[data-testid="activity-event"]')];
    // one entry per line of a row: the action, who and when, and the reason when there is one
    expect(rows.map(r => [...r.querySelectorAll(':scope > div > div')].map(readText))).toEqual([
      ['Approved a withdrawal · −S$44.85', 'By @jamie · 19 Dec 2026, 1:46 pm'],
      ['Paid a part by hand · −S$24.85', 'By @jamie · 19 Dec 2026, 5:04 pm', 'paid at the counter, receipt r-77'],
      ['Changed PayNow details', 'By System · 19 Dec 2026, 7:30 am'],
    ]);
    // a line with no amount and no time to separate reads exactly as before
    expect(q('activity-requested')!.textContent).toContain('Requested by @sample.user');
  });

  it('a failed read shows an error with Retry, not an empty list', async () => {
    m.roles = ['owner'];
    m.audit.mockResolvedValue({
      ok: false,
      status: 500,
      error: { title: 'boom' },
      text: async () => 'boom',
      statusText: 'x',
    });
    mount({ withdrawal: mixed(), currentUserId: null });
    await flush();
    await flush();
    expect(q('activity-error')).not.toBeNull();
    expect(document.querySelectorAll('[data-testid="activity-event"]')).toHaveLength(0);
  });

  it('is read again when the withdrawal moves', async () => {
    m.roles = ['owner'];
    const w = mixed();
    const c = mount({ withdrawal: w, currentUserId: null }) as unknown as { $set(p: unknown): void };
    await flush();
    await flush();
    expect(m.audit).toHaveBeenCalledTimes(1);
    c.$set({ withdrawal: { ...w, principal: { ...w.principal, status: { status: 'Processing' } } } });
    await flush();
    await flush();
    expect(m.audit).toHaveBeenCalledTimes(2);
  });
});

describe('review fixes', () => {
  it('plan.primary drives the order: Approve leads while it may be pressed, the in-flight note leads when it may not', async () => {
    // a Processing withdrawal that still has a Pending leg to pay: Approve ("Pay remaining") is open AND money is moving
    const w = mixed();
    w.principal.status = { status: 'Processing' } as never;
    w.legs![0] = { ...w.legs![0], status: 'Processing' };
    mount({ withdrawal: w, currentUserId: null, onRefreshLive: vi.fn() });
    await flush();
    const approve = q('approve-pieces')!.parentElement!;
    const note = q('live-hint')!;
    expect(approve.className).toContain('order-1');
    expect(note.className).toContain('order-2');
    expect(approve.getAttribute('data-lead')).toBe('true');
    document.body.innerHTML = '';
    mount({ withdrawal: sending(), currentUserId: null, onRefreshLive: vi.fn() });
    await flush();
    expect(q('live-hint')!.className).toContain('order-1');
    expect(q('approve-pieces')!.parentElement!.className).toContain('order-2');
  });

  it('when live updates pause, the early PayNow refresh prompt stays hidden', async () => {
    mount({ withdrawal: sending(), currentUserId: null, onRefreshLive: vi.fn(), stalled: true });
    await flush();
    expect(document.querySelectorAll('[data-testid="live-stalled"]')).toHaveLength(1);
    const links = [...document.querySelectorAll('button')].filter(b => b.textContent?.includes('Refresh now'));
    expect(links).toHaveLength(0);
    expect(text()).toContain('Live updates paused');
  });

  it('the paused line also shows while Approve is locked, without an early refresh prompt', async () => {
    const w = sending();
    w.principal.id = `${w.principal.id}-stalled-lock`;
    sessionStorage.setItem(`withdrawal-approval-unresolved:${w.principal.id}`, '1');
    mount({ withdrawal: w, currentUserId: null, onRefreshLive: vi.fn(), stalled: true });
    await flush();
    expect(document.querySelectorAll('[data-testid="live-stalled"]')).toHaveLength(1);
    expect(document.querySelectorAll('[data-testid="approval-notice"]')).toHaveLength(1);
    expect([...document.querySelectorAll('button')].filter(b => b.textContent?.includes('Refresh now'))).toHaveLength(
      0,
    );
  });

  it('is read again after a manual claim, which changes no leg status', async () => {
    m.roles = ['owner'];
    const w = mixed();
    const c = mount({ withdrawal: w, currentUserId: null }) as unknown as { $set(p: unknown): void };
    await flush();
    await flush();
    expect(m.audit).toHaveBeenCalledTimes(1);
    c.$set({ withdrawal: { ...w, legs: w.legs!.map((l, i) => (i === 0 ? { ...l, manualClaimed: true } : l)) } });
    await flush();
    await flush();
    expect(m.audit).toHaveBeenCalledTimes(2);
  });

  it('shows BOTH gateway lines of a leg that has a transfer and a card refund', async () => {
    const w = mixed();
    w.legs![1] = {
      ...w.legs![1],
      payout: { gatewayStatus: 'FAILED' } as never,
      refund: { gatewayStatus: 'SETTLED', amount: 1, status: 'Settled', createdAt: '2026-12-18T03:20:00Z' } as never,
    };
    mount({ withdrawal: w, currentUserId: null });
    await flush();
    const row = q(`leg-${w.legs![1].id}`)!;
    expect(row.textContent).toContain('FAILED');
    expect(row.textContent).toContain('SETTLED');
  });

  it('keeps the card statement note on a card leg', async () => {
    mount({ withdrawal: mixed(), currentUserId: null });
    await flush();
    expect(q(`leg-${mixed().legs![0].id}`)!.textContent).toContain('Shows on your statement as AIRWALLEX');
  });

  it('a user without a username falls back to a short id (header and "Requested by")', async () => {
    m.roles = ['owner'];
    const w = mixed();
    w.user = { ...w.user, username: null } as never;
    mount({ withdrawal: w, currentUserId: null });
    await flush();
    await flush();
    const short = w.user.id.slice(0, 8);
    expect(q('admin-user')!.textContent).toContain(short);
    expect(q('admin-user')!.textContent).not.toContain('@');
    expect(q('activity-requested')!.textContent).toContain(`Requested by ${short}`);
  });
});
