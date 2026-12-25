import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import {
  READ_LIMIT_MS,
  TTL_MS,
  staffBuysForOther,
  applyLimits,
  applyRefusal,
  depositsEnabledOf,
  newBookingsEnabledOf,
  refreshServiceStatus,
  resetServiceStatus,
  serviceStatus,
} from './service-status';

const ok = (data: unknown) => ({ ok: true, status: 200, data });
const fail = (status: number) => ({ ok: false, status, json: async () => ({}), headers: new Headers() });

// `switches` is the new anonymous Service/switches read; by default it is missing (an older zinc), so the two
// older reads decide, exactly as before
function fakeApi(limits: () => unknown, availability: () => unknown, switches: () => unknown = () => fail(404)) {
  return {
    vServiceSwitchesList: vi.fn(async () => switches()),
    vPaymentLimitsList: vi.fn(async () => limits()),
    vBookingAvailabilityList: vi.fn(async () => availability()),
  };
}
const asApi = (a: ReturnType<typeof fakeApi>) => a as unknown as Parameters<typeof refreshServiceStatus>[0];

beforeEach(() => resetServiceStatus());

describe('service switches: reading the flags', () => {
  it('only an explicit false closes a switch; a missing, null or odd field means enabled', () => {
    expect(depositsEnabledOf({ depositsEnabled: false })).toBe(false);
    expect(depositsEnabledOf({ depositsEnabled: true })).toBe(true);
    expect(depositsEnabledOf({})).toBe(true); // older zinc: no such field
    expect(depositsEnabledOf({ depositsEnabled: null })).toBe(true);
    expect(depositsEnabledOf(undefined)).toBe(true);
    expect(depositsEnabledOf(null)).toBe(true);
    expect(newBookingsEnabledOf({ newBookingsEnabled: false })).toBe(false);
    expect(newBookingsEnabledOf({ newBookingsEnabled: true })).toBe(true);
    expect(newBookingsEnabledOf({})).toBe(true);
    expect(newBookingsEnabledOf(undefined)).toBe(true);
  });

  it('starts open, so nothing changes until zinc says otherwise', () => {
    expect(get(serviceStatus)).toEqual({ depositsEnabled: true, newBookingsEnabled: true });
  });
});

describe('refreshServiceStatus', () => {
  it('publishes both switches from the two zinc reads', async () => {
    const api = fakeApi(
      () => ok({ minDepositAmount: 5, currency: 'SGD', depositsEnabled: false }),
      () => ok({ newBookingsEnabled: false }),
    );
    const s = await refreshServiceStatus(asApi(api));
    expect(s).toEqual({ depositsEnabled: false, newBookingsEnabled: false });
    expect(get(serviceStatus)).toEqual(s);
  });

  it('closes only the switch that is off', async () => {
    const api = fakeApi(
      () => ok({ minDepositAmount: 5, currency: 'SGD', depositsEnabled: false }),
      () => ok({ newBookingsEnabled: true }),
    );
    expect(await refreshServiceStatus(asApi(api))).toEqual({ depositsEnabled: false, newBookingsEnabled: true });
  });

  it('an older zinc (no field, no availability endpoint) leaves everything enabled', async () => {
    const api = fakeApi(
      () => ok({ minDepositAmount: 5, currency: 'SGD' }),
      () => fail(404),
    );
    expect(await refreshServiceStatus(asApi(api))).toEqual({ depositsEnabled: true, newBookingsEnabled: true });
  });

  it('a failed read keeps what was known: it never locks the customer out and never reopens a closed switch', async () => {
    applyRefusal('deposits_disabled');
    const api = fakeApi(
      () => {
        throw new Error('network');
      },
      () => fail(500),
    );
    expect(await refreshServiceStatus(asApi(api))).toEqual({ depositsEnabled: false, newBookingsEnabled: true });
  });

  it('is cached for 10 seconds and runs one request at a time', async () => {
    let t = 1_000_000;
    const api = fakeApi(
      () => ok({ minDepositAmount: 5, currency: 'SGD' }),
      () => ok({ newBookingsEnabled: true }),
    );
    const [a, b] = await Promise.all([
      refreshServiceStatus(asApi(api), () => t),
      refreshServiceStatus(asApi(api), () => t),
    ]);
    expect(a).toEqual(b);
    expect(api.vPaymentLimitsList).toHaveBeenCalledTimes(1);
    t += 9_000;
    await refreshServiceStatus(asApi(api), () => t);
    expect(api.vPaymentLimitsList).toHaveBeenCalledTimes(1);
    t += 2_000;
    await refreshServiceStatus(asApi(api), () => t);
    expect(api.vPaymentLimitsList).toHaveBeenCalledTimes(2);
    expect(api.vBookingAvailabilityList).toHaveBeenCalledTimes(2);
  });
});

