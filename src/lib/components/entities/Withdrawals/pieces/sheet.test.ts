import { beforeAll, describe, expect, it } from 'vitest';
import { get } from 'svelte/store';
import { _, locale, waitLocale } from 'svelte-i18n';
import '$lib/i18n';
import type { WithdrawalSourcesRes } from '$lib/api/core/data-contracts';
import { boxMuted, boxTitle, quoteCard, sourceBoxes, withdrawChips, WITHDRAW_CHIPS, type Translate } from './sheet';
import { sourceRows } from './sources';

const listing = (extra: Record<string, unknown> = {}): Pick<WithdrawalSourcesRes, 'sources'> => ({
  sources: [
    {
      key: 'card:visa-0008',
      kind: 'card',
      card: { brand: 'visa', last4: '0008' },
      available: 30,
      verified: true,
      ...extra,
    },
    { key: 'paynow', kind: 'paynow', available: 26, verified: true, reasons: ['paynow_deposit'] },
  ],
});

describe('sourceBoxes', () => {
  it('splits the card into brand + last4 and keeps every row field', () => {
    const l = listing();
    const [visa, paynow] = sourceBoxes(sourceRows(l), l);
    expect(visa).toMatchObject({
      key: 'card:visa-0008',
      kind: 'card',
      brand: 'Visa',
      last4: '0008',
      availableCents: 3000,
    });
    expect(paynow).toMatchObject({ key: 'paynow', kind: 'paynow', brand: '', last4: '' });
  });

  it('has no top-up dates until zinc sends them (older zinc: the label just omits the date)', () => {
    const l = listing();
    const [visa] = sourceBoxes(sourceRows(l), l);
    expect(visa.firstTopUpAt).toBeNull();
    expect(visa.lastTopUpAt).toBeNull();
  });

  it('reads firstTopUpAt / lastTopUpAt when present; one alone fills both; junk is ignored', () => {
    let l = listing({ firstTopUpAt: '2026-12-12T02:00:00Z', lastTopUpAt: '2026-12-19T02:00:00Z' });
    expect(sourceBoxes(sourceRows(l), l)[0]).toMatchObject({
      firstTopUpAt: '2026-12-12T02:00:00Z',
      lastTopUpAt: '2026-12-19T02:00:00Z',
    });
    l = listing({ lastTopUpAt: '2026-12-19T02:00:00Z' });
    expect(sourceBoxes(sourceRows(l), l)[0]).toMatchObject({
      firstTopUpAt: '2026-12-19T02:00:00Z',
      lastTopUpAt: '2026-12-19T02:00:00Z',
    });
    l = listing({ firstTopUpAt: 'not a date', lastTopUpAt: 42 });
    expect(sourceBoxes(sourceRows(l), l)[0]).toMatchObject({ firstTopUpAt: null, lastTopUpAt: null });
  });
});

describe('withdrawChips', () => {
  it('S$10/20/50 then Max = the whole source', () => {
    expect(WITHDRAW_CHIPS).toEqual([10, 20, 50]);
    expect(withdrawChips(3000)).toEqual([
      { dollars: 10, cents: 1000, enabled: true },
      { dollars: 20, cents: 2000, enabled: true },
      { dollars: 50, cents: 5000, enabled: false },
      { dollars: 'max', cents: 3000, enabled: true },
    ]);
  });
  it('a chip equal to the source is allowed; an empty source has no usable chip', () => {
    expect(withdrawChips(2000)[1].enabled).toBe(true);
    expect(withdrawChips(0).every(c => !c.enabled)).toBe(true);
  });
});

describe('quoteCard', () => {
  it('takes brand + last4 from the quote source', () => {
    expect(quoteCard({ source: { key: 'x', kind: 'card', card: { brand: 'mastercard', last4: '5100' } } })).toEqual({
      brand: 'Mastercard',
      last4: '5100',
    });
    expect(quoteCard({ source: { key: 'paynow', kind: 'paynow' } })).toEqual({ brand: '', last4: '' });
    expect(quoteCard(null)).toEqual({ brand: '', last4: '' });
  });
});

