/**
 * One type scale for every wallet, withdraw, top-up, status and admin money screen: the AMOUNT is the hero
 * (big, bold), the label says what it is (small), anything else is meta (smaller, muted). Use these instead of
 * ad hoc sizes so the screens do not drift apart.
 */

/** a choice's amount: "S$45.00" on the Back to card / PayNow buttons, the admin withdrawal's amount */
export const CHOICE_AMOUNT = 'text-3xl font-bold leading-tight tracking-tight tabular-nums';
/** the amount of a selected or summary row: "S$45.00 available" on the amount screen */
export const ROW_AMOUNT = 'text-2xl font-bold leading-tight tracking-tight tabular-nums';
/** one line of a breakdown or list: each refund, each leg */
export const LINE_AMOUNT = 'text-lg font-bold leading-snug tabular-nums';
/** what an amount is: "Back to card", "Visa ending 4242" */
export const LABEL = 'text-sm font-medium';
/** the small print under a label: dates, fees, hints */
export const META = 'text-xs text-muted-foreground';
/** a card on these screens (the wallet header's radius) */
export const CARD = 'rounded-3xl';
/** a row or tile inside a card, and every button */
export const TILE = 'rounded-2xl';
