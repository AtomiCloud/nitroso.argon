// @vitest-environment jsdom
/**
 * The Pay-by-hand button and dialog: always on screen for a Pending withdrawal (disabled with the reason when it cannot
 * be used), one form per part, owner-only card cash-out, one submit per part, and the withdrawal read again afterwards.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import type { WithdrawalRes } from '$lib/api/core/data-contracts';
import { WID, WITHDRAWALS } from '$lib/api/pieces-mock/fixtures';

/* eslint-disable @typescript-eslint/no-explicit-any */
const m = vi.hoisted(() => ({
  roles: ['admin'] as string[],
  pay: null as unknown as Mock<any[], any>,
  start: null as unknown as Mock<any[], any>,
  release: null as unknown as Mock<any[], any>,
  detail: null as unknown as Mock<any[], any>,
  settings: null as unknown as Mock<any[], any>,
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
      vWithdrawalLegPayByHandCreate: (...a: unknown[]) => m.pay(...a),
      vWithdrawalLegPayByHandStartCreate: (...a: unknown[]) => m.start(...a),
      vWithdrawalLegPayByHandReleaseCreate: (...a: unknown[]) => m.release(...a),
      vUserDetail2: () => Promise.resolve({ data: { principal: { username: 'jamie' } } }),
      vWithdrawalDetail2: (...a: unknown[]) => m.detail(...a),
      vWithdrawalSettingsCurrentDetail: (...a: unknown[]) => m.settings(...a),
    }),
  };
});

import en from '$lib/i18n/locales/en.json';
import ms from '$lib/i18n/locales/ms.json';
import zh from '$lib/i18n/locales/zh.json';
import { RECEIPT_EVIDENCE_CODES } from './pay-by-hand';
const { default: PayByHandDialog } = await import('./PayByHandDialog.svelte');
const { toast } = await import('svelte-sonner');
type Comp = { $destroy(): void };
const mounted: Comp[] = [];
const mount = (props: Record<string, unknown>) => {
  const c = new (PayByHandDialog as unknown as new (o: { target: Element; props: unknown }) => Comp)({
    target: document.body,
    props,
  });
  mounted.push(c);
  return c;
};
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const flush = async () => {
  await new Promise(r => setTimeout(r, 0));
  await tick();
};
const open = async () => {
  q('pay-by-hand-trigger')!.click();
  await flush();
};
const pending = (): WithdrawalRes => WITHDRAWALS[WID.mixed]();
const noProblem = (r: unknown) => r;
/** the withdrawal with its PayNow part held by `by` */
const heldBy = (by: string): WithdrawalRes => {
  const w = pending();
  const leg = w.legs!.find(l => l.rail === 'PayNow')!;
  leg.handHeld = true;
  leg.handHeldBy = by;
  leg.handHeldAt = '2026-12-22T03:00:00Z';
  return w;
};
const payNowId = (w: WithdrawalRes) => w.legs!.find(l => l.rail === 'PayNow')!.id;
const part = (w: WithdrawalRes, rail: 'Card' | 'PayNow') =>
  document.querySelector<HTMLElement>(`[data-testid="pbh-part-${w.legs!.find(l => l.rail === rail)!.id}"]`)!;
const problem = (status: number, code: string) => ({
  status,
  error: { type: `https://x/problems/${code}`, title: 'x' },
});
// the way of paying is chosen on purpose now (no default): a test that only wants to send a receipt picks the plain one
const chooseVia = (root: Element, via: string) =>
  root.querySelector<HTMLInputElement>(`[data-testid="pbh-via-${via}"]`)?.click();
const upload = (root: Element, name = 'r.png') => {
  if (!root.querySelector<HTMLInputElement>('input[type="radio"]:checked'))
    chooseVia(root, root.querySelector('[data-testid="pbh-via-paynow"]') ? 'paynow' : 'card_manual_refund');
  const input = root.querySelector<HTMLInputElement>('[data-testid="pbh-file"]')!;
  Object.defineProperty(input, 'files', { value: [new File(['x'], name, { type: 'image/png' })], configurable: true });
  input.dispatchEvent(new Event('change', { bubbles: true }));
};

beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(() => {
  m.roles = ['admin'];
  m.pay = vi.fn().mockResolvedValue({ data: {}, status: 200 });
  m.start = vi.fn().mockResolvedValue({ data: {}, status: 200 });
  m.release = vi.fn().mockResolvedValue({ data: {}, status: 200 });
  m.detail = vi.fn().mockResolvedValue({ ok: true, data: WITHDRAWALS[WID.mixed]() });
  m.settings = vi.fn().mockResolvedValue({ data: { payByHandEnabled: true }, status: 200 });
  vi.mocked(toast.info).mockClear();
  vi.mocked(toast.error).mockClear();
  vi.stubGlobal(
    'confirm',
    vi.fn(() => true),
  );
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.$destroy();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  noProblem(0);
});

describe('the button', () => {
  it('is on a Pending withdrawal, enabled', async () => {
    mount({ withdrawal: pending(), currentUserId: 'admin-1' });
    await flush();
    const b = q('pay-by-hand-trigger') as HTMLButtonElement;
    expect(b.textContent).toContain('Pay by hand instead (upload receipt)');
    expect(b.disabled).toBe(false);
  });
  it('stays on screen but disabled, with the reason in plain words, while Airwallex may still pay a part', async () => {
    const w = pending();
    // Approve took the card part (just sent) and failed the other one without proof: nothing may be started
    w.legs![0].status = 'Processing';
    w.legs![0].refund = { createdAt: new Date().toISOString() } as never;
    w.legs![1].status = 'Failed';
    w.legs![1].definitivelyFailed = false;
    mount({ withdrawal: w, currentUserId: 'admin-1' });
    await flush();
    const b = q('pay-by-hand-trigger') as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(q('pay-by-hand-why')!.textContent).toMatch(/Airwallex has not confirmed/);
  });
  it('is not drawn on a finished withdrawal', async () => {
    mount({ withdrawal: WITHDRAWALS[WID.completed](), currentUserId: 'admin-1' });
    await flush();
    expect(q('pay-by-hand-trigger')).toBeNull();
  });
});

