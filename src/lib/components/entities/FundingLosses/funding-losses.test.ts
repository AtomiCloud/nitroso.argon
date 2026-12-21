import { describe, it, expect } from 'vitest';
import {
  RESOLVE_NOTE_MAX,
  canResolveLoss,
  isFreezing,
  kindKey,
  parseFundingLosses,
  sortLosses,
  validateResolveNote,
} from './funding-losses';
import type { FundingLossRes } from '$lib/api/core/data-contracts';

const loss = (over: Partial<FundingLossRes> = {}): FundingLossRes => ({
  id: 'a',
  kind: 'refund',
  gatewayObjectId: 'rfd_1',
  paymentIntentId: 'int_1',
  paymentId: null,
  walletId: null,
  amount: 40,
  currency: 'SGD',
  status: 'SUCCEEDED',
  lastEventName: 'refund.settled',
  firstSeenAt: '2026-12-19T01:00:00Z',
  lastSeenAt: '2026-12-19T01:00:00Z',
  freezes: true,
  active: true,
  resolvedAt: null,
  resolvedBy: null,
  resolutionNote: null,
  ...over,
});

describe('resolve note', () => {
  it('is required, trimmed, and at most 4096 characters', () => {
    expect(validateResolveNote(undefined)).toBe('required');
    expect(validateResolveNote('   ')).toBe('required');
    expect(validateResolveNote('handled')).toBeNull();
    expect(validateResolveNote('x'.repeat(RESOLVE_NOTE_MAX))).toBeNull();
    expect(validateResolveNote('x'.repeat(RESOLVE_NOTE_MAX + 1))).toBe('tooLong');
    expect(validateResolveNote(' ' + 'x'.repeat(RESOLVE_NOTE_MAX) + ' ')).toBeNull();
  });
});

describe('parseFundingLosses', () => {
  it('accepts a well-formed list (also an empty one) and refuses anything partial', () => {
    expect(parseFundingLosses([])).toEqual([]);
    expect(parseFundingLosses([loss(), loss({ id: 'b', kind: 'dispute' })])).toHaveLength(2);
    expect(parseFundingLosses(null)).toBeNull();
    expect(parseFundingLosses({})).toBeNull();
    expect(parseFundingLosses([{ id: 'x' }])).toBeNull();
    expect(parseFundingLosses([loss({ kind: 'weird' })])).toBeNull();
    expect(parseFundingLosses([loss({ amount: NaN })])).toBeNull();
    expect(parseFundingLosses([loss({ firstSeenAt: 'nope' })])).toBeNull();
    expect(parseFundingLosses([loss({ freezes: undefined as never })])).toBeNull();
    expect(parseFundingLosses([loss(), loss()])).toBeNull(); // duplicate id
  });
});

describe('gates', () => {
  it('only an unresolved loss can be resolved', () => {
    expect(canResolveLoss(loss())).toBe(true);
    expect(canResolveLoss(loss({ resolvedAt: '2026-12-20T00:00:00Z' }))).toBe(false);
  });
  it("freezing is zinc's own `active` flag", () => {
    expect(isFreezing(loss())).toBe(true);
    expect(isFreezing(loss({ active: false }))).toBe(false);
  });
  it('freezing first, then newest', () => {
    const rows = [
      loss({ id: 'old-frozen', lastSeenAt: '2026-12-18T00:00:00Z' }),
      loss({ id: 'new-open', active: false, lastSeenAt: '2026-12-20T00:00:00Z' }),
      loss({ id: 'new-frozen', lastSeenAt: '2026-12-19T00:00:00Z' }),
    ];
    expect(sortLosses(rows).map(r => r.id)).toEqual(['new-frozen', 'old-frozen', 'new-open']);
  });
  it('kindKey', () => {
    expect(kindKey('refund')).toBe('fundingLosses.kind.refund');
    expect(kindKey('dispute')).toBe('fundingLosses.kind.dispute');
    expect(kindKey('???')).toBe('fundingLosses.kind.unknown');
  });
});
