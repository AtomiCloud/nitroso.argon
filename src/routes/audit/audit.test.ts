import { describe, expect, it } from 'vitest';
import en from '$lib/i18n/locales/en.json';
import zh from '$lib/i18n/locales/zh.json';
import ms from '$lib/i18n/locales/ms.json';
import type { AdminAuditEventRes } from '$lib/api/core/data-contracts';
import {
  GROUPS,
  KNOWN_TYPES,
  actorOf,
  appendPage,
  auditHref,
  buildQuery,
  detailMoney,
  detailRows,
  EMPTY_FILTERS,
  filterProblem,
  filtersFromSearch,
  filtersToSearch,
  groupOf,
  groupTypes,
  moneyOf,
  nextCursorOf,
  parseApproveLegs,
  parseLegDetail,
  viewerDayEndExclusiveIso,
  viewerDayStartIso,
  shortId,
  typeLabelKey,
  typeText,
} from './audit';

const get = (o: unknown, path: string): unknown => path.split('.').reduce((a: any, k) => a?.[k], o);

const ev = (id: string, type = 'wallet.promo', extra: Partial<AdminAuditEventRes> = {}): AdminAuditEventRes => ({
  id,
  seq: 1,
  occurredAt: '2026-12-19T01:00:00Z',
  actorId: 'a1',
  actorKind: 'admin',
  type,
  outcome: 'applied',
  direction: 'none',
  details: {},
  ...extra,
});

describe('type → label', () => {
  it('every known type has a label in en, zh and ms', () => {
    expect(KNOWN_TYPES.length).toBeGreaterThan(50);
    for (const t of KNOWN_TYPES) {
      const key = typeLabelKey(t)!;
      expect(key, t).toBeTruthy();
      for (const [name, cat] of [
        ['en', en],
        ['zh', zh],
        ['ms', ms],
      ] as const)
        expect(typeof get(cat, key), `${name}:${key}`).toBe('string');
    }
  });
  it('an unknown type has no label key (the page falls back to the raw type)', () => {
    expect(typeLabelKey('wallet.something_new')).toBeUndefined();
    expect(typeLabelKey('')).toBeUndefined();
    expect(typeLabelKey('__proto__')).toBeUndefined();
    expect(typeLabelKey('constructor')).toBeUndefined();
  });
  it('every known type is in exactly one group and every group has a label and types', () => {
    for (const t of KNOWN_TYPES) expect(GROUPS).toContain(groupOf(t));
    for (const g of GROUPS) {
      expect(groupTypes(g).length).toBeGreaterThan(0);
      expect(typeof get(en, `audit.group.${g}`)).toBe('string');
    }
    expect(groupOf('nope')).toBeUndefined();
  });
  it('maps the documented samples to the right groups', () => {
    expect(groupOf('wallet.admin_inflow')).toBe('wallet');
    expect(groupOf('withdrawal.leg.mark_paid')).toBe('withdrawals');
    expect(groupOf('withdrawal_settings.create')).toBe('fees');
    expect(groupOf('funding_loss.resolve')).toBe('fees');
    expect(groupOf('booking.refund')).toBe('bookings');
    expect(groupOf('pricing.extra_role.grant')).toBe('pricing');
    expect(groupOf('role.revoke')).toBe('roles');
    expect(groupOf('cash_float.exclude')).toBe('cashFloat');
    expect(groupOf('cash_float.include')).toBe('cashFloat');
    expect(groupTypes('cashFloat')).toEqual(['cash_float.exclude', 'cash_float.include']);
    expect(typeLabelKey('cash_float.include')).toBe('audit.type.cash_float_include');
  });
});

