import { describe, expect, it } from 'vitest';
import type { CreatePiecesWithdrawalReq } from '$lib/api/core/data-contracts';
import { classifyCreateCall } from './create-send';

const T = (c: string) => `https://api.example.test/problems/${c}`;
const req: CreatePiecesWithdrawalReq = { picks: [{ lotId: 'a', amount: 46 }], quoteHash: 'h', clientRequestId: 'k' };
const body = (status = 'Pending') => ({
  principal: {
    id: 'w1',
    flow: 'Pieces',
    quoteHash: 'h',
    clientRequestId: 'k',
    record: { amount: 46, method: 'Pieces' },
    status: { status },
  },
  legs: [{ id: 'l1', rail: 'Card', status: 'Pending', gross: 46, fee: 0, net: 46, absorbedByFee: false }],
});
const call = (status: number, data: unknown) => ({ kind: 'ok' as const, status, data });
const classify = (c: Parameters<typeof classifyCreateCall>[0]) => classifyCreateCall(c, req, 46, req.picks, 'local');

describe('classifyCreateCall', () => {
  it('201 with a Pending withdrawal of this quote and total is created', () => {
    expect(classify(call(201, body())).kind).toBe('created');
  });
  it('200 (idempotent replay) accepts a later lifecycle state; a 201 must still be Pending', () => {
    expect(classify(call(200, body('Processing'))).kind).toBe('created');
    expect(classify(call(201, body('Processing'))).kind).toBe('ambiguous');
  });
  it('any other 2xx, a wrong quote or total, or an empty/unreadable body is a LOST answer, never success', () => {
    expect(classify(call(202, body())).kind).toBe('ambiguous');
    expect(classify(call(204, null)).kind).toBe('ambiguous');
    expect(classify(call(201, null)).kind).toBe('ambiguous');
    expect(classify(call(201, { ...body(), legs: [null] })).kind).toBe('ambiguous');
    expect(classify(call(201, { ...body(), principal: { ...body().principal, quoteHash: 'other' } })).kind).toBe(
      'ambiguous',
    );
    expect(
      classify(call(201, { ...body(), principal: { ...body().principal, record: { amount: 40, method: 'Pieces' } } }))
        .kind,
    ).toBe('ambiguous');
  });
  it('the echoed key must be the one that was sent', () => {
    const other = { ...body(), principal: { ...body().principal, clientRequestId: 'someone-else' } };
    expect(classify(call(200, other)).kind).toBe('ambiguous');
  });
  it('409 idempotency_conflict names the committed withdrawal and is NOT a refusal', () => {
    const out = classify({
      kind: 'problem',
      problem: { status: 409, type: T('idempotency_conflict'), data: { withdrawalId: 'w9' } },
    });
    expect(out).toEqual({ kind: 'conflict', withdrawalId: 'w9' });
  });
  it('400 pieces_not_enabled says nothing about an earlier attempt: unresolved', () => {
    expect(classify({ kind: 'problem', problem: { status: 400, type: T('pieces_not_enabled') } }).kind).toBe(
      'ambiguous',
    );
  });
  it('409 wallet_busy changed nothing and says nothing about an earlier attempt: unresolved, retry later', () => {
    expect(classify({ kind: 'problem', problem: { status: 409, type: T('wallet_busy') } }).kind).toBe('ambiguous');
  });
  it('a real refusal is rejected, a 5xx or network error is ambiguous', () => {
    expect(classify({ kind: 'problem', problem: { status: 400, type: T('amount_invalid') } }).kind).toBe('rejected');
    expect(classify({ kind: 'problem', problem: { status: 503 } }).kind).toBe('ambiguous');
    expect(classify({ kind: 'problem', problem: { status: 0 } }).kind).toBe('ambiguous');
  });
});