describe('Service/switches (one anonymous read)', () => {
  const never = () => {
    throw new Error('the older reads must not run when Service/switches answered');
  };

  it('publishes both switches from the one read and does not touch the older reads', async () => {
    const api = fakeApi(never, never, () => ok({ depositsEnabled: false, newBookingsEnabled: true }));
    expect(await refreshServiceStatus(asApi(api))).toEqual({ depositsEnabled: false, newBookingsEnabled: true });
    expect(api.vPaymentLimitsList).not.toHaveBeenCalled();
    expect(api.vBookingAvailabilityList).not.toHaveBeenCalled();
  });

  it('a missing field in the answer means enabled', async () => {
    const api = fakeApi(never, never, () => ok({ newBookingsEnabled: false }));
    expect(await refreshServiceStatus(asApi(api))).toEqual({ depositsEnabled: true, newBookingsEnabled: false });
  });

  it('falls back to the older reads when the route is missing (404), and to open when those fail too', async () => {
    const old = fakeApi(
      () => ok({ minDepositAmount: 5, currency: 'SGD', depositsEnabled: false }),
      () => ok({ newBookingsEnabled: false }),
      () => fail(404),
    );
    expect(await refreshServiceStatus(asApi(old))).toEqual({ depositsEnabled: false, newBookingsEnabled: false });
    resetServiceStatus();
    const down = fakeApi(
      () => fail(500),
      () => fail(500),
      () => {
        throw new Error('network');
      },
    );
    expect(await refreshServiceStatus(asApi(down))).toEqual({ depositsEnabled: true, newBookingsEnabled: true });
  });

  it('resuming: a later read reopens a switch that was closed', async () => {
    let t = 1_000_000;
    let deposits = false;
    const api = fakeApi(never, never, () => ok({ depositsEnabled: deposits, newBookingsEnabled: true }));
    expect((await refreshServiceStatus(asApi(api), () => t)).depositsEnabled).toBe(false);
    deposits = true;
    t += 11_000;
    expect((await refreshServiceStatus(asApi(api), () => t)).depositsEnabled).toBe(true);
  });

  it('a refusal closes the switch at once, even inside the 10 s cache, and beats a read that started before it', async () => {
    let release!: () => void;
    const gate = new Promise<void>(r => (release = r));
    const api = fakeApi(never, never, async () => {
      await gate;
      return ok({ depositsEnabled: true, newBookingsEnabled: true });
    });
    const pending = refreshServiceStatus(asApi(api));
    applyRefusal('deposits_disabled');
    release();
    expect(await pending).toEqual({ depositsEnabled: false, newBookingsEnabled: true });
    expect(get(serviceStatus).depositsEnabled).toBe(false);
    // still inside the cache: the stored answer is the refusal, not the older "open"
    expect((await refreshServiceStatus(asApi(api), () => Date.now())).depositsEnabled).toBe(false);
  });
});

describe('closing a switch from what the screens already learn', () => {
  it('the top-up sheet limits read closes deposits (and reopens them when zinc says so)', () => {
    applyLimits({ depositsEnabled: false });
    expect(get(serviceStatus).depositsEnabled).toBe(false);
    applyLimits({ depositsEnabled: true });
    expect(get(serviceStatus).depositsEnabled).toBe(true);
    applyLimits({});
    expect(get(serviceStatus).depositsEnabled).toBe(true);
  });

  it('a refused create (409 deposits_disabled / bookings_disabled) closes that switch at once', () => {
    applyRefusal('deposits_disabled');
    expect(get(serviceStatus)).toEqual({ depositsEnabled: false, newBookingsEnabled: true });
    applyRefusal('bookings_disabled');
    expect(get(serviceStatus)).toEqual({ depositsEnabled: false, newBookingsEnabled: false });
  });

  it('any other problem code changes nothing', () => {
    applyRefusal('rate_limited');
    applyRefusal(null);
    applyRefusal(undefined);
    expect(get(serviceStatus)).toEqual({ depositsEnabled: true, newBookingsEnabled: true });
  });
});

describe('a refusal wins over an older status read', () => {
  it('a read that started before a refusal cannot reopen the switch the refusal closed', async () => {
    let release!: () => void;
    const gate = new Promise<void>(r => (release = r));
    const api = {
      vPaymentLimitsList: vi.fn(async () => {
        await gate;
        return ok({ minDepositAmount: 5, currency: 'SGD', depositsEnabled: true });
      }),
      vBookingAvailabilityList: vi.fn(async () => {
        await gate;
        return ok({ newBookingsEnabled: true });
      }),
    };
    const pending = refreshServiceStatus(asApi(api as unknown as ReturnType<typeof fakeApi>));
    applyRefusal('deposits_disabled'); // the 409 lands while the read is still in flight
    release();
    const s = await pending;
    expect(s).toEqual({ depositsEnabled: false, newBookingsEnabled: true });
    expect(get(serviceStatus).depositsEnabled).toBe(false);
  });

  it('a read that starts after the refusal decides again (zinc may have reopened the switch)', async () => {
    applyRefusal('bookings_disabled');
    const api = fakeApi(
      () => ok({ minDepositAmount: 5, currency: 'SGD' }),
      () => ok({ newBookingsEnabled: true }),
    );
    expect((await refreshServiceStatus(asApi(api))).newBookingsEnabled).toBe(true);
  });
});