describe('step 1: start paying by hand', () => {
  it('lists each part with its amount but shows no pay-to details and no upload form before the part is held', async () => {
    const w = pending();
    mount({ withdrawal: w, currentUserId: 'admin-1' });
    await flush();
    await open();
    expect(q('pay-by-hand-progress')!.textContent).toContain('0 of 2');
    const card = part(w, 'Card');
    const payNow = part(w, 'PayNow');
    expect(card.textContent).toMatch(/Card refund/);
    expect(payNow.querySelector('[data-testid="pbh-amount"]')!.textContent).toMatch(/24|\d/);
    for (const el of [card, payNow]) {
      expect(el.querySelector('[data-testid="pbh-where"]')).toBeNull();
      expect(el.querySelector('[data-testid="pbh-file"]')).toBeNull();
      expect(el.querySelector('[data-testid^="pbh-start-"]')!.textContent).toContain('Start paying by hand');
      expect(el.querySelector('[data-testid="pbh-explain"]')!.textContent).toMatch(/Nothing is paid yet/);
    }
  });
  it('starts one part, then shows "you are holding this part", where to pay and the upload form', async () => {
    const w = pending();
    m.detail = vi.fn().mockResolvedValue({ ok: true, data: heldBy('admin-1') });
    const updated = vi.fn();
    const c = mount({ withdrawal: w, currentUserId: 'admin-1' });
    (c as any).$on('updated', updated);
    await flush();
    await open();

    (part(w, 'PayNow').querySelector('[data-testid="pbh-first-via-paynow"]') as HTMLInputElement).click();
    await flush();
    (part(w, 'PayNow').querySelector('[data-testid^="pbh-start-"]') as HTMLElement).click();
    await flush();
    await flush();

    expect(m.start).toHaveBeenCalledWith(WID.mixed, payNowId(w), '1.0', { paidVia: 'paynow' });
    expect(updated).toHaveBeenCalled();
    const held = part(w, 'PayNow');
    expect(held.querySelector('[data-testid="pbh-holding"]')!.textContent).toMatch(/You are now holding this part/);
    expect(held.querySelector('[data-testid="pbh-where"]')!.textContent).toMatch(/Pay .+ · \+65/);
    expect(held.querySelector('[data-testid="pbh-file"]')).not.toBeNull();
    expect(held.querySelector('[data-testid^="pbh-start-"]')).toBeNull();
  });
  it('says why a start was refused, in plain words, and shows no form', async () => {
    m.start = vi.fn().mockRejectedValue(problem(409, 'airwallex_in_flight'));
    const w = pending();
    mount({ withdrawal: w, currentUserId: 'admin-1' });
    await flush();
    await open();

    (part(w, 'PayNow').querySelector('[data-testid="pbh-first-via-paynow"]') as HTMLInputElement).click();
    await flush();
    (part(w, 'PayNow').querySelector('[data-testid^="pbh-start-"]') as HTMLElement).click();
    await flush();
    await flush();

    expect(q('pbh-notice')!.textContent).toMatch(/Cancel it in the Airwallex dashboard/);
    expect(part(w, 'PayNow').querySelector('[data-testid="pbh-file"]')).toBeNull();
  });
  it('shows a part another admin holds as held (no form), and only an owner may release it', async () => {
    const w = heldBy('admin-2');
    mount({ withdrawal: w, currentUserId: 'admin-1' });
    await flush();
    await open();
    let el = part(w, 'PayNow');
    expect(el.querySelector('[data-testid="pbh-held-other"]')!.textContent).toMatch(/Held by .*jamie/);
    expect(el.querySelector('[data-testid^="pbh-release-"]')).toBeNull();
    expect(el.querySelector('[data-testid="pbh-file"]')).toBeNull();
    while (mounted.length) mounted.pop()!.$destroy();
    document.body.innerHTML = '';

    m.roles = ['owner'];
    mount({ withdrawal: w, currentUserId: 'owner-1' });
    await flush();
    await open();
    el = part(w, 'PayNow');
    expect(el.querySelector('[data-testid^="pbh-release-"]')).not.toBeNull();
  });
  it('releases a part the admin holds, after asking', async () => {
    const w = heldBy('admin-1');
    m.detail = vi.fn().mockResolvedValue({ ok: true, data: pending() });
    mount({ withdrawal: w, currentUserId: 'admin-1' });
    await flush();
    await open();

    (part(w, 'PayNow').querySelector('[data-testid^="pbh-release-"]') as HTMLElement).click();
    await flush();
    await flush();

    expect(window.confirm).toHaveBeenCalled();
    expect(m.release).toHaveBeenCalledWith(WID.mixed, payNowId(w), '1.0');
  });
});

