import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: { locale: 'en' } }), navigating: readable(null), updated: readable(false) };
});

import { waitLocale } from 'svelte-i18n';
import ApprovalNotice from './ApprovalNotice.svelte';
import { SENDING_NOTICE, UNKNOWN_NOTICE } from './live-status';

type Renderable = { render(props: Record<string, unknown>): { html: string } };
const render = (props: Record<string, unknown>) => (ApprovalNotice as unknown as Renderable).render(props).html;

beforeAll(async () => {
  await waitLocale('en');
});

describe('rendered approval notice', () => {
  it('a normal in-flight payout is calm: neutral colour, "Sending to the bank…", no "Status unknown"', () => {
    const html = render({ notice: SENDING_NOTICE });
    expect(html).toContain('Sending to the bank');
    expect(html).toContain('updates automatically');
    expect(html).toContain('data-tone="calm"');
    expect(html).not.toContain('Status unknown');
    expect(html).not.toContain('text-destructive');
  });

  it('an unclear outcome keeps the red "Status unknown" text', () => {
    const html = render({ notice: UNKNOWN_NOTICE });
    expect(html).toContain('Status unknown');
    expect(html).toContain('data-tone="danger"');
    expect(html).toContain('text-destructive');
    expect(html).not.toContain('Sending to the bank');
  });

  it('keeps "Refresh now" as a small link-style fallback, with a refreshing state', () => {
    expect(render({ notice: UNKNOWN_NOTICE })).toContain('Refresh now');
    expect(render({ notice: UNKNOWN_NOTICE })).toContain('underline-offset-4');
    const busy = render({ notice: UNKNOWN_NOTICE, refreshing: true });
    expect(busy).toContain('Refreshing…');
    expect(busy).toContain('disabled');
  });
});
