import { describe, expect, it } from 'vitest';
import {
  canRefreshPayout,
  canResolveFailedPayNow,
  isPayeeNameInvalid,
  isPostSettlementFailure,
  isPayeeNameRequired,
  maskPayNow,
  normalizePayeeName,
  payoutError,
  payoutReceiptUrl,
  payoutStage,
  validatePayeeName,
} from './payout';
import { formatEventDateTime } from '$lib/i18n/format';

type W = Parameters<typeof payoutStage>[0];
const w = (status: string, payout: W['payout'] = null, method = 'PayNow'): W => ({
  status: { status },
  record: { method },
  payout,
});

describe('payoutStage', () => {
  it('has nothing to show before approval, or for terminal non-paid states', () => {
    expect(payoutStage(w('Pending'))).toBe('none');
    expect(payoutStage(w('Cancel'))).toBe('none');
    expect(payoutStage(w('Rejected'))).toBe('none');
  });

  it('never shows PayNow payout state for card refunds', () => {
    expect(payoutStage(w('Processing', { gatewayStatus: 'IN_APPROVAL' }, 'CardRefund'))).toBe('none');
    expect(payoutStage(w('RequireManualIntervention', { lastError: 'x' }, 'CardRefund'))).toBe('none');
  });

  it('Processing with no transfer yet is being sent', () => {
    expect(payoutStage(w('Processing', { transferId: null, gatewayStatus: null }))).toBe('sending');
    expect(payoutStage(w('Processing'))).toBe('sending');
  });

  it('IN_APPROVAL waits for Airwallex approval (case/space tolerant)', () => {
    expect(payoutStage(w('Processing', { transferId: 't', gatewayStatus: 'IN_APPROVAL' }))).toBe('awaitingApproval');
    expect(payoutStage(w('Processing', { transferId: 't', gatewayStatus: ' in_approval ' }))).toBe('awaitingApproval');
  });

  it.each(['PROCESSING', 'SENT', 'DISPATCHED', 'SOMETHING_NEW'])('%s is sending', g => {
    expect(payoutStage(w('Processing', { transferId: 't', gatewayStatus: g }))).toBe('sending');
  });

  it.each(['PAID', 'SETTLED'])('%s is paid', g => {
    expect(payoutStage(w('Processing', { transferId: 't', gatewayStatus: g }))).toBe('paid');
  });

  it('Completed with a payout is paid, even with a stale gateway status', () => {
    expect(payoutStage(w('Completed', { gatewayStatus: 'PROCESSING' }))).toBe('paid');
    expect(payoutStage(w('Completed', null))).toBe('none');
  });

  it.each(['FAILED', 'CANCELLED', 'REJECTED', 'RETURNED'])('%s is failed', g => {
    expect(payoutStage(w('Processing', { transferId: 't', gatewayStatus: g }))).toBe('failed');
  });

  it('manual-intervention status without authoritative failure is unknown', () => {
    expect(payoutStage(w('RequireManualIntervention', null))).toBe('unknown');
    expect(payoutStage(w('RequireManualIntervention', { definitivelyFailed: true }))).toBe('failed');
  });

  it('a transient lastError does not turn a live payout into failed', () => {
    expect(payoutStage(w('Processing', { gatewayStatus: 'PROCESSING', lastError: 'lookup timed out' }))).toBe(
      'sending',
    );
    expect(payoutStage(w('Processing', { gatewayStatus: 'IN_APPROVAL', lastError: 'lookup timed out' }))).toBe(
      'awaitingApproval',
    );
    expect(canRefreshPayout(w('Processing', { gatewayStatus: 'PROCESSING', lastError: 'x' }))).toBe(true);
  });

  it('a Pending withdrawal returned with an error shows failed; without one shows nothing', () => {
    expect(payoutStage(w('Pending', { lastError: 'invalid beneficiary' }))).toBe('failed');
    expect(payoutStage(w('Pending', { lastError: ' ' }))).toBe('none');
  });
});