describe('step 2: pay it, then upload the receipt', () => {
  it('a card part offers only the same-card refund to an admin; the owner also gets card cash-out with the red warning and the tick', async () => {
    const w = pending();
    for (const l of w.legs!) {
      l.handHeld = true;
      l.handHeldBy = 'admin-1';
    }
    mount({ withdrawal: w, currentUserId: 'admin-1' });
    await flush();
    await open();
    const card = part(w, 'Card');
    expect(card.textContent).toContain('Refund it to the same card');
    expect(card.querySelector('[data-testid="pbh-via-cashout-paynow"]')).toBeNull();
    expect(card.querySelector('[data-testid="pbh-owner-note"]')).not.toBeNull();
    // nothing is pre-selected: the refund id box shows once the card refund is chosen
    expect(card.querySelector('[data-testid="pbh-refund-id"]')).toBeNull();
    chooseVia(card, 'card_manual_refund');
    await flush();
    expect(card.querySelector('[data-testid="pbh-refund-id"]')).not.toBeNull();
    while (mounted.length) mounted.pop()!.$destroy();
    document.body.innerHTML = '';

    m.roles = ['owner'];
    mount({ withdrawal: w, currentUserId: 'admin-1' });
    await flush();
    await open();
    expect(q('pbh-cashout-warning')).toBeNull();
    q('pbh-via-cashout-paynow')!.click();
    await flush();
    expect(q('pbh-cashout-warning')).not.toBeNull();
    expect(q('pbh-ack')).not.toBeNull();
  });
  it('sends one part with its receipt and refund id, then reads the withdrawal again', async () => {
    const w = pending();
    for (const l of w.legs!) {
      l.handHeld = true;
      l.handHeldBy = 'admin-1';
    }
    const updated = vi.fn();
    const c = mount({ withdrawal: w, currentUserId: 'admin-1' });
    (c as any).$on('updated', updated);
    await flush();
    await open();
    const cardPart = part(w, 'Card');
    const id = cardPart.getAttribute('data-testid')!.replace('pbh-part-', '');
    chooseVia(cardPart, 'card_manual_refund');
    await flush();
    upload(cardPart);
    const refund = cardPart.querySelector<HTMLInputElement>('[data-testid="pbh-refund-id"]')!;
    refund.value = ' rfd_123 ';
    refund.dispatchEvent(new Event('input', { bubbles: true }));
    await flush();

    q(`pbh-submit-${id}`)!.click();
    await flush();
    await flush();

    expect(m.pay).toHaveBeenCalledTimes(1);
    const [wid, legId, version, body] = m.pay.mock.calls[0];
    expect([wid, legId, version]).toEqual([WID.mixed, id, '1.0']);
    expect(body).toMatchObject({ paidVia: 'card_manual_refund', refundId: 'rfd_123', acknowledgeCardCashOut: false });
    expect(m.detail).toHaveBeenCalled();
    expect(updated).toHaveBeenCalled();
  });
  it('counts a part paid by hand in "N of M parts paid" once the fresh read says so', async () => {
    const w = heldBy('admin-1');
    const paidWith = (hand: boolean) => {
      const done = heldBy('admin-1');
      const leg = done.legs!.find(l => l.rail === 'PayNow')!;
      leg.status = 'Completed';
      leg.handHeld = false;
      leg.handPaidVia = hand ? 'paynow' : undefined;
      return done;
    };
    const onlyPayNow = paidWith(true);
    const fresh = vi.fn().mockResolvedValue({ ok: true, data: onlyPayNow });
    m.detail = fresh;
    mount({ withdrawal: w, currentUserId: 'admin-1' });
    await flush();
    await open();
    expect(q('pay-by-hand-progress')!.textContent).toContain('0 of 2');
    const el = part(w, 'PayNow');
    upload(el);
    await flush();

    q(`pbh-submit-${payNowId(w)}`)!.click();
    await flush();
    await flush();

    expect(fresh).toHaveBeenCalled();
    expect(part(w, 'PayNow').querySelector('[data-testid="pbh-done"]')!.textContent).toContain('Paid by hand');
    expect(q('pay-by-hand-progress')!.textContent).toContain('1 of 2');
  });
  it('a single part paid by hand: the dialog says "1 of 1 parts paid" when the withdrawal finishes', async () => {
    const held = WITHDRAWALS[WID.payNowOnly]();
    const hold = (w: WithdrawalRes) => {
      for (const l of w.legs!.filter(x => x.rail === 'PayNow')) {
        l.handHeld = true;
        l.handHeldBy = 'admin-1';
      }
      return w;
    };
    const w = hold(held);
    const done = WITHDRAWALS[WID.payNowOnly]();
    for (const l of done.legs!) {
      l.status = 'Completed';
      l.handHeld = false;
      l.handPaidVia = 'paynow';
    }
    (done.principal as { status?: { status?: string } }).status = { status: 'Completed' };
    m.detail = vi.fn().mockResolvedValue({ ok: true, data: done });
    mount({ withdrawal: w, currentUserId: 'admin-1' });
    await flush();
    await open();
    expect(q('pay-by-hand-progress')!.textContent).toContain('0 of 1');
    const el = document.querySelector<HTMLElement>('[data-testid^="pbh-part-"]')!;
    upload(el);
    await flush();

    (document.querySelector('[data-testid^="pbh-submit-"]') as HTMLElement).click();
    await flush();
    await flush();

    expect(document.querySelector('[data-testid="pbh-done"]')!.textContent).toContain('Paid by hand');
    expect(q('pay-by-hand-progress')!.textContent).toContain('1 of 1');
  });
  it('does not send a part whose form is incomplete, and says what is missing', async () => {
    const w = heldBy('admin-1');
    mount({ withdrawal: w, currentUserId: 'admin-1' });
    await flush();
    await open();
    const el = part(w, 'PayNow');

    q(`pbh-submit-${payNowId(w)}`)!.click();
    await flush();
    expect(m.pay).not.toHaveBeenCalled();
    expect(el.querySelector('[data-testid="pbh-errors"]')!.textContent).toMatch(/how you paid/i);

    chooseVia(el, 'paynow');
    await flush();
    q(`pbh-submit-${payNowId(w)}`)!.click();
    await flush();

    expect(m.pay).not.toHaveBeenCalled();
    expect(el.querySelector('[data-testid="pbh-errors"]')!.textContent).toMatch(/receipt/i);
  });
  it('keeps the refusal on screen when the part moved meanwhile, and tells the admin not to pay again', async () => {
    const w = heldBy('admin-1');
    m.pay = vi.fn().mockRejectedValue(problem(409, 'leg_not_pending'));
    // after the refusal the part is Completed (somebody else finished it): its form is gone
    const after = pending();
    after.legs!.find(l => l.rail === 'PayNow')!.status = 'Completed';
    m.detail = vi.fn().mockResolvedValue({ ok: true, data: after });
    mount({ withdrawal: w, currentUserId: 'admin-1' });
    await flush();
    await open();
    upload(part(w, 'PayNow'));
    await flush();

    q(`pbh-submit-${payNowId(w)}`)!.click();
    await flush();
    await flush();

    const notice = q('pbh-notice')!.textContent ?? '';
    expect(notice).toMatch(/no longer waiting/);
    expect(notice).toMatch(/do NOT pay it again/);
    expect(part(w, 'PayNow').querySelector('[data-testid="pbh-file"]')).toBeNull();
  });
  it('keeps the dialog and its message when the whole withdrawal was cancelled meanwhile', async () => {
    const w = heldBy('admin-1');
    m.pay = vi.fn().mockRejectedValue(problem(409, 'withdrawal_not_pending'));
    const cancelled = pending();
    cancelled.principal.status = { status: 'Cancel' } as never;
    for (const l of cancelled.legs!) l.status = 'Cancelled';
    m.detail = vi.fn().mockResolvedValue({ ok: true, data: cancelled });
    mount({ withdrawal: w, currentUserId: 'admin-1' });
    await flush();
    await open();
    upload(part(w, 'PayNow'));
    await flush();

    q(`pbh-submit-${payNowId(w)}`)!.click();
    await flush();
    await flush();

    expect(q('pay-by-hand-dialog')).not.toBeNull();
    expect(q('pbh-notice')!.textContent).toMatch(/do NOT pay it again/);
  });
  it('a lost answer never says "nothing was paid twice": it says do not pay again', async () => {
    const w = heldBy('admin-1');
    m.pay = vi.fn().mockRejectedValue(new Error('network down'));
    mount({ withdrawal: w, currentUserId: 'admin-1' });
    await flush();
    await open();
    upload(part(w, 'PayNow'));
    await flush();

    q(`pbh-submit-${payNowId(w)}`)!.click();
    await flush();
    await flush();

    const notice = q('pbh-notice')!.textContent ?? '';
    expect(notice).toMatch(/Do not pay again/i);
    expect(notice).not.toMatch(/nothing was paid twice/i);
  });
  describe('a receipt refused for a money-evidence reason (zinc round 5: the hold is kept, the admin may already have paid)', () => {
    for (const code of RECEIPT_EVIDENCE_CODES) {
      it(`${code}: shows the code's words AND "Do not pay again" on its own line, and keeps the dialog, the file and the held state`, async () => {
        const w = heldBy('admin-1');
        m.pay = vi.fn().mockRejectedValue(problem(409, code));
        m.detail = vi.fn().mockResolvedValue({ ok: true, data: heldBy('admin-1') }); // zinc kept the hold
        mount({ withdrawal: w, currentUserId: 'admin-1' });
        await flush();
        await open();
        upload(part(w, 'PayNow'));
        await flush();

        q(`pbh-submit-${payNowId(w)}`)!.click();
        await flush();
        await flush();

        const notice = q('pbh-notice')!.textContent ?? '';
        const [first, second, ...rest] = notice.split('\n');
        expect(first.length).toBeGreaterThan(10);
        expect(first).not.toContain('Do not pay again');
        expect(second).toBe(
          'Do not pay again. Keep the receipt. You still hold this part. Finance must resolve this first; then record the receipt here.',
        );
        expect(rest).toEqual([]);
        // still in the dialog, with the file chosen and the submit available again
        expect(q(`pbh-submit-${payNowId(w)}`)).not.toBeNull();
        expect(part(w, 'PayNow').querySelector('[data-testid="pbh-file"]')).not.toBeNull();
        expect(m.release).not.toHaveBeenCalled();
      });
    }
    it('a refusal that is not about the money evidence (a validation 400) never says "Do not pay again. Keep the receipt"', async () => {
      const w = heldBy('admin-1');
      m.pay = vi.fn().mockRejectedValue(problem(400, 'paid_via_invalid'));
      mount({ withdrawal: w, currentUserId: 'admin-1' });
      await flush();
      await open();
      upload(part(w, 'PayNow'));
      await flush();

      q(`pbh-submit-${payNowId(w)}`)!.click();
      await flush();
      await flush();

      const notice = q('pbh-notice')!.textContent ?? '';
      expect(notice.length).toBeGreaterThan(10);
      expect(notice).not.toContain('Keep the receipt');
      expect(notice).not.toContain('You still hold this part');
    });
    describe('zinc round 6 (B4): a held part with a finance incident never says "Pay it now"', () => {
      const incident = (kind: 'post' | 'late' | 'sibling') => {
        const w = heldBy('admin-1');
        const leg = w.legs!.find(l => l.rail === 'PayNow')!;
        leg.status = 'Failed';
        leg.handHoldPaidVia = 'paynow';
        if (kind === 'post') leg.postSettlementFailure = true;
        if (kind === 'late') leg.lateSettlementOpen = true;
        if (kind === 'sibling') w.legs!.find(l => l.rail === 'Card')!.lateSettlementOpen = true;
        return w;
      };
      for (const kind of ['post', 'late', 'sibling'] as const) {
        it(`${kind}: on a fresh open the hold stays, the finance warning shows, no pay instructions, the receipt step stays`, async () => {
          const w = incident(kind);
          mount({ withdrawal: w, currentUserId: 'admin-1', switchedOn: true });
          await flush();
          await open();
          const text = part(w, 'PayNow').textContent ?? '';
          expect(text).not.toContain('Pay it now');
          expect(q('pbh-holding')).not.toBeNull();
          expect(q('pbh-holding-incident')!.textContent).toContain('Do not pay it');
          // no literal pay-to / card-refund instruction either: the warning replaces every pay instruction
          expect(part(w, 'PayNow').querySelector('[data-testid="pbh-where"]')).toBeNull();
          expect(part(w, 'PayNow').querySelector('[data-testid="pbh-file"]')).not.toBeNull();
          expect(q(`pbh-release-${payNowId(w)}`) ?? q(`pbh-submit-${payNowId(w)}`)).not.toBeNull();
        });
      }
      it('after a reload that brings the incident in, the instructions are replaced by the warning', async () => {
        const w = heldBy('admin-1');
        const after = incident('late');
        m.detail = vi.fn().mockResolvedValue({ ok: true, data: after });
        m.pay = vi.fn().mockRejectedValue(problem(409, 'withdrawals_frozen'));
        mount({ withdrawal: w, currentUserId: 'admin-1', switchedOn: true });
        await flush();
        await open();
        expect(part(w, 'PayNow').textContent).toContain('Pay it now');
        upload(part(w, 'PayNow'));
        await flush();
        q(`pbh-submit-${payNowId(w)}`)!.click();
        await flush();
        await flush();
        const text = part(w, 'PayNow').textContent ?? '';
        expect(text).not.toContain('Pay it now');
        expect(q('pbh-holding-incident')).not.toBeNull();
        expect(part(w, 'PayNow').querySelector('[data-testid="pbh-where"]')).toBeNull();
      });
      it('a held part with no incident still says what to do', async () => {
        const w = heldBy('admin-1');
        mount({ withdrawal: w, currentUserId: 'admin-1', switchedOn: true });
        await flush();
        await open();
        expect(part(w, 'PayNow').textContent).toContain('Pay it now');
        expect(q('pbh-holding-incident')).toBeNull();
        expect(part(w, 'PayNow').querySelector('[data-testid="pbh-where"]')).not.toBeNull();
      });
    });
    it('the new words exist, as text, in every language (a string is checked first: toMatch passes on undefined here)', () => {
      const path = (o: unknown, p: string): unknown =>
        p.split('.').reduce<unknown>((x, k) => (x as Record<string, unknown> | undefined)?.[k], o);
      for (const cat of [en, ms, zh]) {
        for (const key of [
          'withdrawals.pieces.problem.hand_pay_evidence_changed',
          'withdrawals.payByHand.submitEvidenceRefused',
          'withdrawals.payByHand.holdingIncident',
        ]) {
          const v = path(cat, key);
          expect(typeof v === 'string').toBe(true);
          expect((v as string).trim().length).toBeGreaterThan(10);
        }
      }
    });
  });
});

