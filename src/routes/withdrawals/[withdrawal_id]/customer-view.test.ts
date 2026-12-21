import { describe, it, expect } from 'vitest';
import { canSwitchToCustomerView, isOwnWithdrawal, withdrawalViewMode } from './customer-view';

describe('withdrawal detail: customer view for an admin on their own withdrawal', () => {
  it('a customer always sees the customer page, whatever the query says', () => {
    expect(withdrawalViewMode({ isAdmin: false, own: true, viewParam: null })).toBe('customer');
    expect(withdrawalViewMode({ isAdmin: false, own: false, viewParam: 'customer' })).toBe('customer');
  });

  it('an admin sees the admin panel by default, own withdrawal or not', () => {
    expect(withdrawalViewMode({ isAdmin: true, own: true, viewParam: null })).toBe('admin');
    expect(withdrawalViewMode({ isAdmin: true, own: false, viewParam: null })).toBe('admin');
  });

  it('?view=customer switches an admin to the customer page on their OWN withdrawal only', () => {
    expect(withdrawalViewMode({ isAdmin: true, own: true, viewParam: 'customer' })).toBe('customer');
    expect(withdrawalViewMode({ isAdmin: true, own: false, viewParam: 'customer' })).toBe('admin');
    expect(withdrawalViewMode({ isAdmin: true, own: true, viewParam: 'other' })).toBe('admin');
  });

  it('offers the switch only to an admin on their own withdrawal', () => {
    expect(canSwitchToCustomerView(true, true)).toBe(true);
    expect(canSwitchToCustomerView(true, false)).toBe(false);
    expect(canSwitchToCustomerView(false, true)).toBe(false);
  });

  it('own means the same non-empty user id', () => {
    expect(isOwnWithdrawal('u-1', 'u-1')).toBe(true);
    expect(isOwnWithdrawal('u-1', 'u-2')).toBe(false);
    expect(isOwnWithdrawal(undefined, undefined)).toBe(false);
    expect(isOwnWithdrawal('', '')).toBe(false);
  });
});
