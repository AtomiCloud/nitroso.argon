import { describe, expect, it } from 'vitest';
import { get } from 'svelte/store';
import type { ResyncPaymentsReq, ResyncPaymentsRes, ResyncRepairRes } from '$lib/api/core/data-contracts';
import type { ProblemDetails } from '../../../../errors/problem_details';
import {
  CONFIRM_MAX_AGE_MS,
  HUMAN_LOOK_REASONS,
  parseEvidence,
  REPAIR_PAGE_SIZE,
  applyEnabled,
  applyReq,
  createRepairFlow,
  dryRunEnabled,
  dryRunReq,
  humanLookReason,
  needsHumanLook,
  rowOutcome,
  summarizePage,
  type Outcome,
} from './repair';

const repair = (over: Partial<ResyncRepairRes> = {}): ResyncRepairRes => ({
  kind: 'restore-succeeded',
  paymentId: 'p1',
  intentId: 'int_1',
  oldStatus: 'PENDING',
  oldCaptured: 0,
  newStatus: 'SUCCEEDED',
  newCaptured: 10.5,
  evidence: 'intent=SUCCEEDED intent-captured=10.50 captured=10.50 deposit=10.50 attempts=SETTLED(card:10.50)',
  verified: true,
  disposition: 'planned',
  needsHumanLook: false,
  needsHumanLookReason: null,
  ...over,
});

const page = (over: Partial<ResyncPaymentsRes> = {}): ResyncPaymentsRes => ({
  scope: 'credited',
  dryRun: true,
  syncedAt: '2026-12-18T00:00:00Z',
  verified: true,
  walletsScanned: 3,
  applied: 0,
  confirmToken: 'tok-1',
  nextCursor: null,
  pageSize: REPAIR_PAGE_SIZE,
  repairs: [],
  skipped: [],
  ...over,
});

const problem = (status: number, detail = 'nope'): ProblemDetails => ({
  type: 'https://errors/x',
  title: 'x',
  detail,
  status,
  traceId: 't',
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: {} as any,
});

const ok = <T>(data: T): Outcome<T> => ({ ok: true, data });
const fail = <T>(p: ProblemDetails): Outcome<T> => ({ ok: false, problem: p });

// controllable fake zinc: each resync call waits until the test resolves it
function fakeZinc(count = 7) {
  const calls: ResyncPaymentsReq[] = [];
  const pending: ((o: Outcome<ResyncPaymentsRes>) => void)[] = [];
  let clock = 1_000_000;
  let countCalls = 0;
  const deps = {
    count: async () => {
      countCalls++;
      return ok({ count });
    },
    resync: (req: ResyncPaymentsReq) =>
      new Promise<Outcome<ResyncPaymentsRes>>(res => {
        calls.push(req);
        pending.push(res);
      }),
    now: () => clock,
  };
  return {
    deps,
    calls,
    respond: (o: Outcome<ResyncPaymentsRes>) => pending.shift()!(o),
    advance: (ms: number) => (clock += ms),
    countCalls: () => countCalls,
  };
}

const flush = () => new Promise(r => setTimeout(r, 0));

