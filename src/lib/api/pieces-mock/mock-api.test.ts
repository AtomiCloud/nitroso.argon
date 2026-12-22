import { describe, expect, it, vi } from 'vitest';
import { Api } from '$lib/api/core/Api';
import type { WithdrawalPiecesRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import { createPiecesMockFetch, type MockEndpoint, type MockOptions } from './server';
import { LOT, SCENARIOS, WID, type PiecesScenario } from './fixtures';
import {
  PIECES_PROBLEM_CODES,
  isDefinitiveRejection,
  parsePieces,
  problemCode,
  shouldUseLegacyForm,
  type ProblemLike,
} from '$lib/components/entities/Withdrawals/pieces/problem';
import {
  buildCreateReq,
  classifyCreateError,
  confirmBlocker,
  createQuoteController,
  picksKey,
  type CreateOutcome,
} from '$lib/components/entities/Withdrawals/pieces/quote';
import {
  expectedLegsFor,
  parsePiecesWithdrawal,
  piecesApproveGate,
  legActionGate,
} from '$lib/components/entities/Withdrawals/pieces/legs';
import { get } from 'svelte/store';
import { newClientRequestId } from '$lib/components/entities/Withdrawals/pieces/create-lock';
import { parseCreated } from '$lib/components/entities/Withdrawals/pieces/problem';
import { callPieces } from '$lib/components/entities/Withdrawals/pieces/call';

const make = (opts: Partial<MockOptions> & { scenario: PiecesScenario }) => {
  const calls: NonNullable<MockOptions['calls']> = [];
  const passthrough = vi.fn(
    async () =>
      new Response(JSON.stringify({ title: 'passthrough', status: 418, type: 'x' }), {
        status: 418,
        headers: { 'content-type': 'application/json' },
      }),
  );
  const api = new Api({
    baseUrl: 'http://api.test',
    customFetch: createPiecesMockFetch({ calls, passthrough, ...opts }),
  });
  return { api, calls, passthrough };
};
/** v1 picks of everything withdrawable (the pick-pieces screen is gone; the mock still serves v1 bodies). */
const allPicks = (pieces: WithdrawalPiecesRes['pieces']) => {
  const c = (n: number) => Math.round(n * 100);
  const picks = pieces
    .map(p => ({ lotId: p.id, cents: p.blockedAmount > 0 ? c(p.cardAmount) + c(p.payNowAmount) : c(p.available) }))
    .filter(p => p.cents > 0)
    .map(p => ({ lotId: p.lotId, amount: p.cents / 100 }));
  return { picks, key: picksKey(picks) };
};
/** Every pieces call goes through callPieces: problems carry the REAL http status. */
const mkReq = (
  picks: Parameters<typeof buildCreateReq>[0],
  quote: Parameters<typeof buildCreateReq>[1],
  details: Parameters<typeof buildCreateReq>[2],
  id: string = newClientRequestId(),
) => buildCreateReq(picks, quote, details, id);

/** what an admin reviewed: the Pending legs, sent with Approve (v1.9) */
const expectedFor = (w: WithdrawalRes) => ({ expectedLegs: expectedLegsFor(w) });

const out = async <T>(p: () => Promise<{ data: T }>): Promise<['ok', T] | ['err', ProblemLike]> => {
  const r = await callPieces(p, 'local failure');
  return r.kind === 'ok' ? ['ok', r.data] : ['err', r.problem];
};

describe('mock + real API client: GET /Withdrawal/pieces', () => {
  it.each(Object.keys(SCENARIOS))('%s scenario parses and totals are consistent', async name => {
    const { api } = make({ scenario: name as PiecesScenario });
    const [k, v] = await out(() => api.vWithdrawalPiecesDetail('1.0'));
    expect(k).toBe('ok');
    const parsed = parsePieces(v);
    expect(parsed).not.toBeNull();
    const cents = (n: number) => Math.round(n * 100);
    const p = parsed as WithdrawalPiecesRes;
    expect(cents(p.totals.available)).toBe(p.pieces.reduce((a, x) => a + cents(x.available), 0));
    for (const x of p.pieces)
      expect(cents(x.cardAmount) + cents(x.payNowAmount) + cents(x.blockedAmount)).toBe(cents(x.available));
  });

  it('pieces_not_enabled (400) and 404 → legacy form; 503 → error with retry, not legacy', async () => {
    for (const [scenario, legacy] of [
      ['notEnabled', true],
      ['notDeployed', true],
      ['serverError', false],
    ] as const) {
      const { api } = make({ scenario });
      const [k, e] = await out(() => api.vWithdrawalPiecesDetail('1.0'));
      expect(k).toBe('err');
      expect(shouldUseLegacyForm(e as ProblemLike), scenario).toBe(legacy);
    }
  });

  it('the legacy list still works: an unknown withdrawal id is passed through untouched', async () => {
    const { api, passthrough } = make({ scenario: 'mixed' });
    await out(() => api.vWithdrawalDetail2('11111111-1111-4111-8111-111111111111', '1.0'));
    expect(passthrough).toHaveBeenCalledTimes(1);
  });
});

describe('every problem code reaches the client as a matchable problem', () => {
  const where: Record<string, MockEndpoint> = {
    pieces_not_enabled: 'pieces',
    piece_not_found: 'quote',
    piece_not_withdrawable: 'quote',
    amount_invalid: 'quote',
    amount_exceeds_available: 'quote',
    quote_changed: 'create',
    paynow_details_required: 'create',
    paynow_phone_invalid: 'details',
    payee_name_invalid: 'approve',
    withdrawal_flow_upgraded: 'create',
    sync_unverified: 'approve',
    leg_not_failed: 'switch',
    leg_rail_changed: 'approve',
    pieces_unavailable: 'pieces',
    legs_changed: 'approve',
    wallet_busy: 'quote',
    beneficiary_changed: 'approve',
    idempotency_conflict: 'create',
    amount_below_fee: 'quote',
    source_not_found: 'quote',
    use_sources: 'create',
    not_supported_for_single_source: 'switch',
  };
  const call = (api: Api, e: MockEndpoint): Promise<{ data: unknown }> => {
    switch (e) {
      case 'pieces':
        return api.vWithdrawalPiecesDetail('1.0');
      case 'quote':
        return api.vWithdrawalQuoteCreate('1.0', { picks: [{ lotId: LOT.card, amount: 1 }] });
      case 'create':
        return api.vWithdrawalPiecesCreate('1.0', {
          picks: [{ lotId: LOT.card, amount: 1 }],
          quoteHash: 'h',
          clientRequestId: newClientRequestId(),
        });
      case 'details':
        return api.vWithdrawalPaynowDetailsUpdate(WID.detailsRequired, '1.0', {
          payNowFullName: 'A B',
          payNowPhone: '+65-91234567',
        });
      case 'approve':
        return api.vWithdrawalApproveCreate(WID.mixed, '1.0');
      default:
        return api.vWithdrawalLegSwitchToPaynowCreate(WID.cardFailed, 'x', '1.0');
    }
  };
  it.each([...PIECES_PROBLEM_CODES])('%s', async code => {
    const endpoint = where[code];
    const { api } = make({ scenario: 'mixed', problems: { [endpoint]: code } });
    const [k, e] = await out(() => call(api, endpoint));
    expect(k).toBe('err');
    expect(problemCode(e as ProblemLike)).toBe(code);
    expect(isDefinitiveRejection(e as ProblemLike)).toBe(true);
  });
  it('the table covers every code', () => expect(Object.keys(where).sort()).toEqual([...PIECES_PROBLEM_CODES].sort()));

  it('real validation problems come out of the quote endpoint', async () => {
    const { api } = make({ scenario: 'restricted' });
    const codes = async (picks: { lotId: string; amount: number }[]) => {
      const [, e] = await out(() => api.vWithdrawalQuoteCreate('1.0', { picks }));
      return problemCode(e as ProblemLike);
    };
    expect(await codes([{ lotId: 'nope', amount: 1 }])).toBe('piece_not_found');
    expect(await codes([{ lotId: LOT.promo, amount: 1 }])).toBe('piece_not_withdrawable');
    expect(await codes([{ lotId: LOT.card, amount: 0 }])).toBe('amount_invalid');
    expect(await codes([{ lotId: LOT.card, amount: 1.234 }])).toBe('amount_invalid');
    expect(
      await codes([
        { lotId: LOT.card, amount: 1 },
        { lotId: LOT.card, amount: 2 },
      ]),
    ).toBe('amount_invalid');
    expect(await codes([{ lotId: LOT.card, amount: 31 }])).toBe('amount_exceeds_available');
  });
});

describe('customer flow end to end: pick → quote → confirm (incl. quote_changed)', () => {
  it('quote → create returns a Pieces withdrawal with legs', async () => {
    const { api, calls } = make({ scenario: 'mixed' });
    const [, pieces] = await out(() => api.vWithdrawalPiecesDetail('1.0'));
    const p = parsePieces(pieces) as WithdrawalPiecesRes;
    const built = allPicks(p.pieces);
    const [qk, quote] = await out(() => api.vWithdrawalQuoteCreate('1.0', { picks: built.picks }));
    expect(qk).toBe('ok');
    const q = quote as never as import('$lib/api/core/data-contracts').WithdrawalQuoteRes;
    expect(q.needsPayNowDetails).toBe(true);
    // without details the server refuses
    const [, e] = await out(() => api.vWithdrawalPiecesCreate('1.0', mkReq(built.picks, q, null)));
    expect(problemCode(e as ProblemLike)).toBe('paynow_details_required');
    const [ck, created] = await out(() =>
      api.vWithdrawalPiecesCreate(
        '1.0',
        mkReq(built.picks, q, { payNowFullName: 'TAN AH KOW', payNowPhone: '+65-91234567' }),
      ),
    );
    expect(ck).toBe('ok');
    const w = created as never as import('$lib/api/core/data-contracts').WithdrawalRes;
    expect(w.principal.flow).toBe('Pieces');
    expect(w.legs?.map(l => l.rail)).toEqual(['Card', 'PayNow']);
    expect(w.principal.record.method).toBe('Pieces');
    expect(parsePiecesWithdrawal(w)).not.toBeNull();
    // the create body never carries userId, and details were sent only because the quote needed them
    const body = calls.find(
      c => c.method === 'POST' && c.path === '/Withdrawal' && (c.body as { payNowPhone?: string }).payNowPhone,
    )?.body as Record<string, unknown>;
    expect(body.userId).toBeUndefined();
    expect(Object.keys(body).sort()).toEqual([
      'clientRequestId',
      'payNowFullName',
      'payNowPhone',
      'picks',
      'quoteHash',
    ]);
  });

  it('card-only create sends no PayNow details', async () => {
    const { api, calls } = make({ scenario: 'cardOnly' });
    const [, pieces] = await out(() => api.vWithdrawalPiecesDetail('1.0'));
    const p = parsePieces(pieces) as WithdrawalPiecesRes;
    const built = allPicks(p.pieces);
    const [, quote] = await out(() => api.vWithdrawalQuoteCreate('1.0', { picks: built.picks }));
    const q = quote as never as import('$lib/api/core/data-contracts').WithdrawalQuoteRes;
    expect(q.needsPayNowDetails).toBe(false);
    const [ck] = await out(() =>
      api.vWithdrawalPiecesCreate('1.0', mkReq(built.picks, q, { payNowFullName: 'X Y', payNowPhone: '+65-91234567' })),
    );
    expect(ck).toBe('ok');
    const body = calls.filter(c => c.method === 'POST' && c.path === '/Withdrawal').at(-1)?.body as Record<
      string,
      unknown
    >;
    expect('payNowPhone' in body).toBe(false);
  });

  it('409 quote_changed: shows the fresh quote, requires re-confirm, and only then succeeds', async () => {
    const { api } = make({ scenario: 'mixed', quoteChangedOnce: true });
    const [, pieces] = await out(() => api.vWithdrawalPiecesDetail('1.0'));
    const p = parsePieces(pieces) as WithdrawalPiecesRes;
    const built = allPicks(p.pieces);
    const details = { payNowFullName: 'TAN AH KOW', payNowPhone: '+65-91234567' };

    const ctl = createQuoteController({
      request: async picks => {
        const [k, v] = await out(() => api.vWithdrawalQuoteCreate('1.0', { picks }));
        return k === 'ok' ? { kind: 'quote', quote: v as never } : { kind: 'problem', problem: v as ProblemLike };
      },
      delayMs: 0,
    });
    ctl.update(built.picks);
    await vi.waitFor(() => expect(get(ctl.state).status).toBe('ready'));
    const first = get(ctl.state);
    if (first.status !== 'ready') throw new Error('not ready');

    // first confirm hits "balance changed"
    const [, err] = await out(() => api.vWithdrawalPiecesCreate('1.0', mkReq(built.picks, first.quote, details)));
    const outcome: CreateOutcome = classifyCreateError(err as ProblemLike);
    expect(outcome.kind).toBe('quoteChanged');
    if (outcome.kind !== 'quoteChanged') return;
    expect(outcome.quote.quoteHash).not.toBe(first.quote.quoteHash);
    expect(outcome.quote.totalNet).not.toBe(first.quote.totalNet);

    ctl.adopt(built.picks, outcome.quote);
    const base = {
      listingReady: true,
      picksKey: built.key,
      hasPickErrors: false,
      quote: get(ctl.state),
      detailsValid: true,
      submitting: false,
      locked: false,
      awaitingReconfirm: true,
      now: new Date(),
    };
    // nothing is submitted for the user: Confirm stays blocked until they re-confirm
    expect(confirmBlocker({ ...base, reconfirmed: false })).toBe('needsReconfirm');
    expect(confirmBlocker({ ...base, reconfirmed: true })).toBeNull();

    const [ck, created] = await out(() =>
      api.vWithdrawalPiecesCreate('1.0', mkReq(built.picks, outcome.quote, details)),
    );
    expect(ck).toBe('ok');
    expect(parsePiecesWithdrawal(created)).not.toBeNull();
    ctl.destroy();
  });
});

describe('admin flows through the real client + mock', () => {
  const get_ = async (api: Api, id: string) => {
    const [k, v] = await out(() => api.vWithdrawalDetail2(id, '1.0'));
    expect(k).toBe('ok');
    return (
      parsePiecesWithdrawal(v) ??
      (() => {
        throw new Error('unparseable');
      })()
    );
  };

  it('unverified: Approve is gated, Re-sync verifies, then Approve is allowed and starts the legs', async () => {
    const { api } = make({ scenario: 'mixed', admin: true });
    const w1 = await get_(api, WID.unverified);
    expect(piecesApproveGate(w1)).toEqual({ allowed: false, reason: 'unverified' });
    // the server refuses too
    const [, refused] = await out(() => api.vWithdrawalApproveCreate(WID.unverified, '1.0', expectedFor(w1)));
    expect(problemCode(refused as ProblemLike)).toBe('sync_unverified');
    const [, synced] = await out(() => api.vWithdrawalSyncCreate(WID.unverified, '1.0'));
    const w2 = parsePiecesWithdrawal(synced);
    expect(w2).not.toBeNull();
    expect(piecesApproveGate(w2!).allowed).toBe(true);
    const [ak] = await out(() => api.vWithdrawalApproveCreate(WID.unverified, '1.0', expectedFor(w2!)));
    expect(ak).toBe('ok');
    const w3 = await get_(api, WID.unverified);
    expect(w3.principal.status.status).toBe('Processing');
    // everything has started: nothing is left to pay, so Approve closes
    expect(piecesApproveGate(w3).reason).toBe('nothingToPay');
  });

  it('failed card leg: Switch creates a NEW PayNow leg (fee 0) when the PayNow leg was already submitted (v1.2)', async () => {
    const { api } = make({ scenario: 'mixed', admin: true });
    const w1 = await get_(api, WID.failover);
    const card = w1.legs![0];
    expect(legActionGate(w1, card.id, 'switchToPayNow', 'ready').allowed).toBe(true);
    const [k] = await out(() => api.vWithdrawalLegSwitchToPaynowCreate(WID.failover, card.id, '1.0'));
    expect(k).toBe('ok');
    const w2 = await get_(api, WID.failover);
    expect(w2.legs!.filter(l => l.rail === 'PayNow')).toHaveLength(2);
    expect(w2.legs!.find(l => l.id === card.id)!.status).toBe('SwitchedToPayNow');
    expect(w2.legs!.filter(l => l.rail === 'PayNow')[1]).toMatchObject({ fee: 0, status: 'Pending' });
    // the gate is closed again (no double switch)
    expect(legActionGate(w2, card.id, 'switchToPayNow', 'ready').allowed).toBe(false);
  });

  it('the server refuses switch / mark paid on a leg that has not definitively failed', async () => {
    const { api } = make({ scenario: 'mixed', admin: true });
    const w = await get_(api, WID.mixed);
    const [, e] = await out(() => api.vWithdrawalLegMarkPaidCreate(WID.mixed, w.legs![0].id, '1.0', {}));
    expect(problemCode(e as ProblemLike)).toBe('leg_not_failed');
  });

  it('customer GET is redacted by the server fake (no lastError, no syncDiff); admin GET has them', async () => {
    const cust = await get_(make({ scenario: 'mixed', admin: false }).api, WID.cardFailed);
    expect(JSON.stringify(cust)).not.toContain('ADMIN-ONLY');
    expect(cust.principal.syncDiff).toBeNull();
    const adm = await get_(make({ scenario: 'mixed', admin: true }).api, WID.cardFailed);
    expect(JSON.stringify(adm)).toContain('ADMIN-ONLY');
  });

  it('customer PUT paynow-details un-parks a paynow_details_required withdrawal', async () => {
    const { api } = make({ scenario: 'mixed' });
    const [k, v] = await out(() =>
      api.vWithdrawalPaynowDetailsUpdate(WID.detailsRequired, '1.0', {
        payNowFullName: 'TAN AH KOW',
        payNowPhone: '+65-91234567',
      }),
    );
    expect(k).toBe('ok');
    expect(parsePiecesWithdrawal(v)?.principal).toMatchObject({
      payNowFullName: 'TAN AH KOW',
      payNowPhone: '+65-91234567',
      manualReason: null,
    });
  });

  it('admin per-user pieces ledger', async () => {
    const { api } = make({ scenario: 'mixed', admin: true });
    const [k, v] = await out(() =>
      api.vAdminWalletPiecesDetail('bbbbbbbb-0000-4000-8000-000000000001', '1.0', { skip: 0, limit: 100 }),
    );
    expect(k).toBe('ok');
    expect((v as never as { pieces: unknown[]; movements: unknown[] }).pieces.length).toBeGreaterThan(0);
  });
});

describe('dev-only switch', () => {
  it('is off unless VITE_PIECES_MOCK is set, and then serves the pieces endpoints lazily', async () => {
    const { devPiecesMockFetch } = await import('./dev');
    vi.stubEnv('VITE_PIECES_MOCK', '');
    expect(devPiecesMockFetch()).toBeUndefined();
    vi.stubEnv('VITE_PIECES_MOCK', 'cardOnly');
    const f = devPiecesMockFetch();
    expect(f).toBeTypeOf('function');
    const res = await f!('http://api.test/api/v1/Withdrawal/pieces');
    expect(res.status).toBe(200);
    expect(parsePieces(await res.json())).not.toBeNull();
    vi.unstubAllEnvs();
  });
});

describe('contract v1.3 through the client', () => {
  it('approve → 409 leg_rail_changed; switching the Pending card leg then lets Approve through', async () => {
    const { api } = make({ scenario: 'mixed', admin: true });
    const [, d] = await out(() => api.vWithdrawalDetail2(WID.railChanged, '1.0'));
    const w = parsePiecesWithdrawal(d)!;
    const [, refused] = await out(() => api.vWithdrawalApproveCreate(WID.railChanged, '1.0', expectedFor(w)));
    expect(problemCode(refused as ProblemLike)).toBe('leg_rail_changed');
    expect(legActionGate(w, w.legs![0].id, 'switchToPayNow', 'ready').allowed).toBe(true);
    const [sk] = await out(() => api.vWithdrawalLegSwitchToPaynowCreate(WID.railChanged, w.legs![0].id, '1.0'));
    expect(sk).toBe('ok');
    const [, d2] = await out(() => api.vWithdrawalDetail2(WID.railChanged, '1.0'));
    const w2 = parsePiecesWithdrawal(d2)!;
    const [ak] = await out(() => api.vWithdrawalApproveCreate(WID.railChanged, '1.0', expectedFor(w2)));
    expect(ak).toBe('ok');
  });
});

describe('contract v1.9: expectedLegs, Pay remaining legs, below-fee', () => {
  it('Approve with other amounts than reviewed is refused with legs_changed and nothing is executed', async () => {
    const { api } = make({ scenario: 'mixed', admin: true });
    const [, d] = await out(() => api.vWithdrawalDetail2(WID.mixed, '1.0'));
    const w = parsePiecesWithdrawal(d)!;
    const stale = { expectedLegs: expectedLegsFor(w).map(l => ({ ...l, net: l.net + 1 })) };
    const [, other] = await out(() => api.vWithdrawalApproveCreate(WID.mixed, '1.0', stale));
    expect(problemCode(other as ProblemLike)).toBe('legs_changed');
    expect((await out(() => api.vWithdrawalDetail2(WID.mixed, '1.0')))[1]).toMatchObject({
      principal: { status: { status: 'Pending' } },
    });
  });

  it('failover: Pay remaining legs pays only the new PayNow leg and leaves the paid sibling alone', async () => {
    const { api } = make({ scenario: 'mixed', admin: true });
    const [, d] = await out(() => api.vWithdrawalDetail2(WID.failover, '1.0'));
    const w = parsePiecesWithdrawal(d)!;
    const card = w.legs![0];
    await out(() => api.vWithdrawalLegSwitchToPaynowCreate(WID.failover, card.id, '1.0'));
    const w2 = parsePiecesWithdrawal((await out(() => api.vWithdrawalDetail2(WID.failover, '1.0')))[1])!;
    // nothing paid automatically: the new leg is Pending and Approve is open for it
    expect(piecesApproveGate(w2)).toEqual({ allowed: true, reason: null });
    const [ak] = await out(() => api.vWithdrawalApproveCreate(WID.failover, '1.0', expectedFor(w2)));
    expect(ak).toBe('ok');
    const w3 = parsePiecesWithdrawal((await out(() => api.vWithdrawalDetail2(WID.failover, '1.0')))[1])!;
    expect(w3.legs!.find(l => l.id === w.legs![1].id)!.status).toBe('Completed');
    expect(w3.legs!.filter(l => l.rail === 'PayNow' && l.status === 'Processing')).toHaveLength(1);
  });

  it('a quote the fee would eat completely is refused with 400 amount_below_fee', async () => {
    const { api } = make({ scenario: 'absorbedByFee' });
    const [, e] = await out(() => api.vWithdrawalQuoteCreate('1.0', { picks: [{ lotId: LOT.tiny, amount: 0.02 }] }));
    expect(problemCode(e as ProblemLike)).toBe('amount_below_fee');
    expect((e as ProblemLike).status).toBe(400);
  });
});

describe('contract v1.6: create refused because the balance changed', () => {
  it.each(['amount_exceeds_available', 'piece_not_withdrawable', 'piece_not_found'] as const)(
    '%s → rejected with that code',
    async code => {
      const { api } = make({ scenario: 'mixed', problems: { create: code } });
      const [, pieces] = await out(() => api.vWithdrawalPiecesDetail('1.0'));
      const p = parsePieces(pieces) as WithdrawalPiecesRes;
      const built = allPicks(p.pieces);
      const [, quote] = await out(() => api.vWithdrawalQuoteCreate('1.0', { picks: built.picks }));
      const [ck, err] = await out(() =>
        api.vWithdrawalPiecesCreate(
          '1.0',
          mkReq(built.picks, quote as never, { payNowFullName: 'TAN AH KOW', payNowPhone: '+65-91234567' }),
        ),
      );
      expect(ck).toBe('err');
      const outcome = classifyCreateError(err as ProblemLike);
      expect(outcome.kind).toBe('rejected');
      expect(problemCode((outcome as { problem: ProblemLike }).problem)).toBe(code);
    },
  );
});

describe('contract v1.11: idempotent create and the reviewed beneficiary', () => {
  const setup = async (scenario: PiecesScenario = 'mixed') => {
    const { api } = make({ scenario, admin: true });
    const [, pieces] = await out(() => api.vWithdrawalPiecesDetail('1.0'));
    const p = parsePieces(pieces) as WithdrawalPiecesRes;
    const built = allPicks(p.pieces);
    const [, quote] = await out(() => api.vWithdrawalQuoteCreate('1.0', { picks: built.picks }));
    return { api, built, quote: quote as never as import('$lib/api/core/data-contracts').WithdrawalQuoteRes };
  };
  const details = { payNowFullName: 'TAN AH KOW', payNowPhone: '+65-91234567' };

  it('retrying a lost create with the same key returns the ORIGINAL withdrawal (200), nothing is reserved twice', async () => {
    const { api, built, quote } = await setup();
    const req = mkReq(built.picks, quote, details, '44444444-4444-4444-8444-444444444444');
    const first = await callPieces(() => api.vWithdrawalPiecesCreate('1.0', req), 'x');
    expect(first).toMatchObject({ kind: 'ok', status: 201 });
    const again = await callPieces(() => api.vWithdrawalPiecesCreate('1.0', req), 'x');
    expect(again).toMatchObject({ kind: 'ok', status: 200 });
    if (first.kind !== 'ok' || again.kind !== 'ok') return;
    expect(parseCreated(again.data, { quoteHash: req.quoteHash, totalGross: quote.totalGross })).not.toBeNull();
    expect((again.data as WithdrawalRes).principal.id).toBe((first.data as WithdrawalRes).principal.id);
  });

  it('the same key with different picks is a 409 idempotency_conflict naming the original', async () => {
    const { api, built, quote } = await setup();
    const id = '55555555-5555-4555-8555-555555555555';
    const first = await callPieces(
      () => api.vWithdrawalPiecesCreate('1.0', mkReq(built.picks, quote, details, id)),
      'x',
    );
    const [, e] = await out(() =>
      api.vWithdrawalPiecesCreate('1.0', mkReq([{ ...built.picks[0], amount: 1 }], quote, details, id)),
    );
    expect(problemCode(e as ProblemLike)).toBe('idempotency_conflict');
    expect(((e as ProblemLike).data as { withdrawalId: string }).withdrawalId).toBe(
      first.kind === 'ok' ? (first.data as WithdrawalRes).principal.id : '',
    );
  });

  it('each PayNow leg carries the beneficiary shown for it; a changed one is refused with beneficiary_changed and nothing runs', async () => {
    const { api } = make({ scenario: 'mixed', admin: true });
    const w = parsePiecesWithdrawal((await out(() => api.vWithdrawalDetail2(WID.mixed, '1.0')))[1])!;
    const reviewed = expectedLegsFor(w);
    expect(reviewed.find(l => l.payNow)?.payNow).toEqual({ fullName: 'TAN AH KOW', phone: '+65-91234567' });
    expect(reviewed.filter(l => !l.payNow)).toHaveLength(1); // the card leg has no beneficiary
    const swapped = reviewed.map(l =>
      l.payNow ? { ...l, payNow: { fullName: 'TAN AH KOW', phone: '+65-98765432' } } : l,
    );
    const [, refused] = await out(() => api.vWithdrawalApproveCreate(WID.mixed, '1.0', { expectedLegs: swapped }));
    expect(problemCode(refused as ProblemLike)).toBe('beneficiary_changed');
    expect(
      parsePiecesWithdrawal((await out(() => api.vWithdrawalDetail2(WID.mixed, '1.0')))[1])?.principal.status.status,
    ).toBe('Pending');
    const [ok] = await out(() => api.vWithdrawalApproveCreate(WID.mixed, '1.0', { expectedLegs: reviewed }));
    expect(ok).toBe('ok');
  });

  it('v1.15: expectedLegs is required on a Pieces approve (missing => legs_changed, nothing runs)', async () => {
    const { api } = make({ scenario: 'mixed', admin: true });
    const [, e] = await out(() => api.vWithdrawalApproveCreate(WID.mixed, '1.0'));
    expect(problemCode(e as ProblemLike)).toBe('legs_changed');
  });

  it('a Pieces approve takes NO payeeName override (400)', async () => {
    const { api } = make({ scenario: 'mixed', admin: true });
    const w = parsePiecesWithdrawal((await out(() => api.vWithdrawalDetail2(WID.mixed, '1.0')))[1])!;
    const [, e] = await out(() =>
      api.vWithdrawalApproveCreate(WID.mixed, '1.0', { payeeName: 'X Y', expectedLegs: expectedLegsFor(w) }),
    );
    expect((e as ProblemLike).status).toBe(400);
  });

  it('create echoes the key on the principal', async () => {
    const { api, built, quote } = await setup();
    const req = mkReq(built.picks, quote, details, '77777777-7777-4777-8777-777777777777');
    const r = await callPieces(() => api.vWithdrawalPiecesCreate('1.0', req), 'x');
    expect(r.kind === 'ok' && (r.data as WithdrawalRes).principal.clientRequestId).toBe(req.clientRequestId);
    expect(r.kind === 'ok' && (r.data as WithdrawalRes).legs?.find(l => l.rail === 'PayNow')?.payNow).toEqual(
      details && { fullName: details.payNowFullName, phone: details.payNowPhone },
    );
  });
});

describe('classic scenarios (zinc #145): the legacy form reads the PayNow room', () => {
  it('serve the refundable pool with payNowRoom and the FallbackOnly policy; old zinc has no field', async () => {
    const room = make({ scenario: 'classicRoom' }).api;
    const [k, pool] = await out(() => room.vWithdrawalRefundableDetail('u1', '1.0'));
    expect(k).toBe('ok');
    expect(pool).toMatchObject({ pool: 100, payNowRoom: 5, refundRejectedByCard: 0 });
    const [, settings] = await out(() => room.vWithdrawalSettingsCurrentDetail('1.0'));
    expect(settings).toMatchObject({ payNowMode: 'FallbackOnly' });

    const [oldKind, old] = await out(() =>
      make({ scenario: 'classicOldZinc' }).api.vWithdrawalRefundableDetail('u1', '1.0'),
    );
    expect(oldKind).toBe('ok');
    expect(old).toMatchObject({ pool: 100, windowDays: 90 });
    expect(old).not.toHaveProperty('payNowRoom');
  });

  it('still answers pieces_not_enabled, so the classic form opens', async () => {
    const [k, e] = await out(() => make({ scenario: 'classicRoom' }).api.vWithdrawalPiecesDetail('1.0'));
    expect(k).toBe('err');
    expect(shouldUseLegacyForm(e as ProblemLike)).toBe(true);
  });

  it('a classic PayNow create above the ceiling is refused, within it is created', async () => {
    const { api } = make({ scenario: 'classicRoom' });
    const [k1] = await out(() =>
      api.vWithdrawalCreate('u1', '1.0', { amount: 50, method: 'PayNow', payNowNumber: '91234567' } as never),
    );
    expect(k1).toBe('err');
    const [k2] = await out(() =>
      api.vWithdrawalCreate('u1', '1.0', { amount: 5, method: 'PayNow', payNowNumber: '91234567' } as never),
    );
    expect(k2).toBe('ok');
    const [k3] = await out(() => api.vWithdrawalCreate('u1', '1.0', { amount: 50, method: 'CardRefund' } as never));
    expect(k3).toBe('ok');
  });

  it('a forced create problem also applies to a classic create', async () => {
    const { api } = make({ scenario: 'classicRoom', problems: { create: 'amount_invalid' } });
    const [k] = await out(() =>
      api.vWithdrawalCreate('u1', '1.0', { amount: 5, method: 'PayNow', payNowNumber: '91234567' } as never),
    );
    expect(k).toBe('err');
  });
});