describe('post-settlement failure', () => {
  it('is failed and has no receipt, even if the gateway looks paid', () => {
    const p = { gatewayStatus: 'PAID', postSettlementFailure: true };
    expect(payoutStage(w('RequireManualIntervention', p))).toBe('failed');
    expect(payoutStage(w('Processing', p))).toBe('failed');
    expect(isPostSettlementFailure(w('RequireManualIntervention', p))).toBe(true);
    expect(isPostSettlementFailure(w('RequireManualIntervention', { postSettlementFailure: false }))).toBe(false);
    expect(isPostSettlementFailure(w('RequireManualIntervention', p, 'CardRefund'))).toBe(false);
    expect(payoutReceiptUrl({ payout: p, payoutReceipt: { key: 'k', url: 'https://s/r.pdf' } })).toBeNull();
  });
});

describe('canRefreshPayout', () => {
  it('only while a PayNow payout is in flight', () => {
    expect(canRefreshPayout(w('Processing', { gatewayStatus: 'IN_APPROVAL' }))).toBe(true);
    expect(canRefreshPayout(w('Processing'))).toBe(true);
    expect(canRefreshPayout(w('Processing', { gatewayStatus: 'FAILED' }))).toBe(true);
    expect(canRefreshPayout(w('Processing', { gatewayStatus: 'PAID' }))).toBe(false);
    expect(canRefreshPayout(w('Completed', { gatewayStatus: 'PAID' }))).toBe(false);
    expect(canRefreshPayout(w('Pending'))).toBe(false);
    // zinc #110: legacy CARD refunds can be reconciled too, but only while Processing (zinc refuses a parked one)
    expect(canRefreshPayout(w('Processing', null, 'CardRefund'))).toBe(true);
    expect(canRefreshPayout(w('RequireManualIntervention', null, 'CardRefund'))).toBe(false);
    expect(canRefreshPayout(w('Pending', null, 'CardRefund'))).toBe(false);
    expect(canRefreshPayout(w('Completed', null, 'CardRefund'))).toBe(false);
    expect(canRefreshPayout(w('Rejected', null, 'CardRefund'))).toBe(false);
    expect(canRefreshPayout(w('RequireManualIntervention'))).toBe(true);
    expect(canRefreshPayout(w('RequireManualIntervention', { postSettlementFailure: true }))).toBe(true);
  });
});

describe('parked PayNow resolution', () => {
  it.each([
    null,
    {},
    { lastError: 'lookup timeout' },
    { gatewayStatus: 'PROCESSING' },
    { gatewayStatus: 'NOT_FOUND' },
    { gatewayStatus: 'FAILED' },
  ])('does not invite another payment with unknown evidence %j', payout => {
    const parked = w('RequireManualIntervention', payout);
    expect(canResolveFailedPayNow(parked)).toBe(false);
    expect(payoutStage(parked)).toBe('unknown');
    expect(canRefreshPayout(parked)).toBe(true);
  });

  it('requires explicit definitive pre-settlement failure and parked PayNow', () => {
    const failed = { gatewayStatus: 'FAILED', definitivelyFailed: true };
    expect(canResolveFailedPayNow(w('RequireManualIntervention', failed))).toBe(true);
    expect(canResolveFailedPayNow(w('RequireManualIntervention', { ...failed, postSettlementFailure: true }))).toBe(
      false,
    );
    expect(canResolveFailedPayNow(w('Pending', failed))).toBe(false);
    expect(canResolveFailedPayNow(w('Processing', failed))).toBe(false);
    expect(canResolveFailedPayNow(w('RequireManualIntervention', failed, 'CardRefund'))).toBe(false);
  });
});

describe('maskPayNow', () => {
  it('shows only the last four digits', () => {
    expect(maskPayNow('91234567')).toBe('+65-XXXX4567');
  });
  it('tolerates a +65 prefix and separators', () => {
    expect(maskPayNow('+65 9123-4567')).toBe('+65-XXXX4567');
  });
  it('never echoes a short number, and handles empty', () => {
    expect(maskPayNow('123')).toBe('+65-XXXX');
    expect(maskPayNow('')).toBe('');
    expect(maskPayNow(null)).toBe('');
  });
});