describe('who / money', () => {
  it('system and tin are named, accounts keep their id', () => {
    expect(actorOf({ actorId: 'x', actorKind: 'system' })).toEqual({ kind: 'system' });
    expect(actorOf({ actorId: 'x', actorKind: 'tin' })).toEqual({ kind: 'tin' });
    expect(actorOf({ actorId: 'abc', actorKind: 'admin' })).toEqual({ kind: 'person', id: 'abc', actorKind: 'admin' });
    expect(actorOf({ actorId: 'abc', actorKind: 'weird' })).toMatchObject({ kind: 'person', actorKind: 'unknown' });
  });
  it('credit is +, debit is −, none unsigned; fee passes through', () => {
    expect(moneyOf({ amount: 5, fee: 1, direction: 'credit' })).toEqual({ sign: '+', amount: 5, fee: 1 });
    expect(moneyOf({ amount: 5, direction: 'debit' })).toEqual({ sign: '−', amount: 5, fee: null });
    expect(moneyOf({ amount: 5, direction: 'none' }).sign).toBe('');
    expect(moneyOf({ direction: 'credit' }).amount).toBeNull();
  });
  it('shortId keeps short ids whole', () => {
    expect(shortId('0123456789')).toBe('01234567');
    expect(shortId('abc')).toBe('abc');
  });
});

describe('filters', () => {
  it('SGT day → UTC instants (to is exclusive: the next SGT midnight)', () => {
    expect(viewerDayStartIso('2026-12-19', 'Asia/Singapore')).toBe('2026-12-18T16:00:00.000Z');
    expect(viewerDayEndExclusiveIso('2026-12-19', 'Asia/Singapore')).toBe('2026-12-19T16:00:00.000Z');
    expect(viewerDayStartIso('nope', 'Asia/Singapore')).toBeUndefined();
    expect(viewerDayEndExclusiveIso('2026-13-45', 'Asia/Singapore')).toBeUndefined();
  });
  it('buildQuery sends only what is set; a group becomes exact types', () => {
    expect(buildQuery(EMPTY_FILTERS, 'Asia/Singapore')).toEqual({ limit: 50 });
    const q = buildQuery(
      { ...EMPTY_FILTERS, group: 'roles', withdrawalId: 'w', actorId: 'a', from: '2026-12-19' },
      'Asia/Singapore',
      41,
    );
    expect(q).toMatchObject({
      limit: 50,
      types: 'role.grant,role.revoke',
      withdrawalId: 'w',
      actorId: 'a',
      cursor: 41,
    });
    expect(q.from).toBe('2026-12-18T16:00:00.000Z');
    expect(q.to).toBeUndefined();
    expect(buildQuery(EMPTY_FILTERS, 'Asia/Singapore', 0).cursor).toBe(0);
  });
  it('the withdrawal activity first page uses its custom limit without a cursor', () => {
    expect(buildQuery({ ...EMPTY_FILTERS, withdrawalId: 'withdrawal-1' }, 'America/Los_Angeles', null, 20)).toEqual({
      withdrawalId: 'withdrawal-1',
      limit: 20,
    });
  });
  it('round-trips through the query string and ignores junk', () => {
    const f = { ...EMPTY_FILTERS, group: 'fees' as const, walletId: 'w1', from: '2026-12-01', to: '2026-12-19' };
    expect(filtersFromSearch(new URLSearchParams(filtersToSearch(f)))).toEqual(f);
    expect(filtersFromSearch(new URLSearchParams('group=evil&from=x&to=2026-02-31&withdrawalId=%20w%20'))).toEqual({
      ...EMPTY_FILTERS,
      withdrawalId: 'w',
      to: '',
    });
  });
  it('auditHref deep-links to a filter', () => {
    expect(auditHref({ withdrawalId: 'abc' })).toBe('/audit?withdrawalId=abc');
    expect(auditHref({})).toBe('/audit');
  });
});

describe('paging', () => {
  it('appends the next page below the loaded ones, once per id', () => {
    const a = [ev('1'), ev('2')];
    const out = appendPage(a, [ev('2'), ev('3')]);
    expect(out.map(e => e.id)).toEqual(['1', '2', '3']);
    expect(a).toHaveLength(2); // not mutated
  });
  it('keeps only the chosen group as a safety net', () => {
    const out = appendPage([], [ev('1', 'role.grant'), ev('2', 'wallet.promo'), ev('3', 'brand.new')], 'roles');
    expect(out.map(e => e.id)).toEqual(['1']);
    expect(appendPage([], [ev('3', 'brand.new')], '').map(e => e.id)).toEqual(['3']); // unknown types survive "all"
  });
  it('nextCursor drives "load more"; none means the end', () => {
    expect(nextCursorOf({ nextCursor: 41 })).toBe(41);
    expect(nextCursorOf({ nextCursor: 0 })).toBe(0);
    expect(nextCursorOf({ nextCursor: null })).toBeNull();
    expect(nextCursorOf({})).toBeNull();
    expect(nextCursorOf(undefined)).toBeNull();
  });
  it('detail rows are sorted and show a dash for null', () => {
    expect(detailRows({ b: '1', a: null })).toEqual([
      ['a', '—'],
      ['b', '1'],
    ]);
    expect(detailRows(undefined)).toEqual([]);
  });
});

