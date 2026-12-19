/**
 * Which view of a withdrawal the detail page renders.
 *
 * Customers always get the customer page. An admin gets the admin panel, except
 * on their OWN withdrawal, where `?view=customer` switches to the customer page
 * so the owner can see what a customer sees. Admins on someone else's
 * withdrawal never get the switch (nothing new for them).
 */
export const CUSTOMER_VIEW_PARAM = 'view';
export const CUSTOMER_VIEW_VALUE = 'customer';

export type WithdrawalViewMode = 'customer' | 'admin';

export function isOwnWithdrawal(
  withdrawalUserId: string | null | undefined,
  sessionUserId: string | null | undefined,
): boolean {
  return !!withdrawalUserId && !!sessionUserId && withdrawalUserId === sessionUserId;
}

export function withdrawalViewMode(opts: {
  isAdmin: boolean;
  own: boolean;
  viewParam: string | null | undefined;
}): WithdrawalViewMode {
  if (!opts.isAdmin) return 'customer';
  return opts.own && opts.viewParam === CUSTOMER_VIEW_VALUE ? 'customer' : 'admin';
}

/** The switch link is offered only to an admin looking at their own withdrawal. */
export function canSwitchToCustomerView(isAdmin: boolean, own: boolean): boolean {
  return isAdmin && own;
}
