import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: { locale: 'en' } }), navigating: readable(null), updated: readable(false) };
});

import { waitLocale } from 'svelte-i18n';
import AirwallexTransferLink from './AirwallexTransferLink.svelte';
import { AIRWALLEX_TRANSFERS_URL, airwallexTransferUrl } from './airwallex-link';

type Renderable = { render(props: Record<string, unknown>): { html: string } };
const render = (props: Record<string, unknown>) => (AirwallexTransferLink as unknown as Renderable).render(props).html;

const ID = '9c55640c-7501-4622-85c8-b92f3acc3b28';

beforeAll(async () => {
  await waitLocale('en');
});

describe('airwallexTransferUrl', () => {
  it("is the owner's address form: transfers page, searched by the withdrawal id, single tab, no transferId and no dates", () => {
    const url = new URL(airwallexTransferUrl(ID)!);
    expect(`${url.origin}${url.pathname}`).toBe(AIRWALLEX_TRANSFERS_URL);
    expect(url.origin).toBe('https://www.airwallex.com');
    expect(url.searchParams.get('search')).toBe(ID);
    expect(url.searchParams.get('tab')).toBe('single');
    expect([...url.searchParams.keys()].sort()).toEqual(['search', 'tab']);
  });

  it('trims and lower-cases the id', () => {
    expect(new URL(airwallexTransferUrl(`  ${ID.toUpperCase()} `)!).searchParams.get('search')).toBe(ID);
  });

  it('gives no link for anything that is not a withdrawal id', () => {
    for (const bad of [null, undefined, '', '9c55640c', 'not-an-id', `${ID}&tab=x`, `${ID} x`]) {
      expect(airwallexTransferUrl(bad)).toBeNull();
    }
  });
});

describe('AirwallexTransferLink', () => {
  it('an admin gets "Open in Airwallex" in a new tab, without opener or referrer', () => {
    const html = render({ withdrawalId: ID, admin: true });
    expect(html).toContain('Open in Airwallex');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain(`search=${ID}`);
    expect(html).toContain('tab=single');
    expect(html).not.toContain('transferId');
  });

  it('a customer never sees it (admin false or missing)', () => {
    expect(render({ withdrawalId: ID, admin: false })).not.toContain('airwallex.com');
    expect(render({ withdrawalId: ID })).not.toContain('airwallex.com');
  });

  it('renders nothing without a valid withdrawal id', () => {
    expect(render({ withdrawalId: null, admin: true })).not.toContain('airwallex.com');
  });
});