describe('filterProblem (caught before zinc answers 400)', () => {
  const G = '00000000-0000-4000-8000-000000000061';
  it('accepts empty filters, GUID ids and an ordered range', () => {
    expect(filterProblem(EMPTY_FILTERS)).toBeNull();
    expect(
      filterProblem({ ...EMPTY_FILTERS, withdrawalId: G, walletId: G, from: '2026-12-01', to: '2026-12-01' }),
    ).toBeNull();
  });
  it('flags a non-GUID id and a reversed range', () => {
    expect(filterProblem({ ...EMPTY_FILTERS, withdrawalId: 'abc' })).toBe('badId');
    expect(filterProblem({ ...EMPTY_FILTERS, walletId: G + 'x' })).toBe('badId');
    expect(filterProblem({ ...EMPTY_FILTERS, from: '2026-12-02', to: '2026-12-01' })).toBe('badRange');
  });
});

describe('viewer calendar-day filters', () => {
  it('uses Pacific dates instead of Singapore dates', () => {
    expect(buildQuery({ ...EMPTY_FILTERS, from: '2026-12-19', to: '2026-12-19' }, 'America/Los_Angeles')).toEqual({
      limit: 50,
      from: '2026-12-19T08:00:00.000Z',
      to: '2026-12-20T08:00:00.000Z',
    });
  });
  it('spans 23 and 25 hours on daylight saving transition days', () => {
    for (const [day, hours] of [
      ['2026-03-08', 23],
      ['2026-11-01', 25],
    ] as const) {
      const q = buildQuery({ ...EMPTY_FILTERS, from: day, to: day }, 'America/Los_Angeles');
      expect((Date.parse(q.to!) - Date.parse(q.from!)) / 3_600_000).toBe(hours);
    }
  });
  it('ignores invalid zones instead of throwing or sending an incorrect range', () => {
    expect(buildQuery({ ...EMPTY_FILTERS, from: '2026-12-19' }, 'Invalid/Zone')).toEqual({ limit: 50 });
  });
});

describe('parseApproveLegs', () => {
  const L1 = 'dddddddd-0000-4000-8000-0000000000c1';
  const L2 = 'dddddddd-0000-4000-8000-0000000000e1';
  it('reads the legs zinc writes into an approve event', () => {
    expect(parseApproveLegs({ legs: `${L1}:1:Card:20.00:19.20:1;${L2}:2:PayNow:25.00:24.00:2` })).toEqual([
      { legId: L1, legNo: 1, rail: 'Card', gross: 20, net: 19.2, attempt: 1 },
      { legId: L2, legNo: 2, rail: 'PayNow', gross: 25, net: 24, attempt: 2 },
    ]);
  });
  it('returns null for anything it cannot read, never a guess', () => {
    expect(parseApproveLegs(null)).toBeNull();
    expect(parseApproveLegs({})).toBeNull();
    expect(parseApproveLegs({ legs: `${L1}:1:Card:20.00:19.20` })).toBeNull();
    expect(parseApproveLegs({ legs: `${L1}:1:Cash:20.00:19.20:1` })).toBeNull();
    expect(parseApproveLegs({ legs: `nope:1:Card:20.00:19.20:1` })).toBeNull();
    expect(parseApproveLegs({ legs: `${L1}:1:Card:-20:19.20:1` })).toBeNull();
  });
  it('reads a decimal detail', () => {
    expect(detailMoney('57.60')).toBe(57.6);
    expect(detailMoney('x')).toBeNull();
    expect(detailMoney(null)).toBeNull();
  });
});

