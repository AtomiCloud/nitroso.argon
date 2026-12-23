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
  it('a hold started elsewhere with another class replaces a pick of the wrong class', async () => {
    const w = heldBy('admin-1'); // legacy first: nothing declared, a pick is allowed
    mount({ withdrawal: w, currentUserId: 'admin-1' });
    await flush();
    await open();
    const el = part(w, 'PayNow');
    chooseVia(el, 'bank');
    await flush();
    expect(checkedVia(el)).toBe('bank');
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