describe('validatePayeeName', () => {
  it('requires a non-blank name', () => {
    expect(validatePayeeName('')).toBe('required');
    expect(validatePayeeName('   ')).toBe('required');
    expect(validatePayeeName(null)).toBe('required');
  });
  it('enforces 2-140 chars after trimming', () => {
    expect(validatePayeeName('A')).toBe('tooShort');
    expect(validatePayeeName(' A ')).toBe('tooShort');
    expect(validatePayeeName('Al')).toBeNull();
    expect(validatePayeeName('a'.repeat(140))).toBeNull();
    expect(validatePayeeName('a'.repeat(141))).toBe('tooLong');
  });
  it("allows letters, spaces and . , ' - / @ & ( ) in any script", () => {
    expect(validatePayeeName("Tan Ah Kow s/o O'Brien-Lee, Jr. (Pte) & Co @ 1")).toBe('invalidChars'); // digit
    expect(validatePayeeName("Tan Ah Kow s/o O'Brien-Lee, Jr. (Pte) & Co @ Home")).toBeNull();
    expect(validatePayeeName('陈大文')).toBeNull();
    expect(validatePayeeName('José Muñoz')).toBeNull();
    expect(validatePayeeName('--')).toBe('invalidChars');
    expect(validatePayeeName('O’Brien')).toBe('invalidChars');
    expect(validatePayeeName('Tan\tAh')).toBe('invalidChars');
  });
  it('allows combining marks like zinc (names prefilled from the user request)', () => {
    expect(validatePayeeName('สมชาย ใจดี')).toBeNull();
    expect(validatePayeeName('राजेश कुमार')).toBeNull();
    expect(validatePayeeName('José')).toBeNull();
    expect(validatePayeeName('́́')).toBe('invalidChars');
  });
  it('rejects other characters', () => {
    expect(validatePayeeName('Bob <script>')).toBe('invalidChars');
    expect(validatePayeeName('Bob;DROP')).toBe('invalidChars');
    expect(validatePayeeName('Bob 99')).toBe('invalidChars');
  });
});

describe('normalizePayeeName', () => {
  it('trims and collapses whitespace', () => {
    expect(normalizePayeeName('  Tan   Ah  Kow ')).toBe('Tan Ah Kow');
  });
});

describe('isPayeeNameRequired', () => {
  it('matches zinc payee_name_required problem types', () => {
    expect(isPayeeNameRequired({ type: 'https://x/errors/payee_name_required' })).toBe(true);
    expect(isPayeeNameRequired({ type: 'insufficient_refundable_pool' })).toBe(false);
    expect(isPayeeNameRequired(null)).toBe(false);
    expect(isPayeeNameRequired({})).toBe(false);
  });
});

describe('payoutReceiptUrl / payoutError', () => {
  it('returns the signed url or null', () => {
    expect(payoutReceiptUrl({ payoutReceipt: { key: 'k', url: 'https://s/r.pdf?sig=1' } })).toBe(
      'https://s/r.pdf?sig=1',
    );
    expect(payoutReceiptUrl({ payoutReceipt: { key: 'k', url: null } })).toBeNull();
    expect(payoutReceiptUrl({ payoutReceipt: null })).toBeNull();
    expect(payoutReceiptUrl({})).toBeNull();
  });
  it('trims the last error', () => {
    expect(payoutError({ lastError: '  insufficient funds ' })).toBe('insufficient funds');
    expect(payoutError({ lastError: '  ' })).toBeNull();
    expect(payoutError(null)).toBeNull();
  });
});

describe('last-checked time renders in SGT', () => {
  it('shows 2026-12-17T16:30:00Z as 18 Dec 00:30 SGT', () => {
    const out = formatEventDateTime('2026-12-17T16:30:00Z', 'en', 'Asia/Singapore');
    expect(out).toMatch(/18/);
    expect(out).toMatch(/12:30|00:30/);
  });
});

describe('isPayeeNameInvalid', () => {
  it('matches zinc payee_name_invalid problem types', () => {
    expect(isPayeeNameInvalid({ type: 'https://x/errors/payee_name_invalid' })).toBe(true);
    expect(isPayeeNameInvalid({ type: 'payee_name_required' })).toBe(false);
  });
});
