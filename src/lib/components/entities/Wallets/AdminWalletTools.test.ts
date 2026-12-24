import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: { locale: 'en' } }), navigating: readable(null), updated: readable(false) };
});
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn(), goto: vi.fn() }));

import { waitLocale } from 'svelte-i18n';
import AdminWalletTools from './AdminWalletTools.svelte';

type Renderable = { render(props: Record<string, unknown>): { html: string } };
const render = (props: Record<string, unknown>) => (AdminWalletTools as unknown as Renderable).render(props).html;
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const user = { id: 'user000000000000000000000000', username: 'alex-tan' };

beforeAll(async () => {
  await waitLocale('en');
});

describe('admin wallet tools', () => {
  it('shows who the wallet belongs to, a copyable user id and the three admin actions', () => {
    const html = render({ user });
    const t = text(html);
    expect(t).toContain('Admin tools');
    expect(t).toContain('alex-tan');
    expect(t).toContain('user000000000000000000000000');
    expect(html).toContain('data-testid="admin-wallet-copy-id"');
    expect(t).toContain('Add Usable Balance');
    expect(t).toContain('Deduct Usable Balance');
    expect(t).toContain('Give Promo Credits');
  });

  it('never offers Deposit / Top up', () => {
    const t = text(render({ user, open: true }));
    expect(t).not.toMatch(/Deposit|Top up/);
  });

  it('is collapsed unless asked to open', () => {
    expect(render({ user })).not.toMatch(/<details[^>]*\sopen/);
    expect(render({ user, open: true })).toMatch(/<details[^>]*\sopen/);
  });
});
