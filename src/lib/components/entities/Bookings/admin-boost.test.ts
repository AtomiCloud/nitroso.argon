import { describe, expect, it } from 'vitest';
import { overtakes } from './admin-boost';

describe('overtakes', () => {
  it('counts the standard bookings in front, not the boosts already there', () => {
    expect(overtakes({ position: 9, total: 12, priorityTotal: 2, normalTotal: 10 })).toBe(6);
  });
  it('is nobody for the first standard booking', () => {
    expect(overtakes({ position: 3, total: 12, priorityTotal: 2, normalTotal: 10 })).toBe(0);
    expect(overtakes({ position: 1, total: 1, priorityTotal: 0, normalTotal: 1 })).toBe(0);
  });
  it('is unknown when zinc does not say', () => {
    expect(overtakes(null)).toBeNull();
    expect(overtakes({ position: null, total: null, priorityTotal: null, normalTotal: null })).toBeNull();
    expect(overtakes({ position: 4, total: 6 })).toBeNull();
  });
});