describe('row classification', () => {
  it('uses zinc needsHumanLook, falling back to report-only rows', () => {
    expect(needsHumanLook(repair({ needsHumanLook: true }))).toBe(true);
    expect(needsHumanLook(repair({ needsHumanLook: false, disposition: 'report-only' }))).toBe(false);
    expect(needsHumanLook(repair({ needsHumanLook: undefined, disposition: 'report-only' }))).toBe(true);
    expect(needsHumanLook(repair({ needsHumanLook: undefined }))).toBe(false);
  });

  it('keeps all six zinc reasons as-is', () => {
    const zinc = [
      'gateway_not_found',
      'gateway_not_paid',
      'amount_mismatch',
      'missed_credit',
      'unexpected_state',
      'unverified',
    ];
    for (const reason of zinc) {
      expect(HUMAN_LOOK_REASONS).toContain(reason);
      expect(humanLookReason(repair({ needsHumanLook: true, needsHumanLookReason: reason }))).toBe(reason);
    }
    expect(humanLookReason(repair({ needsHumanLookReason: 'something_new' }))).toBe('other');
  });

  it('derives the reason from the kind when zinc sends none', () => {
    const r = (kind: string, verified = true) =>
      humanLookReason(repair({ kind, verified, needsHumanLookReason: null }));
    expect(r('gateway-not-found')).toBe('gateway_not_found');
    expect(r('gateway-not-paid')).toBe('gateway_not_paid');
    expect(r('amount-mismatch')).toBe('amount_mismatch');
    expect(r('missed-credit')).toBe('missed_credit');
    expect(r('unexpected-state')).toBe('unexpected_state');
    expect(r('unverified', false)).toBe('unverified');
    expect(r('amount-mismatch', false)).toBe('unverified');
    expect(r('mystery')).toBe('other');
  });

  // the three catalogs are large and are read here for the first time in this file: in a full run on a busy box that
  // took longer than vitest's default 5 s (24/24 alone)
  it('every reason has a label in every language', async () => {
    for (const l of ['en', 'zh', 'ms']) {
      const cat = (await import(`$lib/i18n/locales/${l}.json`)).default;
      for (const reason of HUMAN_LOOK_REASONS) {
        expect(cat.admin.repairPayments.reasons[reason], `${l} ${reason}`).toBeTruthy();
      }
    }
  }, 30_000);

  it('pulls deposit, Airwallex captured amount and status out of the evidence', () => {
    expect(
      parseEvidence('intent=SUCCEEDED intent-captured=12.00 captured=9.50 deposit=12.00 attempts=SETTLED(card:9.50)'),
    ).toEqual({ deposit: 12, gatewayCaptured: 9.5, gatewayStatus: 'SUCCEEDED' });
    expect(parseEvidence('gateway: intent=REQUIRES_PAYMENT_METHOD, no attempt took money deposit=30.00')).toEqual({
      deposit: 30,
      gatewayCaptured: null,
      gatewayStatus: 'REQUIRES_PAYMENT_METHOD',
    });
    expect(parseEvidence('gateway: intent not found (HTTP 404) deposit=none')).toEqual({
      deposit: null,
      gatewayCaptured: null,
      gatewayStatus: null,
    });
    expect(parseEvidence('intent=PENDING intent-captured=5.00 captured=unknown deposit=5.00 attempts=none')).toEqual({
      deposit: 5,
      gatewayCaptured: null,
      gatewayStatus: 'PENDING',
    });
    expect(parseEvidence('')).toEqual({ deposit: null, gatewayCaptured: null, gatewayStatus: null });
  });

  it('parses applied / skipped dispositions', () => {
    expect(rowOutcome('planned')).toEqual({ outcome: 'planned', skipReason: null });
    expect(rowOutcome('applied')).toEqual({ outcome: 'applied', skipReason: null });
    expect(rowOutcome('skipped: row moved')).toEqual({ outcome: 'skipped', skipReason: 'row moved' });
    expect(rowOutcome('skipped')).toEqual({ outcome: 'skipped', skipReason: null });
  });
});