describe('round 3', () => {
  it('is disabled with a plain reason while the server switch is off', async () => {
    mount({ withdrawal: pending(), currentUserId: 'admin-1', switchedOn: false });
    await flush();
    const b = q('pay-by-hand-trigger') as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(q('pay-by-hand-why')!.textContent).toMatch(/switched off on the server/);
  });
  it('Start stays greyed until the way of paying is chosen, on a PayNow part too', async () => {
    const w = pending();
    mount({ withdrawal: w, currentUserId: 'admin-1', viewerIsOwner: false, switchedOn: true });
    await flush();
    await open();
    const el = part(w, 'PayNow');
    const start = el.querySelector<HTMLButtonElement>('[data-testid^="pbh-start-"]')!;
    expect(start.disabled).toBe(true);
    expect(el.querySelector('[data-testid="pbh-errors-start"]')!.textContent).toContain('Pick how you paid it.');
    start.click();
    await flush();
    expect(m.start).not.toHaveBeenCalled();
    (el.querySelector('[data-testid="pbh-first-via-bank"]') as HTMLInputElement).click();
    await flush();
    expect(el.querySelector<HTMLButtonElement>('[data-testid^="pbh-start-"]')!.disabled).toBe(false);
    expect(el.querySelector('[data-testid="pbh-errors-start"]')).toBeNull();
    el.querySelector<HTMLButtonElement>('[data-testid^="pbh-start-"]')!.click();
    await flush();
    expect(m.start.mock.calls.find(c => c[1] === payNowId(w))![3]).toEqual({ paidVia: 'bank' });
  });
  it('an owner cash-out of a card part needs the tick and a reason (10+) BEFORE Start, and Start sends them', async () => {
    const w = pending();
    mount({ withdrawal: w, currentUserId: 'owner-1', viewerIsOwner: true, switchedOn: true });
    await flush();
    await open();
    const card = part(w, 'Card');
    const start = () => card.querySelector<HTMLButtonElement>('[data-testid^="pbh-start-"]')!;
    (card.querySelector('[data-testid="pbh-first-via-cashout-paynow"]') as HTMLInputElement).click();
    await flush();
    // the red warning, the tick and the reason are on screen BEFORE Start, which stays greyed
    expect(card.querySelector('[data-testid="pbh-first-cashout-warning"]')).not.toBeNull();
    expect(start().disabled).toBe(true);
    expect(card.querySelector('[data-testid="pbh-errors-start"]')!.textContent).toMatch(/Tick the box/);
    const note = card.querySelector<HTMLTextAreaElement>('[data-testid="pbh-first-note"]')!;
    note.value = 'too short';
    note.dispatchEvent(new Event('input', { bubbles: true }));
    (card.querySelector('[data-testid="pbh-first-ack"]') as HTMLInputElement).click();
    await flush();
    expect(start().disabled).toBe(true);
    expect(card.querySelector('[data-testid="pbh-errors-start"]')!.textContent).toMatch(/at least 10 characters/);
    note.value = '  the card cannot be refunded  ';
    note.dispatchEvent(new Event('input', { bubbles: true }));
    await flush();
    expect(start().disabled).toBe(false);
    start().click();
    await flush();
    const call = m.start.mock.calls.find(c => c[1] === w.legs!.find(l => l.rail === 'Card')!.id)!;
    expect(call[2]).toBe('1.0');
    expect(call[3]).toEqual({ paidVia: 'paynow', acknowledgeCardCashOut: true, note: 'the card cannot be refunded' });
  });
  it('a plain admin cannot pick a cash-out of card money: only the card refund, with the owner-only note', async () => {
    const w = pending();
    mount({ withdrawal: w, currentUserId: 'admin-1', viewerIsOwner: false, switchedOn: true });
    await flush();
    await open();
    const card = part(w, 'Card');
    expect(card.querySelector('[data-testid="pbh-first-via-cashout-paynow"]')).toBeNull();
    expect(card.querySelector('[data-testid="pbh-first-via-cashout-bank"]')).toBeNull();
    expect(card.querySelector('[data-testid="pbh-owner-note"]')!.textContent).toMatch(/owners only/);
    expect(card.querySelector('[data-testid="pbh-first-cashout-warning"]')).toBeNull();
    expect(card.querySelector<HTMLButtonElement>('[data-testid^="pbh-start-"]')!.disabled).toBe(true);
    (card.querySelector('[data-testid="pbh-first-via-card_manual_refund"]') as HTMLInputElement).click();
    await flush();
    card.querySelector<HTMLButtonElement>('[data-testid^="pbh-start-"]')!.click();
    await flush();
    const call = m.start.mock.calls.find(c => c[1] === w.legs!.find(l => l.rail === 'Card')!.id)!;
    expect(call[3]).toEqual({ paidVia: 'card_manual_refund' });
  });
  it('a hold older than a day is flagged in the dialog', async () => {
    const w = heldBy('someone-else');
    w.legs!.find(l => l.rail === 'PayNow')!.handHeldAt = '2026-12-01T00:00:00Z';
    mount({ withdrawal: w, currentUserId: 'owner-1', viewerIsOwner: true, switchedOn: true });
    await flush();
    await open();
    expect(part(w, 'PayNow').querySelector('[data-testid="pbh-held-stale"]')!.textContent).toMatch(/more than a day/);
  });
});

