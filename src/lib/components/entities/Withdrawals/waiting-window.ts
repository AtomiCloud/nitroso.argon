// Owner's arrival window: up to 15 days, depending on the bank.
// Last 90 days: 120 card refunds, approve → Airwallex SETTLED:
// 4.3d median, 8.2d p90, ~10d slowest. Banks add time before the credit appears.
// PayNow DISPATCHED 31–45 seconds after approval; stop suggesting an imminent
// arrival after 15 minutes. These are expectations, never settlement evidence.
export const CARD_REFUND_MAX_DAYS = 15;
export const PAYNOW_CALM_AFTER_MINUTES = 15;
export const DAY_MS = 86_400_000;