describe('parseLegDetail', () => {
  const P = 'abcdef01-2345-6789-abcd-ef0123456789';
  it('reads the legDetail zinc writes, with empty = unknown', () => {
    const m = parseLegDetail({
      legDetail: `1|Card|visa|${P}|2026-12-19T03:00:00Z|20.00|0.50|19.50;2|PayNow|||2026-12-20T03:00:00Z|20.00|0.50|19.50`,
    })!;
    expect(m.get(1)).toEqual({
      legNo: 1,
      rail: 'Card',
      cardBrand: 'visa',
      paymentId: P,
      topUpAt: '2026-12-19T03:00:00Z',
      gross: 20,
      fee: 0.5,
      net: 19.5,
    });
    expect(m.get(2)).toMatchObject({
      rail: 'PayNow',
      cardBrand: null,
      paymentId: null,
      topUpAt: '2026-12-20T03:00:00Z',
    });
    expect(parseLegDetail({ legDetail: '1|Card||||20.00|0.50|19.50' })!.get(1)).toMatchObject({ topUpAt: null });
  });
  it('is null for an old row or anything unreadable', () => {
    expect(parseLegDetail({})).toBeNull();
    expect(parseLegDetail({ legDetail: '1|Card|visa' })).toBeNull();
    expect(parseLegDetail({ legDetail: `1|Cash|visa|${P}|2026-12-19T03:00:00Z|20.00|0.50|19.50` })).toBeNull();
    expect(parseLegDetail({ legDetail: `1|Card|visa|nope|2026-12-19T03:00:00Z|20.00|0.50|19.50` })).toBeNull();
    expect(parseLegDetail({ legDetail: `1|Card|visa|${P}|not-a-date|20.00|0.50|19.50` })).toBeNull();
  });
});

// the withdrawal Activity feed and the audit page never show a raw event key (karlos, staging pay-by-hand check)
describe('every event type zinc writes has a label (list of zinc Domain/Audit/AdminAudit.cs)', () => {
  const ZINC_TYPES = [
    'withdrawal.leg.paid_by_hand',
    'withdrawal.leg.hand_pay_started',
    'withdrawal.leg.hand_pay_released',
    'withdrawal.leg.switch_to_paynow',
    'withdrawal.leg.claim_manual',
    'withdrawal.leg.release_manual',
    'withdrawal.leg.mark_paid',
    'withdrawal.leg.resolve_late_settlement',
    'withdrawal.leg.resolve_paid_after_failure',
    'withdrawal.leg.paid_after_hand_payment',
    'withdrawal.leg.both_refunds_settled',
    'withdrawal.leg.refund_found_after_override',
    'withdrawal.refund_reconcile_attach',
    'withdrawal.refund_rejected_by_card',
    'withdrawal.card_refund_refusal',
    'withdrawal.pieces_fallback',
    'withdrawal.email_uncertain',
    'withdrawal.email_gave_up',
    'payment.sync',
    'payment.resync_restore',
    'payment.method_backfill',
    'reconcile.gave_up',
    'withdrawal.approve',
    'withdrawal.reject',
    'withdrawal.cancel',
    'withdrawal.manual_complete',
    'withdrawal.force_complete_payout',
    'withdrawal.requeue',
    'withdrawal.payout_proven_retired',
    'withdrawal.paynow_details',
    'withdrawal.create_for_user',
  ];
  it('each is known and has a plain-words label in en, zh and ms', () => {
    for (const t of ZINC_TYPES) {
      expect(KNOWN_TYPES, t).toContain(t);
      const key = typeLabelKey(t)!;
      for (const cat of [en, zh, ms]) expect(typeof get(cat, key), key).toBe('string');
    }
  });
  it('typeText gives the label of a known type', () => {
    const label = (k: string) => String(get(en, k));
    expect(typeText('withdrawal.leg.hand_pay_started', label)).toBe('Started paying a part by hand');
    const found = typeText('withdrawal.leg.refund_found_after_override', label);
    expect(typeof found).toBe('string');
    expect(found).toBe('A card refund of a part was found FAILED after an owner override (no double payment)');
    expect(typeText('withdrawal.email_uncertain', label)).toBe('An email may not have been sent (check by hand)');
  });
  it('typeText turns an unknown future key into a readable sentence, never the raw key', () => {
    const label = () => 'x';
    expect(typeText('withdrawal.leg.some_new_thing', label)).toBe('Withdrawal leg some new thing');
    expect(typeText('wallet.something_new', label)).not.toContain('.');
    expect(typeText('wallet.something_new', label)).not.toContain('_');
    expect(typeText('', label)).toBe('');
  });
});