describe('round 5: a held part keeps the way declared at Start', () => {
  const holdWith = (rail: 'Card' | 'PayNow', via: string | null, by = 'admin-1'): WithdrawalRes => {
    const w = pending();
    const l = w.legs!.find(x => x.rail === rail)!;
    l.handHeld = true;
    l.handHeldBy = by;
    l.handHeldAt = '2026-12-22T03:00:00Z';
    l.handHoldPaidVia = via;
    return w;
  };
  const ids = (el: Element) =>
    [...el.querySelectorAll('input[type="radio"]')].map(i => (i as HTMLElement).dataset.testid);
  const checkedVia = (el: Element) => el.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.value ?? null;

  it('reload of an existing PayNow hold: the declared way is restored and shown, the card class is not offered', async () => {
    const w = holdWith('PayNow', 'bank');
    mount({ withdrawal: w, currentUserId: 'admin-1' });
    await flush();
    await open();
    const el = part(w, 'PayNow');
    expect(checkedVia(el)).toBe('bank');
    expect(el.querySelector('[data-testid="pbh-held-via"]')!.textContent).toMatch(/Bank transfer|bank/i);
    expect(ids(el)).toEqual(['pbh-via-paynow', 'pbh-via-bank']);
    expect(ids(el)).not.toContain('pbh-via-card_manual_refund');
  });
  it('a hold declared as PayNow still lets the admin switch to bank (same class), and sends it', async () => {
    const w = holdWith('PayNow', 'paynow');
    mount({ withdrawal: w, currentUserId: 'admin-1' });
    await flush();
    await open();
    const el = part(w, 'PayNow');
    expect(checkedVia(el)).toBe('paynow');
    chooseVia(el, 'bank');
    await flush();
    upload(el);
    await flush();
    q(`pbh-submit-${payNowId(w)}`)!.click();
    await flush();
    expect(m.pay.mock.calls[0][3]).toMatchObject({ paidVia: 'bank' });
  });
  it('a card refund hold offers ONLY the card refund (no PayNow / bank cash-out), even for an owner', async () => {
    const w = holdWith('Card', 'card_manual_refund');
    mount({ withdrawal: w, currentUserId: 'admin-1', viewerIsOwner: true, switchedOn: true });
    await flush();
    await open();
    const el = part(w, 'Card');
    expect(checkedVia(el)).toBe('card_manual_refund');
    expect(ids(el)).toEqual(['pbh-via-card_manual_refund']);
    expect(el.querySelector('[data-testid="pbh-cashout-warning"]')).toBeNull();
    expect(el.querySelector('[data-testid="pbh-held-via"]')).not.toBeNull();
  });
  it('a card-money cash-out hold offers only PayNow / bank cash-outs, never the card refund', async () => {
    const w = holdWith('Card', 'paynow');
    mount({ withdrawal: w, currentUserId: 'admin-1', viewerIsOwner: true, switchedOn: true });
    await flush();
    await open();
    const el = part(w, 'Card');
    expect(checkedVia(el)).toBe('paynow');
    expect(ids(el)).toEqual(['pbh-via-cashout-paynow', 'pbh-via-cashout-bank']);
    expect(el.querySelector('[data-testid="pbh-cashout-warning"]')).not.toBeNull();
  });
  it('release + restart: after the release every choice is back, nothing is preselected, and a new choice can be started', async () => {
    const w = holdWith('Card', 'card_manual_refund');
    const free = pending();
    m.detail = vi.fn().mockResolvedValue({ ok: true, data: free });
    mount({ withdrawal: w, currentUserId: 'admin-1', viewerIsOwner: true, switchedOn: true });
    await flush();
    await open();
    expect(ids(part(w, 'Card'))).toEqual(['pbh-via-card_manual_refund']);
    q(`pbh-release-${w.legs!.find(l => l.rail === 'Card')!.id}`)!.click();
    await flush();
    await flush();
    expect(m.release).toHaveBeenCalledTimes(1);
    const el = part(free, 'Card');
    expect(el.dataset.state).toBe('ready');
    expect(el.querySelector('[data-testid="pbh-held-via"]')).toBeNull();
    // the start form offers the whole set again, none chosen
    const first = [...el.querySelectorAll('input[type="radio"]')].map(i => (i as HTMLElement).dataset.testid);
    expect(first).toEqual([
      'pbh-first-via-card_manual_refund',
      'pbh-first-via-cashout-paynow',
      'pbh-first-via-cashout-bank',
    ]);
    expect(checkedVia(el)).toBeNull();
    // and a NEW choice (the cash-out this time) starts
    (el.querySelector('[data-testid="pbh-first-via-cashout-bank"]') as HTMLInputElement).click();
    await flush();
    (el.querySelector('[data-testid="pbh-first-ack"]') as HTMLInputElement).click();
    const note = el.querySelector<HTMLTextAreaElement>('[data-testid="pbh-first-note"]')!;
    note.value = 'the card cannot be refunded';
    note.dispatchEvent(new Event('input', { bubbles: true }));
    await flush();
    el.querySelector<HTMLButtonElement>('[data-testid^="pbh-start-"]')!.click();
    await flush();
    expect(m.start.mock.calls[0][3]).toMatchObject({ paidVia: 'bank', acknowledgeCardCashOut: true });
  });
  describe('#486 follow-up 6: a real refresh, and a Release whose read-back fails first', () => {
    const cardId = (w: WithdrawalRes) => w.legs!.find(l => l.rail === 'Card')!.id;
    const typeInto = (el: Element, testid: string, value: string) => {
      const input = el.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-testid="${testid}"]`)!;
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const start = (el: Element) => el.querySelector<HTMLButtonElement>('[data-testid^="pbh-start-"]')!;
    const release = (el: Element) => el.querySelector<HTMLButtonElement>('[data-testid^="pbh-release-"]')!;
    /** the part as it must read once zinc answered the Release: free again, with nothing of the hold or of the receipt on screen */
    const expectFree = (w: WithdrawalRes, owner: boolean) => {
      const el = part(w, 'Card');
      expect(el.dataset.state).toBe('ready');
      for (const testid of [
        'pbh-where',
        'pbh-holding',
        'pbh-held-via',
        'pbh-refund-id',
        'pbh-ack',
        'pbh-cashout-warning',
        'pbh-file',
        'pbh-note',
        `pbh-submit-${cardId(w)}`,
        `pbh-release-${cardId(w)}`,
      ]) {
        expect(el.querySelector(`[data-testid="${testid}"]`), testid).toBeNull();
      }
      expect(el.textContent).not.toContain('You are now holding');
      // a new decision: the whole set is offered again, and nothing is picked
      expect(ids(el)).toEqual(
        owner
          ? ['pbh-first-via-card_manual_refund', 'pbh-first-via-cashout-paynow', 'pbh-first-via-cashout-bank']
          : ['pbh-first-via-card_manual_refund'],
      );
      expect(el.querySelector('[data-testid="pbh-owner-note"]') !== null).toBe(!owner);
      expect(checkedVia(el)).toBeNull();
      expect(start(el).disabled).toBe(true);
    };
    for (const owner of [true, false]) {
      it(`a Release zinc answered, whose read-back fails first: the part is free on screen at once, with no pay instruction and no upload form (viewer: ${owner ? 'owner' : 'plain admin'})`, async () => {
        const w = holdWith('Card', 'card_manual_refund');
        const read = vi.fn().mockResolvedValue({ ok: false }); // every read after the Release fails
        m.detail = read;
        mount({ withdrawal: w, currentUserId: 'admin-1', viewerIsOwner: owner, switchedOn: true });
        await flush();
        await open();
        let el = part(w, 'Card');
        expect(el.dataset.state).toBe('holding');
        expect(el.textContent).toContain('You are now holding');
        typeInto(el, 'pbh-refund-id', 'rfd_old');
        typeInto(el, 'pbh-note', 'the card could not be refunded');
        release(el).click();
        await flush();
        await flush();

        expect(m.release).toHaveBeenCalledTimes(1);
        expect(read).toHaveBeenCalledTimes(1);
        expect(toast.info).toHaveBeenCalledWith('Released. The part is free again.');
        expect(toast.error).not.toHaveBeenCalled();
        expect(q('pbh-notice')).toBeNull();
        expectFree(w, owner);
      });
    }
    it('the Start form is clean from the moment zinc answers, not only once the read-back has answered (it can be slow)', async () => {
      const w = holdWith('Card', 'paynow'); // a cash-out hold: the tick and a reason were given at Start
      let answer: (value: unknown) => void = () => {};
      const read = vi.fn(() => new Promise<unknown>(resolve => (answer = resolve)));
      m.detail = read;
      mount({ withdrawal: w, currentUserId: 'admin-1', viewerIsOwner: true, switchedOn: true });
      await flush();
      await open();
      let el = part(w, 'Card');
      (el.querySelector('[data-testid="pbh-ack"]') as HTMLInputElement).click();
      typeInto(el, 'pbh-note', 'the old reason for the cash-out');
      await flush();
      release(el).click();
      await flush();
      await flush();

      // zinc answered; the read-back is still out
      expect(m.release).toHaveBeenCalledTimes(1);
      expect(read).toHaveBeenCalledTimes(1);
      el = part(w, 'Card');
      expect(el.dataset.state).toBe('ready');
      // nothing of the old choice (its way, its tick, its reason) is on screen while the read is out
      expect(checkedVia(el)).toBeNull();
      expect(el.querySelector('[data-testid="pbh-first-ack"]')).toBeNull();
      expect(el.querySelector('[data-testid="pbh-first-note"]')).toBeNull();
      expect(el.querySelector('[data-testid="pbh-first-cashout-warning"]')).toBeNull();
      expect(el.textContent).not.toContain('the old reason for the cash-out');
      // and nothing can be started before the read is back
      expect(start(el).disabled).toBe(true);

      answer({ ok: true, data: pending() });
      await flush();
      await flush();
      expectFree(w, true);
    });
    it('then a hold restarted elsewhere with the other class replaces a pick of the wrong class, on the read after the refused Start; the replaced pick is what gets sent', async () => {
      const w = holdWith('Card', 'card_manual_refund');
      // started from another tab while this page still showed the card-refund hold: a cash-out now
      const restarted = holdWith('Card', 'paynow');
      const read = vi
        .fn()
        .mockResolvedValueOnce({ ok: false }) // after the Release: the read fails
        .mockResolvedValue({ ok: true, data: restarted }); // after the refused Start: it works
      m.detail = read;
      m.start = vi.fn().mockRejectedValue(problem(409, 'hand_hold_paid_via_differs'));
      mount({ withdrawal: w, currentUserId: 'admin-1', viewerIsOwner: true, switchedOn: true });
      await flush();
      await open();
      release(part(w, 'Card')).click();
      await flush();
      await flush();
      expectFree(w, true);
      expect(read).toHaveBeenCalledTimes(1);

      // the admin picks the old way again (the other class by now) and presses Start
      let el = part(w, 'Card');
      (el.querySelector('[data-testid="pbh-first-via-card_manual_refund"]') as HTMLInputElement).click();
      await flush();
      expect(checkedVia(el)).toBe('card_manual_refund');
      expect(start(el).disabled).toBe(false);
      start(el).click();
      await flush();
      await flush();

      expect(m.start).toHaveBeenCalledTimes(1);
      expect(m.start.mock.calls[0][3]).toEqual({ paidVia: 'card_manual_refund' });
      expect(read).toHaveBeenCalledTimes(2);
      expect(q('pbh-notice')!.textContent).toContain('You started this part with a different way of paying');
      // the real refresh brought the hold declared as a cash-out: the wrong-class pick is gone, the declared way is checked
      el = part(w, 'Card');
      expect(el.dataset.state).toBe('holding');
      expect(ids(el)).toEqual(['pbh-via-cashout-paynow', 'pbh-via-cashout-bank']);
      expect(checkedVia(el)).toBe('paynow');
      expect(el.querySelector('[data-testid="pbh-refund-id"]')).toBeNull();
      expect(el.querySelector('[data-testid="pbh-held-via"]')!.textContent).toBe(
        'You said you would pay it: Paid card money out by PayNow (owner only). The receipt must be of the same kind: PayNow and bank transfer both count as cash; a refund to the same card is the other kind.',
      );
      expect(el.querySelector('[data-testid="pbh-cashout-warning"]')).not.toBeNull();
      // and what is sent is the replaced pick, with the owner's tick and reason
      (el.querySelector('[data-testid="pbh-ack"]') as HTMLInputElement).click();
      typeInto(el, 'pbh-note', 'the card refund cannot work');
      upload(el);
      await flush();
      q(`pbh-submit-${cardId(w)}`)!.click();
      await flush();
      expect(m.pay).toHaveBeenCalledTimes(1);
      expect(m.pay.mock.calls[0][3]).toMatchObject({
        paidVia: 'paynow',
        acknowledgeCardCashOut: true,
        note: 'the card refund cannot work',
      });
      expect('refundId' in (m.pay.mock.calls[0][3] as object)).toBe(false);
    });
    it('the same when the page hands the dialog its next read: a legacy card hold, a card-refund pick, then the hold restarted as a cash-out', async () => {
      const w = holdWith('Card', null); // legacy first: nothing declared, a pick is allowed
      const c = mount({ withdrawal: w, currentUserId: 'admin-1', viewerIsOwner: true, switchedOn: true });
      await flush();
      await open();
      let el = part(w, 'Card');
      expect(ids(el)).toEqual(['pbh-via-card_manual_refund', 'pbh-via-cashout-paynow', 'pbh-via-cashout-bank']);
      chooseVia(el, 'card_manual_refund');
      await flush();
      expect(checkedVia(el)).toBe('card_manual_refund');
      typeInto(el, 'pbh-refund-id', 'rfd_wrong_class');

      // the hold restarted elsewhere with the other class; the page's live read hands it to the dialog
      const restarted = holdWith('Card', 'bank');
      (c as unknown as { $set(props: Record<string, unknown>): void }).$set({ withdrawal: restarted });
      await flush();

      el = part(w, 'Card');
      expect(el.dataset.state).toBe('holding');
      expect(checkedVia(el)).toBe('bank');
      expect(el.querySelector('[data-testid="pbh-refund-id"]')).toBeNull();
      expect(ids(el)).toEqual(['pbh-via-cashout-paynow', 'pbh-via-cashout-bank']);
      (el.querySelector('[data-testid="pbh-ack"]') as HTMLInputElement).click();
      typeInto(el, 'pbh-note', 'the card refund cannot work');
      upload(el);
      await flush();
      q(`pbh-submit-${cardId(w)}`)!.click();
      await flush();
      expect(m.pay).toHaveBeenCalledTimes(1);
      expect(m.pay.mock.calls[0][3]).toMatchObject({ paidVia: 'bank', acknowledgeCardCashOut: true });
      expect('refundId' in (m.pay.mock.calls[0][3] as object)).toBe(false);
    });
    it('a Release whose read-back fails first keeps nothing of the old receipt (typed refund id, note, the errors shown) for the next hold of the same part', async () => {
      const w = holdWith('Card', 'card_manual_refund');
      const read = vi
        .fn()
        .mockResolvedValueOnce({ ok: false }) // after the Release: the read fails
        .mockResolvedValue({ ok: true, data: holdWith('Card', 'card_manual_refund') }); // after the new Start
      m.detail = read;
      mount({ withdrawal: w, currentUserId: 'admin-1', viewerIsOwner: false, switchedOn: true });
      await flush();
      await open();
      let el = part(w, 'Card');
      typeInto(el, 'pbh-refund-id', 'rfd_old');
      typeInto(el, 'pbh-note', 'paid before the release');
      // a submit without the receipt shows what is missing (the form is "touched" from then on)
      q(`pbh-submit-${cardId(w)}`)!.click();
      await flush();
      expect(el.querySelector('[data-testid="pbh-errors"]')!.textContent).toContain('Upload the receipt.');
      release(el).click();
      await flush();
      await flush();
      expectFree(w, false);

      // the same way, started again: a new decision, so its receipt form starts empty
      el = part(w, 'Card');
      (el.querySelector('[data-testid="pbh-first-via-card_manual_refund"]') as HTMLInputElement).click();
      await flush();
      start(el).click();
      await flush();
      await flush();
      expect(m.start).toHaveBeenCalledTimes(1);
      expect(m.start.mock.calls[0][3]).toEqual({ paidVia: 'card_manual_refund' });
      expect(read).toHaveBeenCalledTimes(2);
      el = part(w, 'Card');
      expect(el.dataset.state).toBe('holding');
      expect(el.querySelector<HTMLInputElement>('[data-testid="pbh-refund-id"]')!.value).toBe('');
      expect(el.querySelector<HTMLTextAreaElement>('[data-testid="pbh-note"]')!.value).toBe('');
      expect(el.querySelector('[data-testid="pbh-errors"]')).toBeNull();
    });
  });
  it('a LEGACY hold (declared way null): every choice, none preselected, no "declared" line; zinc decides', async () => {
    const w = holdWith('Card', null);
    mount({ withdrawal: w, currentUserId: 'admin-1', viewerIsOwner: true, switchedOn: true });
    await flush();
    await open();
    const el = part(w, 'Card');
    expect(ids(el)).toEqual(['pbh-via-card_manual_refund', 'pbh-via-cashout-paynow', 'pbh-via-cashout-bank']);
    expect(checkedVia(el)).toBeNull();
    expect(el.querySelector('[data-testid="pbh-held-via"]')).toBeNull();
  });
  it('a hold without the field at all (older zinc) behaves like a legacy hold', async () => {
    const w = heldBy('admin-1');
    expect('handHoldPaidVia' in w.legs!.find(l => l.rail === 'PayNow')!).toBe(false);
    mount({ withdrawal: w, currentUserId: 'admin-1' });
    await flush();
    await open();
    expect(ids(part(w, 'PayNow'))).toEqual(['pbh-via-paynow', 'pbh-via-bank']);
  });
  it('the new text exists in en, ms and zh (a string first: toMatch passes on undefined)', async () => {
    const en = (await import('$lib/i18n/locales/en.json')).default as any;
    const ms = (await import('$lib/i18n/locales/ms.json')).default as any;
    const zh = (await import('$lib/i18n/locales/zh.json')).default as any;
    for (const cat of [en, ms, zh]) {
      const s = cat.withdrawals.payByHand.heldVia;
      expect(typeof s).toBe('string');
      expect(s.length).toBeGreaterThan(10);
      expect(s).toContain('{via}');
    }
    expect(zh.withdrawals.payByHand.heldVia).toMatch(/[\u4e00-\u9fff]/);
    expect(ms.withdrawals.payByHand.heldVia).not.toBe(en.withdrawals.payByHand.heldVia);
  });
});

describe('#486 follow-up 7: a held PayNow part goes by the card-money decision zinc kept at Start', () => {
  const CARD_SLICE = [
    {
      lotId: '8c0a0000-0000-4000-8000-000000000001',
      amount: 20,
      source: 'Card',
      pieceCreatedAt: '2026-10-01T09:30:00Z',
    },
  ];
  /**
   * The mixed withdrawal, its PayNow part held by admin-1 and declared PayNow. `stored` = the decision kept in the hold
   * (undefined = the field is absent: an older zinc); `cardMoneyNow` = its slices say card money by now.
   */
  const heldPayNow = (stored: boolean | null | undefined, cardMoneyNow: boolean): WithdrawalRes => {
    const w = pending();
    const l = w.legs!.find(x => x.rail === 'PayNow')!;
    l.handHeld = true;
    l.handHeldBy = 'admin-1';
    l.handHeldAt = '2026-12-22T03:00:00Z';
    l.handHoldPaidVia = 'paynow';
    if (stored !== undefined) l.handHoldCardMoney = stored;
    if (cardMoneyNow) {
      l.slices = CARD_SLICE as never;
      l.railChanged = true;
    }
    return w;
  };
  const radios = (el: Element) =>
    [...el.querySelectorAll<HTMLInputElement>('input[type="radio"]')].map(i => i.dataset.testid);
  const CASH_OUT = ['pbh-via-cashout-paynow', 'pbh-via-cashout-bank'];
  const PLAIN = ['pbh-via-paynow', 'pbh-via-bank'];
  /** one dialog on screen at a time (parts are found by id in the whole document) */
  const shown = async (w: WithdrawalRes, owner: boolean) => {
    while (mounted.length) mounted.pop()!.$destroy();
    document.body.innerHTML = '';
    mount({ withdrawal: w, currentUserId: 'admin-1', viewerIsOwner: owner, switchedOn: true });
    await flush();
    await open();
    return part(w, 'PayNow');
  };
  const tickAndNote = (el: Element, note: string) => {
    (el.querySelector('[data-testid="pbh-ack"]') as HTMLInputElement | null)?.click();
    const box = el.querySelector<HTMLTextAreaElement>('[data-testid="pbh-note"]')!;
    box.value = note;
    box.dispatchEvent(new Event('input', { bubbles: true }));
  };

  it('stored TRUE, plain PayNow slices by now: still a cash-out for an owner (red warning, tick, reason), and the tick is what gets sent', async () => {
    const w = heldPayNow(true, false);
    const el = await shown(w, true);
    expect(el.dataset.state).toBe('holding');
    expect(radios(el)).toEqual(CASH_OUT);
    expect(el.querySelector('[data-testid="pbh-cashout-warning"]')!.textContent).toContain('This part is card money');
    expect(el.querySelector('[data-testid="pbh-ack"]')).not.toBeNull();
    expect(el.textContent).toContain('Why are you doing this? (at least 10 characters)');
    expect(el.querySelector('[data-testid="pbh-owner-note"]')).toBeNull();
    upload(el);
    await flush();
    q(`pbh-submit-${payNowId(w)}`)!.click();
    await flush();
    expect(m.pay).not.toHaveBeenCalled();
    expect(el.querySelector('[data-testid="pbh-errors"]')!.textContent).toContain('Tick the box.');
    tickAndNote(el, 'the card refund cannot work');
    await flush();
    q(`pbh-submit-${payNowId(w)}`)!.click();
    await flush();
    expect(m.pay).toHaveBeenCalledTimes(1);
    expect(m.pay.mock.calls[0][3]).toMatchObject({
      paidVia: 'paynow',
      note: 'the card refund cannot work',
      acknowledgeCardCashOut: true,
    });
  });
  it('stored TRUE, plain PayNow slices by now: a plain admin still gets no way at all (owner only)', async () => {
    const w = heldPayNow(true, false);
    const el = await shown(w, false);
    expect(el.dataset.state).toBe('holding');
    expect(radios(el)).toEqual([]);
    expect(el.querySelector('[data-testid="pbh-owner-note"]')!.textContent).toBe(
      'Paying card money out as cash is for owners only.',
    );
    upload(el);
    await flush();
    q(`pbh-submit-${payNowId(w)}`)!.click();
    await flush();
    expect(m.pay).not.toHaveBeenCalled();
    expect(el.querySelector('[data-testid="pbh-errors"]')!.textContent).toContain('Only an owner can do this.');
  });
  for (const owner of [false, true]) {
    it(`stored FALSE, card-money slices by now: not a cash-out, so ${owner ? 'an owner' : 'a plain admin'} pays it like any PayNow part (no tick, no reason), and no tick is sent`, async () => {
      const w = heldPayNow(false, true);
      const el = await shown(w, owner);
      expect(el.dataset.state).toBe('holding');
      expect(radios(el)).toEqual(PLAIN);
      expect(el.querySelector('[data-testid="pbh-cashout-warning"]')).toBeNull();
      expect(el.querySelector('[data-testid="pbh-ack"]')).toBeNull();
      expect(el.querySelector('[data-testid="pbh-owner-note"]')).toBeNull();
      expect(el.textContent).toContain('Note (optional)');
      expect(el.textContent).not.toContain('Why are you doing this?');
      chooseVia(el, 'bank');
      upload(el);
      await flush();
      q(`pbh-submit-${payNowId(w)}`)!.click();
      await flush();
      expect(m.pay).toHaveBeenCalledTimes(1);
      const { file, ...body } = m.pay.mock.calls[0][3] as Record<string, unknown>;
      expect(body).toEqual({ paidVia: 'bank', acknowledgeCardCashOut: false });
    });
  }
  /** the two holds without a decision: null (a legacy hold) and no field at all (an older zinc) */
  const NO_DECISION: [stored: boolean | null | undefined, name: string][] = [
    [null, 'null'],
    [undefined, 'absent'],
  ];
  for (const [stored, name] of NO_DECISION) {
    it(`stored ${name} (a legacy hold, an older zinc): the part is read as it is now`, async () => {
      expect('handHoldCardMoney' in heldPayNow(stored, true).legs!.find(l => l.rail === 'PayNow')!).toBe(
        stored !== undefined,
      );
      // card money by its slices now: owner only, with the red warning
      let el = await shown(heldPayNow(stored, true), false);
      expect(radios(el)).toEqual([]);
      expect(el.querySelector('[data-testid="pbh-owner-note"]')).not.toBeNull();
      el = await shown(heldPayNow(stored, true), true);
      expect(radios(el)).toEqual(CASH_OUT);
      expect(el.querySelector('[data-testid="pbh-cashout-warning"]')).not.toBeNull();
      // plain PayNow by its slices now: any admin, nothing extra
      el = await shown(heldPayNow(stored, false), false);
      expect(radios(el)).toEqual(PLAIN);
      expect(el.querySelector('[data-testid="pbh-cashout-warning"]')).toBeNull();
    });
  }
  it('a FREE part never reads a stored value: its slices decide who may start it', async () => {
    const w = heldPayNow(true, false);
    w.legs!.find(l => l.rail === 'PayNow')!.handHeld = false; // a TRUE is left over on a part nobody holds
    let el = await shown(w, false);
    expect(el.dataset.state).toBe('ready');
    expect(radios(el)).toEqual(['pbh-first-via-paynow', 'pbh-first-via-bank']);
    expect(el.querySelector('[data-testid="pbh-owner-note"]')).toBeNull();

    const cardNow = heldPayNow(false, true);
    cardNow.legs!.find(l => l.rail === 'PayNow')!.handHeld = false; // a FALSE is left over
    el = await shown(cardNow, false);
    expect(el.dataset.state).toBe('disabled');
    expect(el.querySelector('[data-testid="pbh-disabled"]')!.textContent).toBe(
      'Not for you: this part is card money that Approve will not send as cash, so only an owner can pay it out.',
    );
  });
  it('a card part never reads the stored value: a hold declared as the same-card refund offers only that, even with a TRUE kept in the hold', async () => {
    const w = pending();
    Object.assign(w.legs!.find(l => l.rail === 'Card')!, {
      handHeld: true,
      handHeldBy: 'admin-1',
      handHeldAt: '2026-12-22T03:00:00Z',
      handHoldPaidVia: 'card_manual_refund',
      handHoldCardMoney: true,
    });
    await shown(w, true);
    const el = part(w, 'Card');
    expect(el.dataset.state).toBe('holding');
    expect(radios(el)).toEqual(['pbh-via-card_manual_refund']);
    expect(el.querySelector('[data-testid="pbh-cashout-warning"]')).toBeNull();
    expect(el.querySelector('[data-testid="pbh-refund-id"]')).not.toBeNull();
  });
});

describe('#486 follow-up 8: the "declared way" line says the rule is the class', () => {
  const EN =
    'You said you would pay it: {via}. The receipt must be of the same kind: PayNow and bank transfer both count as cash; a refund to the same card is the other kind.';
  const MS =
    'Anda menyatakan akan membayarnya: {via}. Resit mesti jenis yang sama: PayNow dan pindahan bank kedua-duanya dikira tunai; bayaran balik ke kad yang sama ialah jenis yang satu lagi.';
  const ZH = '你声明的付款方式：{via}。收据必须是同一类：PayNow 和银行转账都算现金；退回同一张卡属于另一类。';
  const heldVia = (cat: unknown): unknown =>
    (cat as { withdrawals: { payByHand: { heldVia: unknown } } }).withdrawals.payByHand.heldVia;
  it('the three catalogs carry the class rule, each with one {via} slot (a string first: toMatch passes on undefined)', () => {
    for (const [cat, text] of [
      [en, EN],
      [ms, MS],
      [zh, ZH],
    ] as const) {
      expect(typeof heldVia(cat)).toBe('string');
      expect(heldVia(cat)).toBe(text);
      expect(text.split('{via}')).toHaveLength(2);
    }
    // the old line named only "the same kind", which read as "the same way"
    for (const cat of [en, ms, zh])
      expect(heldVia(cat)).not.toContain('You can only record a receipt of the same kind.');
  });
  it('a hold declared as a bank transfer shows the line with its way and the class rule, and takes a PayNow receipt', async () => {
    const w = pending();
    Object.assign(w.legs!.find(l => l.rail === 'PayNow')!, {
      handHeld: true,
      handHeldBy: 'admin-1',
      handHeldAt: '2026-12-22T03:00:00Z',
      handHoldPaidVia: 'bank',
    });
    mount({ withdrawal: w, currentUserId: 'admin-1', switchedOn: true });
    await flush();
    await open();
    const el = part(w, 'PayNow');
    expect(el.querySelector('[data-testid="pbh-held-via"]')!.textContent).toBe(
      'You said you would pay it: Bank transfer. The receipt must be of the same kind: PayNow and bank transfer both count as cash; a refund to the same card is the other kind.',
    );
    chooseVia(el, 'paynow');
    upload(el);
    await flush();
    q(`pbh-submit-${payNowId(w)}`)!.click();
    await flush();
    expect(m.pay).toHaveBeenCalledTimes(1);
    const { file, ...body } = m.pay.mock.calls[0][3] as Record<string, unknown>;
    expect(body).toEqual({ paidVia: 'paynow', acknowledgeCardCashOut: false });
  });
  it('a hold declared as the same-card refund shows the line with the other class named too', async () => {
    const w = pending();
    Object.assign(w.legs!.find(l => l.rail === 'Card')!, {
      handHeld: true,
      handHeldBy: 'admin-1',
      handHeldAt: '2026-12-22T03:00:00Z',
      handHoldPaidVia: 'card_manual_refund',
    });
    mount({ withdrawal: w, currentUserId: 'admin-1', switchedOn: true });
    await flush();
    await open();
    expect(part(w, 'Card').querySelector('[data-testid="pbh-held-via"]')!.textContent).toBe(
      'You said you would pay it: Refunded to the same card in the Airwallex dashboard. The receipt must be of the same kind: PayNow and bank transfer both count as cash; a refund to the same card is the other kind.',
    );
  });
});
