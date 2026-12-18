import { describe, expect, it } from 'vitest';
import { get } from 'svelte/store';
import type { ResyncPaymentsReq, ResyncPaymentsRes, ResyncRepairRes } from '$lib/api/core/data-contracts';
import type { ProblemDetails } from '../../../../errors/problem_details';
import {
  CONFIRM_MAX_AGE_MS,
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
  evidence: 'attempt SETTLED',
  verified: true,
  disposition: 'planned',
  needsHumanLook: false,
  needsHumanLookReason: null,
  createdAt: '2026-12-01T03:04:05Z',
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

  it('keeps known reasons and derives one when missing', () => {
    expect(humanLookReason(repair({ needsHumanLookReason: 'gateway_not_found' }))).toBe('gateway_not_found');
    expect(humanLookReason(repair({ needsHumanLookReason: 'amount_mismatch' }))).toBe('amount_mismatch');
    expect(humanLookReason(repair({ needsHumanLookReason: 'unverified' }))).toBe('unverified');
    expect(humanLookReason(repair({ needsHumanLookReason: null, kind: 'amount-mismatch' }))).toBe('amount_mismatch');
    expect(humanLookReason(repair({ needsHumanLookReason: null, verified: false }))).toBe('unverified');
    expect(humanLookReason(repair({ needsHumanLookReason: 'weird' }))).toBe('other');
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
          repair({ paymentId: 'b', newCaptured: 20.2, createdAt: null }),
          repair({
            paymentId: 'c',
            needsHumanLook: true,
            needsHumanLookReason: 'gateway_not_found',
            disposition: 'report-only',
            newCaptured: 0,
            oldCaptured: 5,
          }),
          repair({
            paymentId: 'd',
            kind: 'amount-mismatch',
            needsHumanLook: true,
            needsHumanLookReason: 'amount_mismatch',
            disposition: 'report-only',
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
      createdAt: '2026-12-01T03:04:05Z',
      outcome: 'planned',
    });
    expect(s.restore[1].createdAt).toBeNull();
    expect(s.humanLook).toEqual([
      { paymentId: 'c', createdAt: '2026-12-01T03:04:05Z', amount: 5, status: 'PENDING', reason: 'gateway_not_found' },
      { paymentId: 'd', createdAt: '2026-12-01T03:04:05Z', amount: 10.5, status: 'PENDING', reason: 'amount_mismatch' },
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
  it('dry run uses scope credited and page size 200', () => {
    expect(dryRunReq(null)).toEqual({ scope: 'credited', dryRun: true, pageSize: 200 });
    expect(dryRunReq('c2')).toEqual({ scope: 'credited', dryRun: true, pageSize: 200, cursor: 'c2' });
  });

  it('apply echoes the dry run token, cursor and page size', () => {
    const req = applyReq({ cursor: 'c2', pageSize: 200, res: page({ confirmToken: 'tok-9' }), receivedAt: 0 });
    expect(req).toEqual({ scope: 'credited', dryRun: false, pageSize: 200, cursor: 'c2', confirm: 'tok-9' });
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
    expect(z.calls[1]).toEqual({ scope: 'credited', dryRun: true, pageSize: 200, cursor: 'c2' });
    z.respond(ok(page({ confirmToken: 'tok-2', repairs: [repair({ paymentId: 'x' })] })));
    await n;

    const a = flow.apply();
    expect(z.calls[2]).toEqual({ scope: 'credited', dryRun: false, pageSize: 200, cursor: 'c2', confirm: 'tok-2' });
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
    expect(z.calls[1]).toEqual({ scope: 'credited', dryRun: false, pageSize: 200, confirm: 'tok-1' });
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

  it('other errors surface the problem and are never retried automatically', async () => {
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
    expect(z.calls[2]).toEqual({ scope: 'credited', dryRun: true, pageSize: 200, cursor: 'c2' });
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
