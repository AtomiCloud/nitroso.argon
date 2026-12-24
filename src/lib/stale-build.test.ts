import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BeforeNavigate } from '@sveltejs/kit';
import { staleBuildGuard } from './stale-build';

const FORM = 'https://shop.test/bookings/purchase?date=13-01-2027';
const CONFIRMATION = 'https://shop.test/bookings/purchase/success?date=13-01-2027';
const missing = { reason: new TypeError(`Failed to fetch dynamically imported module: ${FORM}/x.js`) };

let loads: string[];
const cancel = vi.fn();
const move = (type = 'goto', willUnload = false) =>
  ({ type, willUnload, cancel, to: willUnload ? null : { url: new URL(CONFIRMATION) } }) as unknown as BeforeNavigate;

beforeEach(() => {
  loads = [];
  cancel.mockClear();
  const kept = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => kept.set(k, v),
  });
  vi.stubGlobal('location', {
    set href(v: string) {
      loads.push(v);
    },
    reload: () => loads.push('reload'),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a tab opened before a release', () => {
  it.each(['goto', 'link', 'form'])('stops the client-side %s and loads the destination instead', type => {
    expect(staleBuildGuard().leave(move(type), true)).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(loads).toEqual([CONFIRMATION]);
  });

  it('does not step Back/Forward back', () => {
    expect(staleBuildGuard().leave(move('popstate'), true)).toBe(true);
    expect(cancel).not.toHaveBeenCalled();
    expect(loads).toEqual([CONFIRMATION]);
  });

  it.each([true, false])('never reloads the page it is leaving (release noticed: %s)', updated => {
    const guard = staleBuildGuard();
    guard.leave(move(), updated);
    guard.leave(move('leave', true), updated);
    guard.onRejection(missing);
    expect(loads.length).toBeGreaterThan(0);
    expect(new Set(loads)).toEqual(new Set([CONFIRMATION]));
  });

  it('reloads in place, once, when it is not going anywhere', () => {
    const guard = staleBuildGuard();
    guard.leave(move(), false);
    guard.arrived();
    guard.onRejection(missing);
    guard.onRejection(missing);
    expect(loads).toEqual(['reload']);
  });
});

it('leaves a tab on the current release, and other errors, alone', () => {
  const guard = staleBuildGuard();
  expect(guard.leave(move(), false)).toBe(false);
  guard.onRejection({ reason: new Error('something else') });
  expect(cancel).not.toHaveBeenCalled();
  expect(loads).toEqual([]);
});
