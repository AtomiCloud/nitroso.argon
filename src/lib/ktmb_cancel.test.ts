import { describe, it, expect } from 'vitest';
import {
  adminCancelNotice,
  afterRefundFor,
  afterRefundFromResponse,
  bookingNoticeFor,
  isKtmbCheckRequired,
  isValidOverrideReason,
  lastCheckOf,
  revertNeedsWarning,
  trimmedReason,
} from './ktmb_cancel';

const T = 'https://api.zinc.test/docs/nitroso/zinc/api/v1/ktmb_check_required';
const entry = (id: string) => ({
  bookingId: id,
  date: '01-01-2027',
  time: '08:00',
  direction: 'WToJ',
  status: 'Refunded',
  ktmbBookingNo: 'B1',
  ktmbTicketNo: 'T1',
  checkedAt: '2027-01-01T00:00:00Z',
});

describe('isKtmbCheckRequired', () => {
  it('is true only for a 409 with the ktmb_check_required id', () => {
    expect(isKtmbCheckRequired({ status: 409, type: T })).toBe(true);
    expect(isKtmbCheckRequired({ status: 409, type: 'ktmb_check_required' })).toBe(true);
  });
  it('is false for other 409s, other statuses, local problems and junk', () => {
    expect(isKtmbCheckRequired({ status: 409, type: 'https://x/recovery_retries_exhausted' })).toBe(false);
    expect(isKtmbCheckRequired({ status: 400, type: T })).toBe(false);
    expect(isKtmbCheckRequired({ status: 409, type: 'https://x/not_ktmb_check_required' })).toBe(false);
    expect(isKtmbCheckRequired({ type: T })).toBe(false);
    expect(isKtmbCheckRequired(null)).toBe(false);
    expect(isKtmbCheckRequired(undefined)).toBe(false);
    expect(isKtmbCheckRequired('409')).toBe(false);
  });
});

describe('revertNeedsWarning', () => {
  it('warns when a payment was started, and always in manual review', () => {
    expect(revertNeedsWarning({ status: 'Buying', paymentStartedAt: '2026-12-23T03:00:00Z' })).toBe(true);
    expect(revertNeedsWarning({ status: 'RequireManualIntervention', paymentStartedAt: null })).toBe(true);
    expect(revertNeedsWarning({ status: 'Buying', paymentStartedAt: null })).toBe(false);
    // an older backend does not send the field
    expect(revertNeedsWarning({ status: 'Buying' })).toBe(false);
  });
});

describe('lastCheckOf / adminCancelNotice', () => {
  it('reads known values and falls back to None', () => {
    expect(lastCheckOf({ data: { lastCheck: 'Found' } })).toBe('Found');
    expect(lastCheckOf({ data: { lastCheck: 'Departed' } })).toBe('Departed');
    expect(lastCheckOf({ data: { lastCheck: 'Error' } })).toBe('Error');
    expect(lastCheckOf({ data: { lastCheck: 'NotFound' } })).toBe('NotFound');
    expect(lastCheckOf({ data: { lastCheck: null } })).toBe('None');
    expect(lastCheckOf({ data: { lastCheck: 'Weird' } })).toBe('None');
    expect(lastCheckOf(undefined)).toBe('None');
    // the server nests the fields; a top-level one is not ours
    expect(lastCheckOf({ lastCheck: 'Found' })).toBe('None');
  });
  it('says plainly what the last answer was', () => {
    expect(adminCancelNotice('Found')).toBe('found');
    expect(adminCancelNotice('Departed')).toBe('departed');
    expect(adminCancelNotice('Error')).toBe('error');
    expect(adminCancelNotice('Pending')).toBe('checking');
    expect(adminCancelNotice('NotFound')).toBe('checking');
    expect(adminCancelNotice('None')).toBe('checking');
  });
});

describe('bookingNoticeFor', () => {
  it('shows the calm notice to customers in manual review only', () => {
    expect(bookingNoticeFor('RequireManualIntervention', false)).toBe('customerChecking');
    expect(bookingNoticeFor('RequireManualIntervention', true)).toBe('none');
    expect(bookingNoticeFor('Pending', false)).toBe('none');
    expect(bookingNoticeFor(null, false)).toBe('none');
    expect(bookingNoticeFor(undefined, false)).toBe('none');
  });
});

describe('override reason', () => {
  it('needs 5 to 500 characters after trimming', () => {
    expect(isValidOverrideReason('abcd')).toBe(false);
    expect(isValidOverrideReason('  abcd  ')).toBe(false);
    expect(isValidOverrideReason('abcde')).toBe(true);
    expect(isValidOverrideReason('  abcde ')).toBe(true);
    expect(isValidOverrideReason('a'.repeat(500))).toBe(true);
    expect(isValidOverrideReason('a'.repeat(501))).toBe(false);
    expect(isValidOverrideReason(`  ${'a'.repeat(500)}  `)).toBe(true);
    expect(isValidOverrideReason('')).toBe(false);
    expect(isValidOverrideReason(null)).toBe(false);
    expect(isValidOverrideReason(undefined)).toBe(false);
  });
  it('sends the trimmed text', () => {
    expect(trimmedReason('  hello there \n')).toBe('hello there');
    expect(trimmedReason(undefined)).toBe('');
  });
});

describe('after-refund list', () => {
  it('shows nothing when the call failed or the answer is odd', () => {
    expect(afterRefundFromResponse(null)).toEqual([]);
    expect(afterRefundFromResponse(undefined)).toEqual([]);
    expect(afterRefundFromResponse({ ok: false, data: [entry('a')] })).toEqual([]);
    expect(afterRefundFromResponse({ ok: true, data: { not: 'a list' } })).toEqual([]);
    expect(afterRefundFromResponse({ ok: true, data: undefined })).toEqual([]);
  });
  it('keeps good entries and drops broken ones', () => {
    const got = afterRefundFromResponse({ ok: true, data: [entry('a'), null, { nope: 1 }, entry('b')] });
    expect(got.map(x => x.bookingId)).toEqual(['a', 'b']);
  });
  it('finds the entry for one booking', () => {
    const list = [entry('a'), entry('b')];
    expect(afterRefundFor(list, 'b')?.bookingId).toBe('b');
    expect(afterRefundFor(list, 'z')).toBeNull();
    expect(afterRefundFor([], 'a')).toBeNull();
  });
});
