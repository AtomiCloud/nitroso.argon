import { beforeAll, describe, expect, it, vi } from 'vitest';

// The i18n `lang` store derives from SvelteKit's `page` store, which only exists inside a request.
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: { locale: 'en' } }), navigating: readable(null), updated: readable(false) };
});

import { waitLocale } from 'svelte-i18n';
import ApproveFor from './ApproveFor.svelte';

type Renderable = { render(props: Record<string, unknown>): { html: string } };
const render = (props: Record<string, unknown>) => (ApproveFor as unknown as Renderable).render(props).html;

beforeAll(async () => {
  await waitLocale('en');
});

describe('the "who and how much" line under an Approve dialog title', () => {
  it('names the customer and the amount', () => {
    const html = render({ username: 'alice_demo', amount: 60 });
    expect(html).toContain('data-testid="approve-for"');
    expect(html).toContain('@alice_demo');
    expect(html).toContain('S$60.00');
  });
  it('is not drawn without a username (nothing to show, nothing invented)', () => {
    expect(render({ username: null, amount: 60 })).not.toContain('approve-for');
    expect(render({ username: '  ', amount: 60 })).not.toContain('approve-for');
  });
});