describe('summarizePage (what the page renders)', () => {
  it('splits restorable rows from needs-a-human-look rows and totals S$', () => {
    const s = summarizePage(
      page({
        nextCursor: 'c2',
        repairs: [
          repair({ paymentId: 'a', newCaptured: 10.1 }),
          repair({ paymentId: 'b', newCaptured: 20.2 }),
          repair({
            paymentId: 'c',
            needsHumanLook: true,
            needsHumanLookReason: 'gateway_not_found',
            disposition: 'report-only',
            kind: 'gateway-not-found',
            intentId: 'int_c',
            evidence: 'gateway: intent not found (HTTP 404) deposit=5.00',
          }),
          repair({
            paymentId: 'd',
            kind: 'amount-mismatch',
            needsHumanLook: true,
            needsHumanLookReason: 'amount_mismatch',
            disposition: 'report-only',
            intentId: 'int_d',
            evidence: 'intent=SUCCEEDED intent-captured=12.00 captured=9.50 deposit=12.00 attempts=SETTLED(card:9.50)',
          }),
        ],
      }),
    );
    expect(s.restoreCount).toBe(2);
    expect(s.restoreTotal).toBe(30.3);
    expect(s.restore.map(r => r.paymentId)).toEqual(['a', 'b']);
    expect(s.restore[0]).toMatchObject({
      fromStatus: 'PENDING',
      toStatus: 'SUCCEEDED',
      amount: 10.1,
      intentId: 'int_1',
      outcome: 'planned',
    });
    expect(s.humanLook).toEqual([
      {
        paymentId: 'c',
        intentId: 'int_c',
        status: 'PENDING',
        reason: 'gateway_not_found',
        deposit: 5,
        gatewayCaptured: null,
        gatewayStatus: null,
        evidence: 'gateway: intent not found (HTTP 404) deposit=5.00',
      },
      {
        paymentId: 'd',
        intentId: 'int_d',
        status: 'PENDING',
        reason: 'amount_mismatch',
        // both figures, so the admin sees the mismatch
        deposit: 12,
        gatewayCaptured: 9.5,
        gatewayStatus: 'SUCCEEDED',
        evidence: 'intent=SUCCEEDED intent-captured=12.00 captured=9.50 deposit=12.00 attempts=SETTLED(card:9.50)',
      },
    ]);
    expect(s.hasNext).toBe(true);
    expect(s.appliedCount).toBe(0);
    expect(s.skippedCount).toBe(0);
  });

  it('reports applied and skipped counts after an apply', () => {
    const s = summarizePage(
      page({
        dryRun: false,
        applied: 1,
        repairs: [
          repair({ paymentId: 'a', disposition: 'applied' }),
          repair({ paymentId: 'b', disposition: 'skipped: status moved' }),
        ],
        skipped: [{ paymentId: 'b', intentId: 'int_b', reason: 'status moved' }],
      }),
    );
    expect(s.appliedCount).toBe(1);
    expect(s.skippedCount).toBe(1);
    expect(s.restore[1]).toMatchObject({ outcome: 'skipped', skipReason: 'status moved' });
    expect(s.hasNext).toBe(false);
  });

  it('handles an empty page', () => {
    const s = summarizePage(page());
    expect(s.restoreCount).toBe(0);
    expect(s.restoreTotal).toBe(0);
    expect(s.humanLook).toEqual([]);
  });
});

describe('requests', () => {
  it('dry run uses scope credited and page size 50', () => {
    expect(REPAIR_PAGE_SIZE).toBe(50);
    expect(dryRunReq(null)).toEqual({ scope: 'credited', dryRun: true, pageSize: 50 });
    expect(dryRunReq('c2')).toEqual({ scope: 'credited', dryRun: true, pageSize: 50, cursor: 'c2' });
  });

  it('apply echoes the dry run token, cursor and page size', () => {
    const req = applyReq({ cursor: 'c2', pageSize: 50, res: page({ confirmToken: 'tok-9' }), receivedAt: 0 });
    expect(req).toEqual({ scope: 'credited', dryRun: false, pageSize: 50, cursor: 'c2', confirm: 'tok-9' });
  });
});