describe('the fallback to the older reads (signed-in calls) is careful', () => {
  const never = () => {
    throw new Error('this read must not run');
  };
  const older = () =>
    fakeApi(
      () => ok({ minDepositAmount: 5, currency: 'SGD', depositsEnabled: false }),
      () => ok({ newBookingsEnabled: false }),
      () => fail(404),
    );

  it('a failed Service/switches that is NOT a 404 (500, network) keeps what was known and makes no signed-in read', async () => {
    applyRefusal('deposits_disabled');
    for (const failing of [
      () => fail(500),
      () => fail(503),
      () => {
        throw new Error('network');
      },
      () => ok(null),
    ]) {
      resetServiceStatus();
      applyRefusal('deposits_disabled');
      const api = fakeApi(never, never, failing);
      expect(await refreshServiceStatus(asApi(api))).toEqual({ depositsEnabled: false, newBookingsEnabled: true });
      expect(api.vPaymentLimitsList).not.toHaveBeenCalled();
      expect(api.vBookingAvailabilityList).not.toHaveBeenCalled();
    }
  });

  it('a 404 thrown by the client (it throws the failed response) also counts as "no such route"', async () => {
    const api = older();
    api.vServiceSwitchesList = vi.fn(async (): Promise<unknown> => {
      throw { ok: false, status: 404, error: { status: 404 }, data: null };
    });
    expect(await refreshServiceStatus(asApi(api))).toEqual({ depositsEnabled: false, newBookingsEnabled: false });
  });

  it('with a 404 but no usable sign-in the older reads are not made (an expired token would run signIn)', async () => {
    const api = older();
    const s = await refreshServiceStatus(asApi(api), Date.now, () => false);
    expect(s).toEqual({ depositsEnabled: true, newBookingsEnabled: true });
    expect(api.vPaymentLimitsList).not.toHaveBeenCalled();
    expect(api.vBookingAvailabilityList).not.toHaveBeenCalled();
  });

  it('with a 404 and a usable sign-in the older reads decide', async () => {
    const api = older();
    expect(await refreshServiceStatus(asApi(api), Date.now, () => true)).toEqual({
      depositsEnabled: false,
      newBookingsEnabled: false,
    });
  });

  it('Service/switches itself is read without a sign-in check', async () => {
    const api = fakeApi(never, never, () => ok({ depositsEnabled: true, newBookingsEnabled: true }));
    await refreshServiceStatus(asApi(api), Date.now, () => false);
    expect(api.vServiceSwitchesList).toHaveBeenCalledTimes(1);
  });
});

describe('the read time limit and the cache age', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('a read that never answers is given up after the limit, keeps what was known, and does not block the next read', async () => {
    vi.useFakeTimers();
    applyRefusal('bookings_disabled');
    const silent = fakeApi(
      () => fail(500),
      () => fail(500),
      () => new Promise(() => {}),
    );
    const pending = refreshServiceStatus(asApi(silent));
    await vi.advanceTimersByTimeAsync(READ_LIMIT_MS + 1);
    expect(await pending).toEqual({ depositsEnabled: true, newBookingsEnabled: false });
    // nothing stays in flight: once the cache window is over, the next read goes out and decides
    await vi.advanceTimersByTimeAsync(TTL_MS);
    const good = fakeApi(
      () => fail(500),
      () => fail(500),
      () => ok({ depositsEnabled: true, newBookingsEnabled: true }),
    );
    await refreshServiceStatus(asApi(good));
    expect(good.vServiceSwitchesList).toHaveBeenCalledTimes(1);
  });

  it('the 10 s age counts from the START of a read, so a 10 s timer reads every 10 s even when a read takes 3 s', async () => {
    let t = 1_000_000;
    const api = fakeApi(
      () => fail(404),
      () => fail(404),
      async () => {
        t += 3_000; // the answer takes 3 s
        return ok({ depositsEnabled: true, newBookingsEnabled: true });
      },
    );
    await refreshServiceStatus(asApi(api), () => t);
    expect(api.vServiceSwitchesList).toHaveBeenCalledTimes(1);
    t = 1_000_000 + 10_000; // the next tick, 10 s after the START of the first read
    await refreshServiceStatus(asApi(api), () => t);
    expect(api.vServiceSwitchesList).toHaveBeenCalledTimes(2);
  });
});

describe('staff buying for someone else while new bookings are paused', () => {
  it('only an admin, with a target user who is not themselves', () => {
    expect(staffBuysForOther(true, 'staff-1', 'customer-1')).toBe(true);
    expect(staffBuysForOther(true, 'staff-1', 'staff-1')).toBe(false); // for themselves: the notice
    expect(staffBuysForOther(true, 'staff-1', null)).toBe(false); // no target: their own booking
    expect(staffBuysForOther(true, 'staff-1', '')).toBe(false);
    expect(staffBuysForOther(false, 'cust-1', 'customer-2')).toBe(false); // a customer: the notice
    expect(staffBuysForOther(false, 'cust-1', 'cust-1')).toBe(false);
  });
});
