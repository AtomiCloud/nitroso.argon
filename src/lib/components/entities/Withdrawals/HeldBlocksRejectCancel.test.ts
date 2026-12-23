import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: { locale: 'en' } }), navigating: readable(null), updated: readable(false) };
});
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn(), goto: vi.fn() }));

import { waitLocale } from 'svelte-i18n';
import RejectWithdrawal from './RejectWithdrawal.svelte';
import CancelWithdrawal from './CancelWithdrawal.svelte';
import { WID, WITHDRAWALS } from '$lib/api/pieces-mock/fixtures';

type Renderable = { render(props: Record<string, unknown>): { html: string } };
const render = (c: unknown, props: Record<string, unknown>) => (c as Renderable).render(props).html;
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const REASON = 'A part is being paid by hand. Release it or finish it first.';
const principal = WITHDRAWALS[WID.mixed]().principal;

beforeAll(async () => {
  await waitLocale('en');
});

describe('Reject and Cancel while a part is held for a hand payment', () => {
  for (const [name, component, testid, extra] of [
    ['Reject', RejectWithdrawal, 'reject', {}],
    ['Cancel', CancelWithdrawal, 'cancel', { userId: 'u1' }],
  ] as const) {
    it(`${name} is disabled and says why in one line`, () => {
      const html = render(component, { withdrawal: principal, blockedReason: REASON, ...extra });
      expect(html).toMatch(new RegExp(`data-testid="${testid}-trigger"[^>]*disabled`));
      expect(text(html)).toContain(REASON);
    });
    it(`${name} is a normal button when nothing is held`, () => {
      const html = render(component, { withdrawal: principal, ...extra });
      expect(html).not.toMatch(new RegExp(`data-testid="${testid}-trigger"[^>]*disabled`));
      expect(text(html)).not.toContain(REASON);
    });
  }
});