describe('createRepairFlow', () => {
  it('loads the count', async () => {
    const z = fakeZinc(12);
    const flow = createRepairFlow(z.deps);
    await flow.loadCount();
    expect(get(flow).count).toBe(12);
  });

  it('Apply sends the confirm token, cursor and page size of the reviewed dry run', async () => {
    const z = fakeZinc();
    const flow = createRepairFlow(z.deps);

    // page 1, then page 2 via Next page
    const d1 = flow.checkDryRun();
    z.respond(ok(page({ confirmToken: 'tok-1', nextCursor: 'c2', repairs: [repair()] })));
    await d1;
    const n = flow.nextPage();
    expect(z.calls[1]).toEqual({ scope: 'credited', dryRun: true, pageSize: 50, cursor: 'c2' });
    z.respond(ok(page({ confirmToken: 'tok-2', repairs: [repair({ paymentId: 'x' })] })));
    await n;

    const a = flow.apply();
    expect(z.calls[2]).toEqual({ scope: 'credited', dryRun: false, pageSize: 50, cursor: 'c2', confirm: 'tok-2' });
    z.respond(ok(page({ dryRun: false, applied: 1, repairs: [repair({ paymentId: 'x', disposition: 'applied' })] })));
    await a;
    await flush();

    const s = get(flow);
    expect(s.applied?.applied).toBe(1);
    expect(s.canApply).toBe(false);
    // the count is refreshed after an apply
    expect(z.countCalls()).toBe(1);
  });

  it('first page apply omits the cursor', async () => {
    const z = fakeZinc();
    const flow = createRepairFlow(z.deps);
    const d = flow.checkDryRun();
    z.respond(ok(page({ confirmToken: 'tok-1', repairs: [repair()] })));
    await d;
    void flow.apply();
    expect(z.calls[1]).toEqual({ scope: 'credited', dryRun: false, pageSize: 50, confirm: 'tok-1' });
  });

  it('disables every button while a request is in flight and ignores extra clicks', async () => {
    const z = fakeZinc();
    const flow = createRepairFlow(z.deps);

    const d = flow.checkDryRun();
    expect(get(flow).busy).toBe('dryRun');
    expect(dryRunEnabled(get(flow))).toBe(false);
    void flow.checkDryRun(); // double click
    expect(z.calls).toHaveLength(1);
    z.respond(ok(page({ repairs: [repair()] })));
    await d;
    expect(dryRunEnabled(get(flow))).toBe(true);
    expect(applyEnabled(get(flow))).toBe(true);

    const a = flow.apply();
    expect(get(flow).busy).toBe('apply');
    expect(applyEnabled(get(flow))).toBe(false);
    expect(dryRunEnabled(get(flow))).toBe(false);
    void flow.apply(); // double click
    void flow.checkDryRun();
    expect(z.calls).toHaveLength(2);
    z.respond(ok(page({ dryRun: false, applied: 1 })));
    await a;
    // an applied page cannot be applied again
    expect(applyEnabled(get(flow))).toBe(false);
  });

  it('offers no Apply when nothing on the page can be restored', async () => {
    const z = fakeZinc();
    const flow = createRepairFlow(z.deps);
    const d = flow.checkDryRun();
    z.respond(ok(page({ repairs: [repair({ needsHumanLook: true, disposition: 'report-only' })] })));
    await d;
    expect(applyEnabled(get(flow))).toBe(false);
    await flow.apply();
    expect(z.calls).toHaveLength(1);
  });

  it('a dry run older than 30 minutes asks for a new dry run without calling zinc', async () => {
    const z = fakeZinc();
    const flow = createRepairFlow(z.deps);
    const d = flow.checkDryRun();
    z.respond(ok(page({ repairs: [repair()] })));
    await d;
    z.advance(CONFIRM_MAX_AGE_MS);
    await flow.apply();
    expect(z.calls).toHaveLength(1);
    expect(get(flow).error).toEqual({ kind: 'expired' });
    expect(applyEnabled(get(flow))).toBe(false);
  });

  it('a 409 from zinc shows the run-the-dry-run-again message and is not retried', async () => {
    const z = fakeZinc();
    const flow = createRepairFlow(z.deps);
    const d = flow.checkDryRun();
    z.respond(ok(page({ repairs: [repair()] })));
    await d;
    const a = flow.apply();
    z.respond(fail(problem(409, 'confirm token does not match')));
    await a;
    await flush();
    expect(z.calls).toHaveLength(2);
    expect(get(flow).error).toEqual({ kind: 'expired' });
    expect(applyEnabled(get(flow))).toBe(false);
    expect(dryRunEnabled(get(flow))).toBe(true);
  });

  it('other Apply errors surface the problem, lock Apply until a new Check, and are never retried', async () => {
    const z = fakeZinc();
    const flow = createRepairFlow(z.deps);
    const d = flow.checkDryRun();
    z.respond(ok(page({ repairs: [repair()] })));
    await d;
    const a = flow.apply();
    const p = problem(503, 'gateway down');
    z.respond(fail(p));
    await a;
    await flush();
    expect(z.calls).toHaveLength(2);
    expect(get(flow).error).toEqual({ kind: 'problem', action: 'apply', problem: p });
    expect(get(flow).busy).toBeNull();
    expect(applyEnabled(get(flow))).toBe(false);
    await flow.apply();
    expect(z.calls).toHaveLength(2);
    // a fresh Check unlocks Apply again
    const d2 = flow.checkDryRun();
    z.respond(ok(page({ confirmToken: 'tok-new', repairs: [repair()] })));
    await d2;
    expect(applyEnabled(get(flow))).toBe(true);
    expect(get(flow).error).toBeNull();
  });

  it('counts pages: a fresh Check is page 1, Next page counts up', async () => {
    const z = fakeZinc();
    const flow = createRepairFlow(z.deps);
    const d1 = flow.checkDryRun();
    z.respond(ok(page({ nextCursor: 'c2', repairs: [repair()] })));
    await d1;
    expect(get(flow).pageNumber).toBe(1);
    const d2 = flow.nextPage();
    z.respond(ok(page({ nextCursor: 'c3' })));
    await d2;
    expect(get(flow).pageNumber).toBe(2);
    const d3 = flow.checkDryRun();
    z.respond(ok(page()));
    await d3;
    expect(get(flow).pageNumber).toBe(1);
  });

  it('a failed dry run reports the problem', async () => {
    const z = fakeZinc();
    const flow = createRepairFlow(z.deps);
    const d = flow.checkDryRun();
    const p = problem(500);
    z.respond(fail(p));
    await d;
    expect(get(flow).error).toEqual({ kind: 'problem', action: 'dryRun', problem: p });
    expect(get(flow).dryRun).toBeNull();
  });

  it('Next page uses the cursor from the apply result', async () => {
    const z = fakeZinc();
    const flow = createRepairFlow(z.deps);
    const d = flow.checkDryRun();
    z.respond(ok(page({ nextCursor: 'c2', repairs: [repair()] })));
    await d;
    const a = flow.apply();
    z.respond(ok(page({ dryRun: false, applied: 1, nextCursor: 'c2' })));
    await a;
    expect(flow.nextCursor()).toBe('c2');
    void flow.nextPage();
    expect(z.calls[2]).toEqual({ scope: 'credited', dryRun: true, pageSize: 50, cursor: 'c2' });
  });

  it('after an Apply that says there are no more pages, Next page is not offered', async () => {
    const z = fakeZinc();
    const flow = createRepairFlow(z.deps);
    const d = flow.checkDryRun();
    z.respond(ok(page({ nextCursor: 'c2', repairs: [repair()] })));
    await d;
    expect(flow.nextCursor()).toBe('c2');
    const a = flow.apply();
    z.respond(ok(page({ dryRun: false, applied: 1, nextCursor: null })));
    await a;
    expect(flow.nextCursor()).toBeNull();
    await flow.nextPage();
    expect(z.calls).toHaveLength(2);
  });

  it('a slow earlier count response never overwrites a newer one', async () => {
    const answers: ((n: number) => void)[] = [];
    const flow = createRepairFlow({
      count: () => new Promise(res => answers.push(n => res(ok({ count: n })))),
      resync: async () => ok(page()),
      now: () => 0,
    });
    const first = flow.loadCount();
    const second = flow.loadCount();
    answers[1](3); // newer request (e.g. after Apply) answers first
    await second;
    answers[0](9); // stale answer arrives late
    await first;
    expect(get(flow).count).toBe(3);
    expect(get(flow).countLoading).toBe(false);
  });
});
