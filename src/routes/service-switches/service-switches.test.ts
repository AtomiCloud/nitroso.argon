import { describe, it, expect } from 'vitest';
import {
  CARDS,
  HISTORY_SHOWN,
  REASON_MAX,
  REASON_MIN,
  flipBody,
  flipErrorKey,
  reasonOk,
  reasonProblem,
  shownHistory,
  stateOf,
} from './service-switches';
import type { ServiceSwitchesAdminRes } from '$lib/api/core/data-contracts';

describe('the reason rule (3-500 characters, counted after trimming)', () => {
  it('too short, too long, and the edges', () => {
    expect(reasonProblem('')).toBe('short');
    expect(reasonProblem('ab')).toBe('short');
    expect(reasonProblem('  ab  ')).toBe('short');
    expect(reasonProblem('abc')).toBeNull();
    expect(reasonProblem('a'.repeat(REASON_MAX))).toBeNull();
    expect(reasonProblem('a'.repeat(REASON_MAX + 1))).toBe('long');
    expect(reasonOk('a'.repeat(REASON_MIN))).toBe(true);
    expect(reasonOk('   ')).toBe(false);
  });
  it('the PUT body carries the state AFTER the flip and the trimmed reason', () => {
    expect(flipBody(false, '  maintenance  ')).toEqual({ enabled: false, reason: 'maintenance' });
    expect(flipBody(true, 'done')).toEqual({ enabled: true, reason: 'done' });
  });
});

describe('the two switches', () => {
  it('use the zinc keys deposits and new_bookings', () => {
    expect(CARDS.map(c => c.key)).toEqual(['deposits', 'new_bookings']);
  });
  const res: ServiceSwitchesAdminRes = {
    deposits: { enabled: false, changedAt: '2026-01-02T03:04:05Z', changedBy: 'person.one', reason: 'because' },
    newBookings: { enabled: true, changedAt: null, changedBy: null, reason: null },
    history: Array.from({ length: 30 }, (_, i) => ({
      key: 'deposits' as const,
      enabled: i % 2 === 0,
      action: i % 2 === 0 ? ('resumed' as const) : ('paused' as const),
      changedAt: '2026-01-02T03:04:05Z',
      changedBy: 'person.one',
      reason: `r${i}`,
    })),
  };
  it('read their state from the admin answer; a missing answer or switch reads as open', () => {
    expect(stateOf(res, CARDS[0]).enabled).toBe(false);
    expect(stateOf(res, CARDS[1]).enabled).toBe(true);
    expect(stateOf(null, CARDS[0])).toEqual({ enabled: true, changedAt: null, changedBy: null, reason: null });
    expect(stateOf({ ...res, deposits: undefined } as unknown as ServiceSwitchesAdminRes, CARDS[0]).enabled).toBe(true);
  });
  it('the history shows the newest 20 only', () => {
    const shown = shownHistory(res);
    expect(shown).toHaveLength(HISTORY_SHOWN);
    expect(shown[0].reason).toBe('r0');
    expect(shownHistory(null)).toEqual([]);
  });
});

describe('a refused flip', () => {
  it('409 unchanged has its own message; other failures use the page text', () => {
    expect(flipErrorKey({ status: 409, type: 'https://x.test/unchanged' })).toBe('serviceSwitches.errors.unchanged');
    expect(flipErrorKey({ status: 409 })).toBe('serviceSwitches.errors.unchanged');
    expect(flipErrorKey({ status: 400, type: 'https://x.test/bad' })).toBeUndefined();
    expect(flipErrorKey(null)).toBeUndefined();
  });
});