describe('box labels: the amount is the hero, the name is medium, ONE muted line', () => {
  const wallet = (extra: Record<string, unknown> = {}) =>
    listing({
      key: 'wallet:googlepay:visa',
      card: { brand: 'visa', last4: null },
      via: 'googlepay',
      topUpCount: 3,
      firstTopUpAt: '2026-12-19T03:00:00Z',
      lastTopUpAt: '2026-12-19T09:00:00Z',
      availableUntil: '2027-06-14T03:00:00Z',
      ...extra,
    });
  const boxOf = (l: ReturnType<typeof listing>) => sourceBoxes(sourceRows(l), l);
  let t: Translate;
  beforeAll(async () => {
    await locale.set('en');
    await waitLocale('en');
    t = (key, values) => get(_)(key, { values, locale: 'en' });
  });

  it('a Google Pay / Apple Pay source is named by brand + wallet, never by a device-token last4', () => {
    const [w] = boxOf(wallet());
    expect(w).toMatchObject({ via: 'googlepay', topUpCount: 3, last4: '' });
    expect(boxTitle(w, t)).toBe('Visa via Google Pay');
    expect(boxTitle(boxOf(wallet({ via: 'applepay' }))[0], t)).toBe('Visa via Apple Pay');
    // a wallet with no brand is just the wallet; an unknown wallet is a plain card
    expect(boxTitle(boxOf(wallet({ card: null }))[0], t)).toBe('Google Pay');
    expect(boxTitle(boxOf(wallet({ via: 'samsungpay' }))[0], t)).toBe('Visa');
  });

  it('a plain card keeps "Visa ending 0008"; PayNow is "PayNow"; no brand falls back to "your card"', () => {
    const l = listing();
    const [visa, paynow] = boxOf(l);
    expect(boxTitle(visa, t)).toBe('Visa ending 0008');
    expect(boxTitle(paynow, t)).toBe('PayNow');
    expect(boxTitle(boxOf(listing({ card: null }))[0], t)).toBe('your card');
  });

  it('the muted line: count (singular/plural) · day · card refund deadline', () => {
    expect(boxMuted(boxOf(wallet())[0], t, 'en', 'Asia/Singapore')).toBe(
      '3 top-ups · 19 Dec · card refund until 14 Jun 2027, then PayNow',
    );
    expect(boxMuted(boxOf(wallet({ topUpCount: 1 }))[0], t, 'en', 'Asia/Singapore')).toBe(
      '1 top-up · 19 Dec · card refund until 14 Jun 2027, then PayNow',
    );
  });

  it('first and last on different days read as a range', () => {
    const b = boxOf(wallet({ firstTopUpAt: '2026-12-17T03:00:00Z', lastTopUpAt: '2026-12-19T03:00:00Z' }))[0];
    expect(boxMuted(b, t, 'en', 'Asia/Singapore')).toBe(
      '3 top-ups · 17–19 Dec · card refund until 14 Jun 2027, then PayNow',
    );
  });

  it('forwards the Pacific viewer zone to both the top-up range and refund deadline', () => {
    expect(boxMuted(boxOf(wallet())[0], t, 'en', 'America/Los_Angeles')).toBe(
      '3 top-ups · 18–19 Dec · card refund until 13 Jun 2027, then PayNow',
    );
  });

  it('older zinc (no via / count / dates): builds the line from what exists, never "undefined"', () => {
    const old = boxOf(listing({ availableUntil: '2027-03-27T09:30:00Z' }))[0];
    expect(boxMuted(old, t, 'en', 'Asia/Singapore')).toBe('Card refund until 27 Mar 2027, then PayNow');
    expect(boxMuted(boxOf(listing())[0], t, 'en', 'Asia/Singapore')).toBe('Refund to this card');
    expect(boxMuted(boxOf(listing({ topUpCount: null }))[0], t, 'en', 'Asia/Singapore')).toBe('Refund to this card');
    for (const b of [old, boxOf(listing())[0]])
      expect(boxMuted(b, t, 'en', 'Asia/Singapore') + boxTitle(b, t)).not.toMatch(/undefined|null|NaN/);
  });

  it('PayNow keeps one short line', () => {
    expect(boxMuted(boxOf(listing())[1], t, 'en', 'Asia/Singapore')).toBe('Paid to your bank');
  });

  it('reads the same facts in zh and ms', async () => {
    await locale.set('zh');
    await waitLocale('zh');
    const tz: Translate = (key, values) => get(_)(key, { values, locale: 'zh' });
    const w = boxOf(wallet())[0];
    expect(boxTitle(w, tz)).toBe('Visa（Google Pay）');
    expect(boxMuted(w, tz, 'zh', 'Asia/Singapore')).toBe(
      '3 次充值 · 12月19日 · 2027年6月14日前可退回卡，之后转 PayNow',
    );
    await locale.set('ms');
    await waitLocale('ms');
    const tm: Translate = (key, values) => get(_)(key, { values, locale: 'ms' });
    expect(boxTitle(w, tm)).toBe('Visa melalui Google Pay');
    await locale.set('en');
  });
});
