// @vitest-environment jsdom
/**
 * Mounts the real admin Approve dialog: for a PayNow withdrawal the payee
 * legal-name field is prefilled from the name the user gave when requesting
 * it (`WithdrawalPrincipalRes.payeeName`), stays editable, and whatever the
 * field holds on Approve is sent (normalized) as the approve body — so an
 * untouched prefill sends the same stored value back.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import type { WithdrawalPrincipalRes } from '$lib/api/core/data-contracts';

const m = vi.hoisted(() => ({
  approve: null as unknown as Mock<unknown[], Promise<unknown>>,
}));

const ok = <T>(data: T) => Promise.resolve({ ok: true, data } as unknown);

vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: { locale: 'en' } }) };
});

vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn(() => Promise.resolve()) }));

vi.mock('svelte-sonner', () => ({ toast: { info: vi.fn(), error: vi.fn() } }));

vi.mock('../../../../store', async () => {
  const { readable } = await import('svelte/store');
  return {
    api: readable({
      vFeeDetail: () => ok({ percentage: 0, flatAmount: 0, cap: null }),
      vWithdrawalApproveCreate: (...a: unknown[]) => m.approve(...a),
      vWithdrawalDetail2: () => Promise.resolve({ ok: false }),
    }),
  };
});

const { default: ApproveWithdrawal } = await import('./ApproveWithdrawal.svelte');

let component: InstanceType<typeof ApproveWithdrawal> | null = null;
let seq = 0;

async function settle() {
  for (let i = 0; i < 8; i++) {
    await new Promise(r => setTimeout(r, 0));
    await tick();
  }
}

function pending(payeeName: string | null | undefined): WithdrawalPrincipalRes {
  // a fresh id per test: approval state is tracked per withdrawal id
  const id = `w-${++seq}`;
  return {
    id,
    createAt: '2026-12-18T00:00:00Z',
    status: { status: 'Pending' },
    record: { amount: 50, method: 'PayNow', payNowNumber: '91234567' },
    payout: null,
    complete: null,
    payeeName,
  } as unknown as WithdrawalPrincipalRes;
}

const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('button')];

async function openApprove(w: WithdrawalPrincipalRes) {
  component = new ApproveWithdrawal({ target: document.body, props: { withdrawal: w } });
  const trigger = buttons().find(b => b.textContent?.includes('Approve & pay now'));
  expect(trigger, 'trigger').toBeTruthy();
  expect(trigger!.disabled).toBe(false);
  trigger!.click();
  await settle();
  const input = document.getElementById(`payee-name-${w.id}`) as HTMLInputElement | null;
  expect(input, 'payee input').toBeTruthy();
  return input!;
}

async function approve() {
  const b = buttons().find(x => x.textContent?.trim() === 'Approve');
  expect(b, 'Approve button').toBeTruthy();
  expect(b!.disabled).toBe(false);
  b!.click();
  await settle();
}

beforeAll(async () => {
  await waitLocale('en');
});

beforeEach(() => {
  m.approve = vi.fn((...a: unknown[]) => {
    const id = a[0] as string;
    return ok({
      ...pending('x'),
      id,
      status: { status: 'Processing' },
      payout: {
        fee: 0,
        reconcileAttempts: 0,
        attempt: 1,
        definitivelyFailed: false,
        postSettlementFailure: false,
      },
    });
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  component?.$destroy();
  component = null;
  document.body.innerHTML = '';
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('ApproveWithdrawal — payee legal name from the request', () => {
  it('prefills the stored name; approving untouched sends that same name', async () => {
    const w = pending('Tan Ah Kow');
    const input = await openApprove(w);
    expect(input.value).toBe('Tan Ah Kow');
    expect(input.readOnly).toBe(false);
    expect(input.disabled).toBe(false);

    await approve();
    expect(m.approve).toHaveBeenCalledWith(w.id, '1.0', { payeeName: 'Tan Ah Kow' });
  });

  it('the admin can edit the prefilled name; the edited name is sent, normalized', async () => {
    const w = pending('Tan Ah Kow');
    const input = await openApprove(w);
    input.value = '  Tan   Ah Kow  Jr. ';
    input.dispatchEvent(new Event('input'));
    await settle();

    await approve();
    expect(m.approve).toHaveBeenCalledWith(w.id, '1.0', { payeeName: 'Tan Ah Kow Jr.' });
  });

  it('a stored name with combining marks is accepted as prefilled', async () => {
    const w = pending('สมชาย ใจดี');
    const input = await openApprove(w);
    expect(input.value).toBe('สมชาย ใจดี');
    await approve();
    expect(m.approve).toHaveBeenCalledWith(w.id, '1.0', { payeeName: 'สมชาย ใจดี' });
  });

  it('with no stored name the field starts empty and Approve waits for one', async () => {
    const w = pending(null);
    const input = await openApprove(w);
    expect(input.value).toBe('');
    const b = buttons().find(x => x.textContent?.trim() === 'Approve');
    expect(b!.disabled).toBe(true);

    input.value = 'Lim Mei Ling';
    input.dispatchEvent(new Event('input'));
    await settle();
    await approve();
    expect(m.approve).toHaveBeenCalledWith(w.id, '1.0', { payeeName: 'Lim Mei Ling' });
  });
});
