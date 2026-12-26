import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: { locale: 'en' } }), navigating: readable(null), updated: readable(false) };
});

import { waitLocale } from 'svelte-i18n';
import AirwallexTransferLink from './AirwallexTransferLink.svelte';
import {
  AIRWALLEX_FROM_DATE,
  AIRWALLEX_TRANSFERS_URL,
  airwallexTransferUrl,
  singaporeTomorrow,
} from './airwallex-link';

type Renderable = { render(props: Record<string, unknown>): { html: string } };
const render = (props: Record<string, unknown>) => (AirwallexTransferLink as unknown as Renderable).render(props).html;

const ID = '9c55640c-7501-4622-85c8-b92f3acc3b28';
// Sat 26 Dec 2026 10:38 AM Pacific = Sun 27 Dec 2:38 AM in Singapore
const NOW = new Date('2026-12-26T18:38:00Z');

beforeAll(async () => {
  await waitLocale('en');
});

describe('singaporeTomorrow', () => {
  it('is the day after the Singapore date, not the UTC or Pacific one', () => {
    expect(singaporeTomorrow(NOW)).toBe('2026-12-28');
    // 15:59 UTC is still 23:59 on 26 Dec in Singapore; 16:00 UTC is already 27 Dec there
    expect(singaporeTomorrow(new Date('2026-12-26T15:59:00Z'))).toBe('2026-12-27');
    expect(singaporeTomorrow(new Date('2026-12-26T16:00:00Z'))).toBe('2026-12-28');
    expect(singaporeTomorrow(new Date('2026-12-31T16:30:00Z'))).toBe('2027-01-02');
  });
});

describe('airwallexTransferUrl', () => {
  it("is the owner's proven address form, in his order, with no transferId", () => {
    expect(airwallexTransferUrl(ID, NOW)).toBe(
      'https://www.airwallex.com/app/business-accounts/transfers?page=1&size=10&from=2024-12-26&to=2026-12-28' +
        '&dateType=CREATION_DATE&search=9c55640c&tab=single',
    );
    const url = new URL(airwallexTransferUrl(ID, NOW)!);
    expect(`${url.origin}${url.pathname}`).toBe(AIRWALLEX_TRANSFERS_URL);
    expect(url.searchParams.get('from')).toBe(AIRWALLEX_FROM_DATE);
    expect(url.searchParams.has('transferId')).toBe(false);
  });

  it('always sets both dates: to = tomorrow in Singapore, worked out when shown', () => {
    const url = new URL(airwallexTransferUrl(ID)!);
    expect(url.searchParams.get('from')).toBe('2024-12-26');
    expect(url.searchParams.get('to')).toBe(singaporeTomorrow(new Date()));
  });

  it('searches the first 8 characters of the id, trimmed and lower-case', () => {
    expect(new URL(airwallexTransferUrl(`  ${ID.toUpperCase()} `, NOW)!).searchParams.get('search')).toBe('9c55640c');
  });

  it('gives no link for anything that is not a withdrawal id, or a broken clock', () => {
    for (const bad of [null, undefined, '', '9c55640c', 'not-an-id', `${ID}&tab=x`, `${ID} x`]) {
      expect(airwallexTransferUrl(bad, NOW)).toBeNull();
    }
    expect(airwallexTransferUrl(ID, new Date('nope'))).toBeNull();
  });
});

describe('AirwallexTransferLink', () => {
  it('an admin gets "Open in Airwallex" in a new tab, without opener or referrer', () => {
    const html = render({ withdrawalId: ID, admin: true });
    expect(html).toContain('Open in Airwallex');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('search=9c55640c');
    expect(html).toContain('tab=single');
    expect(html).toContain('dateType=CREATION_DATE');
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
