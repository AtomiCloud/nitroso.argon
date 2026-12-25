/* eslint-disable */
/* tslint:disable */
/*
 * ---------------------------------------------------------------
 * ## THIS FILE WAS GENERATED VIA SWAGGER-TYPESCRIPT-API        ##
 * ##                                                           ##
 * ## AUTHOR: acacode                                           ##
 * ## SOURCE: https://github.com/acacode/swagger-typescript-api ##
 * ---------------------------------------------------------------
 */

export interface AirwallexEvent {
  id?: string | null;
  name?: string | null;
  account_id?: string | null;
  accountId?: string | null;
  data: AirwallexEventData;
  created_at?: string | null;
  createdAt?: string | null;
  sourceId?: string | null;
}

export interface AirwallexEventData {
  object: AirwallexEventDataObject;
}

export interface AirwallexEventDataObject {
  /** @format double */
  amount: number;
  /** @format double */
  base_amount: number;
  base_currency?: string | null;
  /** @format double */
  captured_amount: number;
  created_at?: string | null;
  currency?: string | null;
  descriptor?: string | null;
  id?: string | null;
  /** @format uuid */
  merchant_order_id: string;
  /** @format uuid */
  request_id: string;
  status?: string | null;
  updated_at?: string | null;
}

export interface AnnouncementBroadcastRes {
  /** @format int32 */
  sent: number;
  /** @format int32 */
  failed: number;
  failedUserIds?: string[] | null;
}

export interface AnnouncementSendRes {
  userId?: string | null;
  email?: string | null;
}

export interface AnnounceFeeReq {
  type: string;
  /** @format uuid */
  changeId?: string | null;
  reasoning?: string | null;
}

export interface BookingCountRes {
  date?: string | null;
  time?: string | null;
  direction?: string | null;
  /** @format int32 */
  ticketsNeeded: number;
  /**
   * HAND-ADDED (zinc PR #39): queue split — ticketsNeeded = priority +
   * normal. Optional only during the old-Zinc rollout window; fall back to
   * ticketsNeeded when absent.
   * @format int32
   */
  priority?: number;
  /**
   * HAND-ADDED (zinc PR #39): see priority.
   * @format int32
   */
  normal?: number;
}

export interface BookingPassengerReq {
  fullName?: string | null;
  gender?: string | null;
  passportExpiry?: string | null;
  passportNumber?: string | null;
}

export interface BookingPassengerRes {
  fullName?: string | null;
  gender?: string | null;
  passportExpiry?: string | null;
  passportNumber?: string | null;
}

export interface BookingPrincipalRes {
  /** @format uuid */
  id: string;
  userId?: string | null;
  date?: string | null;
  time?: string | null;
  direction?: string | null;
  passenger: BookingPassengerRes;
  /** @format date-time */
  createdAt: string;
  /** @format date-time */
  completedAt?: string | null;
  ticketLink?: string | null;
  ticketNo?: string | null;
  bookingNo?: string | null;
  status?: string | null;
  priority: boolean;
  /** @format int32 */
  recoveryRetries?: number | null;
  /** @format date-time */
  firstRecoveringAt?: string | null;
  /** @format date-time */
  paymentStartedAt?: string | null;
}

export interface BookingTicketAfterRefundRes {
  /** @format uuid */
  bookingId: string;
  date: string;
  time: string;
  direction: string;
  status: string;
  ktmbBookingNo?: string | null;
  ktmbTicketNo?: string | null;
  /** @format date-time */
  checkedAt: string;
}

export interface CancelOverrideReq {
  reason: string;
}

export interface BookingKtmbCheckRes {
  /** @format uuid */
  id: string;
  bookingId: string;
  status: string;
  /** @format date-time */
  requestedAt: string;
  requestedBy?: string | null;
  /** @format date-time */
  checkedAt?: string | null;
  ktmbBookingNo?: string | null;
  ktmbTicketNo?: string | null;
  claimedByBookingId?: string | null;
  claimedBySelf: boolean;
  error?: string | null;
}

export interface BookingQueueRes {
  status?: string | null;
  /** @format int32 */
  position?: number | null;
  /** @format int32 */
  total?: number | null;
  /** @format int32 */
  priorityTotal?: number | null;
  /** @format int32 */
  normalTotal?: number | null;
}

export interface BookingRes {
  principal: BookingPrincipalRes;
  user: UserPrincipalRes;
}

export interface BookingSearchCountRes {
  /** @format int32 */
  total: number;
}

export interface BookingStatRes {
  dayOfWeek?: string | null;
  time?: string | null;
  direction?: string | null;
  bucket?: string | null;
  priority: boolean;
  demandBucket?: string | null;
  deliveryBucket?: string | null;
  /** @format int32 */
  total: number;
  /** @format int32 */
  completed: number;
  /** @format int32 */
  refunded: number;
  /** @format int32 */
  cancelled: number;
  /** @format int32 */
  terminated: number;
  /** @format int32 */
  other: number;
}

export interface CancelWithdrawalReq {
  note?: string | null;
}

export interface CostPrincipalRes {
  /** @format uuid */
  id: string;
  /** @format date-time */
  createdAt: string;
  /** @format double */
  cost: number;
}

export interface CostPolicyReq {
  name?: string | null;
  enabled: boolean;
  matchDate?: string | null;
  matchTime?: string | null;
  matchDayOfWeek?: string | null;
  matchDirection?: string | null;
  /** @format int32 */
  leadTimeUnderHours?: number | null;
  /** @format double */
  amount: number;
  isPercentage: boolean;
  /** @format date-time */
  effectiveAt?: string | null;
  /** @format date-time */
  expiresAt?: string | null;
}

export interface CostPolicyPrincipalRes {
  /** @format uuid */
  id: string;
  /** @format date-time */
  createdAt: string;
  name?: string | null;
  enabled: boolean;
  matchDate?: string | null;
  matchTime?: string | null;
  matchDayOfWeek?: string | null;
  matchDirection?: string | null;
  /** @format int32 */
  leadTimeUnderHours?: number | null;
  /** @format double */
  amount: number;
  isPercentage: boolean;
  /** @format date-time */
  effectiveAt?: string | null;
  /** @format date-time */
  expiresAt?: string | null;
}

export interface CostPolicyLineRes {
  name?: string | null;
  /** @format double */
  delta: number;
}

export interface CostSummaryRes {
  /** @format double */
  baseCost: number;
  policyLines?: CostPolicyLineRes[] | null;
  /** @format double */
  subtotal: number;
  discounts?: DiscountRecordRes[] | null;
  /** @format double */
  final: number;
  /** Exact decimal token. Optional only during the old-Zinc rollout window. */
  quote?: string | null;
}

export interface CostSlotSummaryRes {
  time?: string | null;
  /** @format double */
  baseCost: number;
  policyLines?: CostPolicyLineRes[] | null;
  /** @format double */
  subtotal: number;
  discounts?: DiscountRecordRes[] | null;
  /** @format double */
  final: number;
  /** Exact decimal token. Optional only during the old-Zinc rollout window. */
  quote?: string | null;
}

export interface PriorityEligibilityRes {
  eligible: boolean;
  /**
   * HAND-ADDED (zinc PR #43): null when a percent fee cannot be computed
   * without a booking in scope; always concrete on the booking-scoped
   * endpoint when eligible.
   * @format double
   */
  fee?: number | null;
  /**
   * HAND-ADDED (zinc PR #37): the calling user boosts FREE (fee is 0 when
   * true). Optional only during the old-Zinc rollout window — treat a
   * missing value as false.
   */
  free?: boolean;
  /**
   * HAND-ADDED (zinc PR #42): only when the matched rule caps the timeslot;
   * null/missing otherwise.
   * @format int32
   */
  slotCap?: number | null;
  /** HAND-ADDED (zinc PR #42): remaining priority slots in the timeslot. @format int32 */
  slotsLeft?: number | null;
  /** HAND-ADDED (zinc PR #43): the rule that decided, for admin debugging */
  policyName?: string | null;
}

/**
 * HAND-ADDED (zinc PR #43): one rule of THE unified priority system — who
 * (target), when (SGT window and/or hours-to-departure [min, max)), allow or
 * deny, fee (Flat SGD or Percent of the booking's ticket; 0 = free) and an
 * optional per-timeslot slot cap. First matching rule decides; no match =
 * deny.
 */
export interface PriorityPolicyRes {
  name: string;
  allow: boolean;
  target?: DiscountTargetRes | null;
  windowStartSgt?: string | null;
  windowEndSgt?: string | null;
  /** @format double */
  minHoursToDeparture?: number | null;
  /** @format double */
  maxHoursToDeparture?: number | null;
  /** "Flat" | "Percent" */
  feeKind: string;
  /** @format double */
  feeValue: number;
  /** @format int32 */
  slotCap?: number | null;
}

/** HAND-ADDED (zinc PR #43): request twin of PriorityPolicyRes */
export interface PriorityPolicyReq {
  name: string;
  allow: boolean;
  target?: DiscountTargetReq | null;
  windowStartSgt?: string | null;
  windowEndSgt?: string | null;
  /** @format double */
  minHoursToDeparture?: number | null;
  /** @format double */
  maxHoursToDeparture?: number | null;
  /** "Flat" | "Percent" */
  feeKind?: string;
  /** @format double */
  feeValue?: number;
  /** @format int32 */
  slotCap?: number | null;
}

/**
 * HAND-ADDED (zinc PR #43): the unified priority settings — ONE ordered
 * policy list, nothing else. Legacy rows are synthesized into equivalent
 * rules server-side, so this shape is all the frontend ever sees.
 */
export interface PrioritySettingsRes {
  policies: PriorityPolicyRes[];
}

/** HAND-ADDED (zinc PR #43): request twin of PrioritySettingsRes */
export interface SetPrioritySettingsReq {
  policies: PriorityPolicyReq[];
}

/**
 * HAND-ADDED (zinc PR #37). One sales-analysis row: completed bookings
 * OWNER-ONLY MONEY (!A174): every money figure on the analysis response (and BookingBoostRes.fee)
 * is null for a plain admin — hidden, never zero. Render nothing, not 0.
 *
 * bucketed by the SGT calendar date of completion (dd-MM-yyyy), direction
 * and departure time; grossRevenue = the booking cost collected at
 * completion.
 */
export interface BookingAnalysisRowRes {
  date: string;
  direction: string;
  time: string;
  /** @format int32 */
  ticketsCompleted: number;
  /** @format double */
  grossRevenue: number | null;
  /**
   * HAND-ADDED (zinc PR #39): admin-configured effective-dated KTMB ticket
   * cost attributed to the row (0 when never configured). Optional only
   * during the old-Zinc rollout window — treat a missing value as 0.
   * @format double
   */
  ktmbCost?: number | null;
}

/** HAND-ADDED (zinc PR #37). Deposits captured in the range. */
export interface DepositSummaryRes {
  /** @format int32 */
  count: number;
  /** @format double */
  captured: number | null;
}

/**
 * HAND-ADDED (zinc PR #37). BunnyBooker's internal fees over the range.
 * Priority is NET (charges minus refunds); termination = collected cost of
 * terminated bookings minus what was refunded.
 */
export interface InternalFeesRes {
  /** @format double */
  deposit: number | null;
  /** @format double */
  withdrawal: number | null;
  /** @format double */
  priority: number | null;
  /** @format double */
  termination: number | null;
}

/**
 * HAND-ADDED (zinc PR #39). Gateway-fee sync coverage over the range's
 * captured intents — fees post with delay, so paymentsWithFee <
 * paymentsTotal means "sync again later".
 */
export interface GatewayFeeCoverageRes {
  /** @format int32 */
  paymentsWithFee: number;
  /** @format int32 */
  paymentsTotal: number;
}

/**
 * HAND-ADDED (zinc PR #39). Airwallex's own fees: payments = fees on
 * captured intents (money in), payouts = fees on transfers + card refunds
 * (money out).
 */
export interface GatewayFeesRes {
  /** @format double */
  payments: number | null;
  /** @format double */
  payouts: number | null;
  coverage: GatewayFeeCoverageRes;
}

/** HAND-ADDED (zinc PR #39). Per-direction slice of the completed rows. */
export interface DirectionBreakdownRes {
  direction: string;
  /** @format int32 */
  tickets: number;
  /** @format double */
  gross: number | null;
  /** @format double */
  ktmbCost: number | null;
}

/**
 * HAND-ADDED (zinc PR #39). One SGT calendar month ("MM-yyyy").
 * net = gross − ktmbCost − gatewayPaymentFees − gatewayPayoutFees.
 * internalFees (deposit + withdrawal + net priority) is BunnyBooker's own
 * fee revenue that month — context only, never subtracted.
 */
export interface MonthlyAnalysisRes {
  month: string;
  /** @format double */
  gross: number | null;
  /** @format double */
  ktmbCost: number | null;
  /** @format double */
  gatewayPaymentFees: number | null;
  /** @format double */
  gatewayPayoutFees: number | null;
  /** @format double */
  internalFees: number | null;
  /** @format double */
  net: number | null;
  byDirection: DirectionBreakdownRes[];
}

/**
 * HAND-ADDED (zinc PR #39). One pricing component's aggregate:
 * kind = "policy" (signed delta) | "discount" (negative) | "priorityFee"
 * (positive) — ranks which components make or lose money over the range.
 */
export interface PriceComponentRes {
  kind: string;
  name: string;
  /** @format int32 */
  timesApplied: number;
  /** @format double */
  totalDelta: number | null;
}

/**
 * HAND-ADDED (zinc PR #39). Breakdown persistence started with the release
 * that added it — completed bookings without a stored breakdown are excluded
 * from components.
 */
export interface ComponentsCoverageRes {
  /** @format int32 */
  withBreakdown: number;
  /** @format int32 */
  total: number;
}

/**
 * HAND-ADDED (zinc ktmb actual cost). Actual-KTMB-cost coverage over the
 * range: withActual = completed tickets whose KTMB cost came from the actual
 * recorded amount (converted via the effective MYR→SGD FX rate); total =
 * completed tickets counted for KTMB cost. The rest fell back to the
 * per-direction estimate.
 */
export interface KtmbActualCoverageRes {
  /** @format int32 */
  withActual: number;
  /** @format int32 */
  total: number;
}

/**
 * HAND-ADDED (zinc PR #37, EXTENDED by PR #39 with totalKtmbCost,
 * gatewayFees and byDirection). Range totals for the analysis page.
 * The PR #39 fields are optional only during the old-Zinc rollout window.
 */
export interface BookingAnalysisSummaryRes {
  /** @format int32 */
  totalTickets: number;
  /** @format double */
  totalGross: number | null;
  /** @format double */
  totalKtmbCost?: number | null;
  deposits: DepositSummaryRes;
  internalFees: InternalFeesRes;
  gatewayFees?: GatewayFeesRes;
  byDirection?: DirectionBreakdownRes[];
  /**
   * HAND-ADDED (zinc ktmb actual cost). Absent on older zinc that predates
   * actual-cost recording — the UI hides the coverage line when omitted.
   */
  ktmbActualCoverage?: KtmbActualCoverageRes;
}

/**
 * HAND-ADDED (zinc PR #37, EXTENDED by PR #39 with monthly, components and
 * componentsCoverage). GET Booking/analysis response. The PR #39 fields are
 * optional only during the old-Zinc rollout window.
 */
export interface BookingAnalysisRes {
  rows: BookingAnalysisRowRes[];
  summary: BookingAnalysisSummaryRes;
  monthly?: MonthlyAnalysisRes[];
  components?: PriceComponentRes[];
  componentsCoverage?: ComponentsCoverageRes;
}

/**
 * HAND-ADDED (zinc PR #39). One boost-ledger row: fee null = the boost was
 * free; boostedAt falls back to the booking's createdAt for boosts predating
 * the PrioritizedAt stamp; grantedBy = the admin's userId when an admin
 * boosted someone else's booking (null before that release and for
 * self-boosts).
 */
export interface BookingBoostRes {
  /** @format uuid */
  bookingId: string;
  userId: string;
  userIdentity: string;
  date: string;
  time: string;
  direction: string;
  /** @format double */
  fee?: number | null;
  free: boolean;
  /** @format date-time */
  boostedAt: string;
  grantedBy?: string | null;
}

/** HAND-ADDED (zinc PR #39). GET Booking/analysis/boosts response. */
export interface BookingBoostPageRes {
  /** @format int32 */
  total: number;
  items: BookingBoostRes[];
}

/**
 * HAND-ADDED (zinc travel-date analysis) pending swagger regeneration — one
 * (travel-date, direction, 6h bucket) row counting how many tickets were
 * SECURED for that travel date in that quarter of the day. Only non-empty
 * buckets are returned; missing buckets in the UI mean 0. date is dd-MM-yyyy
 * (zinc's API date format), direction is WToJ or JToW, quarterStartHour is 0,
 * 6, 12 or 18.
 */
export interface TravelAnalysisBucketRes {
  date: string;
  direction: string;
  /** @format int32 */
  quarterStartHour: number;
  /** @format int32 */
  tickets: number;
}

/**
 * HAND-ADDED (zinc profit-by-travel-day) pending swagger regeneration —
 * one (travel-date, 6h quarter-of-day) bucket of completed bookings on
 * this admin's P&L view (revenue − ktmb cost; both directions merged,
 * only the SGT travel date matters). date is dd-MM-yyyy (zinc's API
 * date format), quarterStartHour is 0, 6, 12 or 18. Only non-empty
 * buckets are returned; the UI zero-fills the rest. withActualCost < tickets
 * means some bookings in the bucket still lack an actual KTMB cost and
 * the cost number is partial.
 */
export interface BookingAnalysisProfitBucketRes {
  date: string;
  /** @format int32 */
  quarterStartHour: number;
  /** @format int32 */
  tickets: number;
  /** @format double */
  revenue: number;
  /** @format double */
  cost: number;
  /** @format int32 */
  withActualCost: number;
}

/**
 * HAND-ADDED (zinc P&L tab) pending swagger regeneration — one month of the
 * P&L rollup returned by GET Booking/analysis/pnl. Sorted ascending by month
 * (zinc guarantees the order). month is zinc's MM-yyyy wire format. Only
 * months with activity are returned; the UI zero-fills the gaps across the
 * picked range. gatewayFees may be 0 while the Airwallex fee backfill is
 * still running.
 */
export interface BookingAnalysisPnlRowRes {
  /** @format string */
  month: string;
  /** @format double */
  deposits: number;
  /** @format int32 */
  withdrawalCount: number;
  /** @format double */
  withdrawalTotal: number;
  /** @format double */
  withdrawalFeeIncome: number;
  /** @format double */
  gatewayFees: number;
  /** @format double */
  ticketRevenue: number;
  /** @format double */
  ktmbCost: number;
}

/**
 * HAND-ADDED (zinc terminal P&L, 1.62.x) pending swagger regeneration —
 * the completed-bookings leg of one terminal P&L month: bookings whose
 * money reached the "completed" terminal state, the SGD collected for them
 * and the KTMB cost of delivering them.
 * withActual counts bookings carrying a captured actual KTMB cost. Bookings
 * without one contribute ZERO to ktmbCost — they are not estimated — so a
 * month where withActual < count has an UNDERSTATED cost and an overstated
 * profit. Mirrors withExactRefund on the terminated leg.
 */
export interface BookingTerminalPnlCompletedRes {
  /** @format int32 */
  count: number;
  /** @format double */
  collected: number;
  /** @format double */
  ktmbCost: number;
  /** @format int32 */
  withActual: number;
}

/**
 * HAND-ADDED (zinc terminal P&L, 1.62.x) pending swagger regeneration —
 * the terminated-bookings leg of one terminal P&L month: what BunnyBooker
 * kept from terminated bookings, net of the KTMB cost NOT recovered.
 * withExactRefund counts bookings whose KTMB refund is known exactly; the
 * remainder use zinc's 50% recovery estimate and the UI marks the month.
 */
export interface BookingTerminalPnlTerminatedRes {
  /** @format int32 */
  count: number;
  /** @format double */
  kept: number;
  /** @format double */
  ktmbCostNet: number;
  /** @format int32 */
  withExactRefund: number;
}

/**
 * HAND-ADDED (zinc terminal P&L, 1.62.x) pending swagger regeneration —
 * the withdrawals leg of one terminal P&L month: gross wallet debits, the
 * withdrawal fee BunnyBooker kept and the Airwallex payout fees paid.
 */
export interface BookingTerminalPnlWithdrawalsRes {
  /** @format int32 */
  count: number;
  /** @format double */
  gross: number;
  /** @format double */
  feeIncome: number;
  /** @format double */
  payoutFees: number;
}

/**
 * HAND-ADDED (zinc terminal P&L, EBITDA after infrastructure) pending swagger
 * regeneration — the flat monthly operating cost (InvoiceSettings.Infrastructure)
 * for the SGT days of the month the range covers. Day-weighted: a partial
 * range edge is prorated (days of daysInMonth) and a mid-month change charges
 * each rate for its own days. source: "settings" | "assumed" (a day before the
 * first settings row, charged at the earliest row) | "none" (never configured,
 * charged 0).
 */
export interface BookingTerminalPnlInfrastructureRes {
  /** @format double */
  amount: number;
  /** @format int32 */
  days: number;
  /** @format int32 */
  daysInMonth: number;
  source: string;
}

/**
 * HAND-ADDED (zinc terminal P&L, 1.62.x) pending swagger regeneration — one
 * month of the terminal-event P&L returned by GET Booking/pnl/terminal.
 * Profit is recognized when money reaches a terminal state (booking
 * completed, booking terminated, withdrawal paid out); every deposited
 * dollar carries its gateway-fee share to its terminal event via the
 * month's blended gwRate (paymentFees ÷ deposits, a fraction like 0.033).
 * Sorted ascending by month (zinc guarantees the order); month is zinc's
 * MM-yyyy wire format. Empty months are omitted; the UI zero-fills gaps.
 */
export interface BookingTerminalPnlRowRes {
  /** @format string */
  month: string;
  /** @format double */
  deposits: number;
  /** @format double */
  paymentFees: number;
  /** @format double */
  gwRate: number;
  completed: BookingTerminalPnlCompletedRes;
  terminated: BookingTerminalPnlTerminatedRes;
  withdrawals: BookingTerminalPnlWithdrawalsRes;
  /** absent from a zinc older than the EBITDA-after-infrastructure change */
  infrastructure?: BookingTerminalPnlInfrastructureRes;
  /** the MYR to SGD rate the month is priced at; absent before December 2026 (typed rates) */
  ktmbRate?: BookingTerminalPnlKtmbRateRes;
}

export interface BookingTerminalPnlKtmbRateRes {
  /**
   * SGD per 1 MYR
   * @format double
   */
  rate: number;
  /** MM-yyyy: the month whose KTMB top-ups gave the rate; earlier than the row's until its first top-up */
  measuredIn: string;
}

/**
 * HAND-ADDED (partners page + zinc PR #57) pending swagger regeneration —
 * one monthly row of a single partner's P&L returned by GET /User/{id}/pnl.
 * Mirrors the shape of the analysis P&L rollup but attributed to ONE user
 * (the 'partner' extraRole tag). Sorted ascending by month (zinc guarantees
 * the order). month is zinc's MM-yyyy wire format. Only months with activity
 * are returned; the UI zero-fills the gaps across the picked range.
 *
 * collected contains completed booking-request ticket payments only;
 * boostCount / boostAmount count every consumed boost (FREE included) and
 * the separately reported amount the partner paid for boosts.
 * distinctPassengers counts distinct, non-empty passenger passports in that
 * month's completed tickets — an additive reseller signal for the owner-only
 * settlement view.
 */
export interface UserPartnerPnlRowRes {
  /** @format string */
  month: string;
  /** @format int32 */
  bookings: number;
  /** @format double */
  collected: number;
  /** @format double */
  ktmbCost: number;
  /** @format double */
  deposits: number;
  /** @format double */
  withdrawalGross: number;
  /** @format double */
  withdrawalFeeIncome: number;
  /** @format int32 */
  boostCount: number;
  /** @format double */
  boostAmount: number;
  /** @format int32 */
  distinctPassengers: number;
  /**
   * HAND-ADDED (zinc free admin boost): the part of boostCount an admin gave for free. Missing from an older zinc.
   * @format int32
   */
  giftedBoostCount?: number;
}

/**
 * HAND-ADDED (zinc PR #39). One queued KTMB ticket-cost change
 * (insert-only, effective-dated like the withdrawal fee queue).
 */
export interface KtmbCostChangeRes {
  /** @format uuid */
  id: string;
  direction: string;
  /** @format double */
  cost: number;
  /** @format date-time */
  effectiveAt: string;
  /** @format date-time */
  createdAt: string;
}

/**
 * HAND-ADDED (zinc PR #39). GET Booking/ktmb-cost/current response:
 * current = direction name ("JToW" | "WToJ") → currently effective cost
 * (a direction key is absent when never configured); upcoming = queued
 * future changes, soonest first.
 */
export interface KtmbCostRes {
  current: Record<string, number>;
  upcoming: KtmbCostChangeRes[];
}

/**
 * HAND-ADDED (zinc ktmb actual cost). POST Booking/ktmb-fx body: rate is the
 * MYR→SGD conversion (SGD per 1 MYR, rate > 0); effectiveAt omitted/null =
 * immediate.
 */
export interface SetKtmbFxReq {
  /** @format double */
  rate: number;
  /** @format date-time */
  effectiveAt?: string | null;
}

/**
 * HAND-ADDED (zinc ktmb actual cost). One MYR→SGD FX rate row (insert-only,
 * effective-dated). rate = SGD per 1 MYR.
 */
export interface KtmbFxRateRes {
  /** @format double */
  rate: number;
  /** @format date-time */
  effectiveAt: string;
  /** @format date-time */
  createdAt: string;
}

/**
 * HAND-ADDED (zinc ktmb actual cost). GET Booking/ktmb-fx response:
 * current = the rate in effect right now (null before any rate is set);
 * recent = recent rate rows, most recent first.
 */
export interface KtmbFxRes {
  current?: KtmbFxRateRes | null;
  recent: KtmbFxRateRes[];
}

/**
 * HAND-ADDED (zinc PR #39). POST Booking/ktmb-cost body: direction is
 * "JToW" | "WToJ"; cost 0–10000; effectiveAt omitted/null = immediate.
 */
export interface SetKtmbCostReq {
  direction: string;
  /** @format double */
  cost: number;
  /** @format date-time */
  effectiveAt?: string | null;
}

/**
 * HAND-ADDED (zinc PR #39). POST Payment/gateway-fees/sync response:
 * synced = fee rows upserted; missing = intent ids Airwallex has no fee for
 * yet (they post with delay); hasMore = the range had more intents than one
 * sync pass covers — run it again.
 */
export interface GatewayFeeSyncRes {
  /** @format int32 */
  synced: number;
  missing: string[];
  hasMore: boolean;
}

/**
 * HAND-ADDED (zinc PR #37). One captured payment intent (newest first);
 * paymentIntentId = the gateway's external reference (the Airwallex intent
 * id).
 */
export interface CapturedPaymentRes {
  paymentIntentId: string;
  /** @format double */
  capturedAmount: number | null;
  currency: string;
  /** @format date-time */
  createdAt: string;
  status: string;
}

export interface PriorityAccessRes {
  userId?: string | null;
  /** @format date-time */
  createdAt: string;
}

export interface CreateBookingReq {
  date?: string | null;
  time?: string | null;
  direction?: string | null;
  passenger: BookingPassengerReq;
  expectedCost: string;
}

export interface CreateCostReq {
  /** @format double */
  cost: number;
}

export interface CreateDiscountReq {
  target: DiscountTargetReq;
  record: DiscountRecordReq;
}

export interface CreateMilestoneReq {
  date: string;
  /** @maxLength 256 */
  label: string;
}

export interface CreatePassengerReq {
  fullName?: string | null;
  gender?: string | null;
  passportExpiry?: string | null;
  passportNumber?: string | null;
}

export interface CreatePaymentReq {
  /** @format double */
  amount: number;
  currency?: string | null;
}

export interface CreatePaymentRes {
  /** @format uuid */
  id: string;
  externalReference?: string | null;
  gateway?: string | null;
  secret?: string | null;
  /** @format date-time */
  createdAt: string;
  statuses?: Record<string, string>;
  /** @format double */
  amount: number;
  currency?: string | null;
  status?: string | null;
  /** @format date-time */
  lastUpdated: string;
  additionalData?: any;
}

export interface CreateUserReq {
  username?: string | null;
  idToken?: string | null;
  accessToken?: string | null;
}

export interface CreateWithdrawalReq {
  /** @format double */
  amount: number;
  payNowNumber?: string | null;
  /**
   * HAND-ADDED (zinc PR #36): "PayNow" (default when omitted, rollout compat)
   * or "CardRefund". PayNow requires payNowNumber; CardRefund forbids it.
   */
  method?: string | null;
  /**
   * HAND-ADDED (zinc PR feat/legacy-withdrawal-payee-name) pending swagger
   * regeneration: the PayNow user's full legal name (as on their bank
   * account). Required for PayNow (400 payee_name_required when missing,
   * payee_name_invalid when malformed); not sent for CardRefund.
   */
  payeeName?: string | null;
}

export interface DiscountMatchReq {
  value?: string | null;
  matchType?: string | null;
}

export interface DiscountMatchRes {
  value?: string | null;
  matchType?: string | null;
}

export interface DiscountPrincipalRes {
  /** @format uuid */
  id: string;
  record: DiscountRecordRes;
  status: DiscountStatusRes;
  target: DiscountTargetRes;
}

export interface DiscountRecordReq {
  name?: string | null;
  description?: string | null;
  /** @format double */
  amount: number;
  type?: string | null;
  matchDate?: string | null;
  matchTime?: string | null;
  matchDayOfWeek?: string | null;
  matchDirection?: string | null;
  /** @format int32 */
  leadTimeAtLeastHours?: number | null;
  /** @format date-time */
  effectiveAt?: string | null;
  /** @format date-time */
  expiresAt?: string | null;
}

export interface DiscountRecordRes {
  name?: string | null;
  description?: string | null;
  /** @format double */
  amount: number;
  type?: string | null;
  matchDate?: string | null;
  matchTime?: string | null;
  matchDayOfWeek?: string | null;
  matchDirection?: string | null;
  /** @format int32 */
  leadTimeAtLeastHours?: number | null;
  /** @format date-time */
  effectiveAt?: string | null;
  /** @format date-time */
  expiresAt?: string | null;
}

export interface DiscountStatusReq {
  disabled: boolean;
}

export interface DiscountStatusRes {
  disabled: boolean;
}

export interface DiscountTargetReq {
  matchMode?: string | null;
  matches?: DiscountMatchReq[] | null;
}

export interface DiscountTargetRes {
  matchMode?: string | null;
  matches?: DiscountMatchRes[] | null;
}

export interface ErrorInfo {
  schema?: any;
  id?: string | null;
  title?: string | null;
  version?: string | null;
}

export interface FeeChangeRes {
  /** @format uuid */
  id: string;
  type?: string | null;
  /** @format double */
  percentage: number;
  /** @format double */
  flatAmount: number;
  /** @format date-time */
  effectiveAt: string;
  /** @format double */
  cap?: number | null;
}

export interface FeeRes {
  /** @format double */
  percentage: number;
  /** @format double */
  flatAmount: number;
  /** @format double */
  cap?: number | null;
}

export interface LatestScheduleRes {
  date?: string | null;
}

export interface MaterializedCostRes {
  /** @format double */
  cost: number;
  policyLines?: CostPolicyLineRes[] | null;
  /** @format double */
  subtotal: number;
  /** @format double */
  final: number;
  discounts?: DiscountRecordRes[] | null;
}

export interface MilestoneRes {
  /** @format uuid */
  id: string;
  date: string;
  label: string;
  /** @format date-time */
  createdAt: string;
}

/** @deprecated Zinc names this response MilestoneRes. */
export type MilestonePrincipalRes = MilestoneRes;

export interface PassengerPrincipalRes {
  /** @format uuid */
  id: string;
  userId?: string | null;
  fullName?: string | null;
  gender?: string | null;
  passportExpiry?: string | null;
  passportNumber?: string | null;
}

export interface PassengerRes {
  principal: PassengerPrincipalRes;
  user: UserPrincipalRes;
}

/**
 * HAND-ADDED (zinc Payment:MinDepositAmount PR) pending swagger regeneration —
 * GET Payment/limits: the top-up limits in effect.
 */
export interface PaymentLimitsRes {
  /**
   * Payment:MinDepositAmount (SGD): the smallest top-up the server accepts (default 5.00, staging lower)
   * @format double
   */
  minDepositAmount: number;
  /** Hosted checkout minimum for cards, Google Pay and Apple Pay; older zinc omits it. */
  minDepositAmountCard?: number | null;
  /** Hosted checkout minimum for PayNow; older zinc omits it. */
  minDepositAmountPayNow?: number | null;
  currency: string;
  /**
   * Payment:DepositsEnabled (service switch). false = new top-ups are refused with 409
   * `deposits_disabled`. Older zinc omits it: treat a missing field as enabled.
   */
  depositsEnabled?: boolean | null;
}

/**
 * HAND-ADDED (zinc service switches) pending swagger regeneration —
 * GET Booking/availability: whether customers can start new bookings.
 */
export interface BookingAvailabilityRes {
  /** Booking:NewBookingsEnabled. false = purchase is refused with 409 `bookings_disabled`. */
  newBookingsEnabled?: boolean | null;
}

export interface PaymentPrincipalRes {
  /** @format uuid */
  id: string;
  externalReference?: string | null;
  gateway?: string | null;
  /** @format date-time */
  createdAt: string;
  statuses?: Record<string, string>;
  /** @format double */
  amount: number;
  /** @format double */
  capturedAmount: number;
  currency?: string | null;
  status?: string | null;
  /** @format date-time */
  lastUpdated: string;
  additionalData?: any;
}

export interface PaymentRes {
  principal: PaymentPrincipalRes;
  wallet: WalletPrincipalRes;
  transaction: TransactionPrincipalRes;
}

export interface RejectWithdrawalReq {
  note?: string | null;
}

export interface ScheduleBulkUpdateReq {
  schedules?: SchedulePrincipalReq[] | null;
}

export interface SchedulePrincipalReq {
  date?: string | null;
  record: ScheduleRecordReq;
}

export interface SchedulePrincipalRes {
  date?: string | null;
  confirmed: boolean;
  jToWExcluded?: string[] | null;
  wToJExcluded?: string[] | null;
}

export interface ScheduleRecordReq {
  confirmed: boolean;
  jToWExcluded?: string[] | null;
  wToJExcluded?: string[] | null;
}

export interface SetFeeReq {
  /**
   * @format double
   * @min 0
   * @max 100
   */
  percentage: number;
  /**
   * @format double
   * @min 0
   * @max 10000
   */
  flatAmount: number;
  /** @format date-time */
  effectiveAt?: string | null;
  /**
   * @format double
   * @min 0
   * @max 100000
   */
  cap?: number | null;
}

export interface TimingPrincipalRes {
  direction?: string | null;
  timings?: string[] | null;
}

export interface TimingReq {
  timings?: string[] | null;
}

export interface TimingRes {
  principal: TimingPrincipalRes;
}

export interface TransactionPrincipalRes {
  /** @format uuid */
  id: string;
  /** @format date-time */
  createdAt: string;
  name?: string | null;
  description?: string | null;
  transactionType?: string | null;
  /** @format double */
  amount: number;
  from?: string | null;
  to?: string | null;
  /** Additive zinc 1.104.0 display metadata; absent on older servers. */
  sourceKind?: string | null;
  /** @format uuid */
  sourceId?: string | null;
  paymentMethod?: string | null;
  cardBrand?: string | null;
  cardLast4?: string | null;
}

export interface TransactionRes {
  principal: TransactionPrincipalRes;
  wallet: WalletPrincipalRes;
}

export interface TransferReq {
  /** @format double */
  amount: number;
  desc?: string | null;
}

/**
 * HAND-ADDED (zinc fix/airwallex-background-rate-limit) pending swagger
 * regeneration. GET Admin/payments/resync/credited/count.
 */
export interface ResyncCountRes {
  /** @format int32 */
  count: number;
}

/**
 * HAND-ADDED pending swagger regeneration. Body of POST Admin/payments/resync.
 */
export interface ResyncPaymentsReq {
  /** "credited", "all" or a user id */
  scope: string;
  /** report only (default); false applies, and needs confirm */
  dryRun: boolean;
  /** the confirmToken of a dry run of the same scope, cursor and pageSize (at most 30 minutes old) */
  confirm?: string | null;
  /** the nextCursor of the previous page (omit for the first) */
  cursor?: string | null;
  /**
   * rows per page, 1..200
   * @format int32
   */
  pageSize: number;
}

/** HAND-ADDED pending swagger regeneration. One planned / applied repair. */
export interface ResyncRepairRes {
  /**
   * restore-succeeded | missed-credit | amount-mismatch | unexpected-state |
   * gateway-not-found | gateway-not-paid | unverified
   */
  kind: string;
  /** @format uuid */
  paymentId: string;
  intentId: string;
  oldStatus: string;
  /** @format double */
  oldCaptured: number;
  newStatus: string;
  /** @format double */
  newCaptured: number;
  /** gateway facts as text, e.g. "intent=… intent-captured=… captured=… deposit=… attempts=…" */
  evidence: string;
  verified: boolean;
  /** planned | applied | skipped: <reason> | report-only */
  disposition: string;
  /** set by the "credited" scope: this row is never auto-repaired, a person must check it */
  needsHumanLook?: boolean;
  /**
   * gateway_not_found | gateway_not_paid | amount_mismatch | missed_credit |
   * unexpected_state | unverified; null when needsHumanLook is false
   */
  needsHumanLookReason?: string | null;
}

/** HAND-ADDED pending swagger regeneration. A row that moved before the write. */
export interface ResyncSkippedRes {
  /** @format uuid */
  paymentId: string;
  intentId: string;
  reason: string;
}

/** HAND-ADDED pending swagger regeneration. Response of POST Admin/payments/resync. */
export interface ResyncPaymentsRes {
  scope: string;
  dryRun: boolean;
  /** @format date-time */
  syncedAt: string;
  verified: boolean;
  /** @format int32 */
  walletsScanned: number;
  /** @format int32 */
  applied: number;
  confirmToken: string;
  nextCursor?: string | null;
  /** @format int32 */
  pageSize: number;
  repairs: ResyncRepairRes[];
  skipped: ResyncSkippedRes[];
}

export interface UpdateDiscountReq {
  target: DiscountTargetReq;
  record: DiscountRecordReq;
  status: DiscountStatusReq;
}

export interface UpdatePassengerReq {
  fullName?: string | null;
  gender?: string | null;
  passportExpiry?: string | null;
  passportNumber?: string | null;
}

export interface UpdateUserReq {
  username?: string | null;
  idToken?: string | null;
  accessToken?: string | null;
}

export interface UserExistRes {
  exists: boolean;
}

export interface UserPrincipalRes {
  id?: string | null;
  username?: string | null;
  email?: string | null;
  emailVerified?: boolean | null;
  roles?: string[] | null;
  extraRoles?: string[] | null;
  // HAND-ADDED (zinc booking-email opt-out) pending swagger regeneration —
  // false when the user turned booking emails off; the ticket-bought email
  // is always sent regardless
  emailNotifications?: boolean | null;
}

export interface UserRes {
  principal: UserPrincipalRes;
  wallet: WalletPrincipalRes;
}

/**
 * HAND-ADDED (zinc user-wipe, v1.64.x) pending swagger regeneration — success
 * body of POST /api/v{version}/User/{id}/wipe: the wiped user's id and the
 * moment the account was wiped.
 */
export interface UserWipeRes {
  id?: string | null;
  /** @format date-time */
  wipedAt?: string | null;
}

/**
 * HAND-ADDED (zinc user-wipe, v1.64.x) pending swagger regeneration — the
 * `data` payload of the 409 problem (type 'invalid_user_wipe_operation')
 * returned by POST /api/v{version}/User/{id}/wipe when the wipe is blocked.
 * `reason` tells the operator why.
 */
export interface UserWipeConflict {
  detail?: string | null;
  userId?: string | null;
  reason?: UserWipeConflictReason | null;
}

export type UserWipeConflictReason =
  /** The wallet still holds a balance — pay the user out first. */
  | 'wallet_not_empty'
  /** A withdrawal is still pending or processing. */
  | 'withdrawal_in_flight'
  /** The account has already been wiped. */
  | 'already_wiped';

export interface WalletPrincipalRes {
  /** @format uuid */
  id: string;
  userId?: string | null;
  /** @format double */
  usable: number;
  /** @format double */
  withdrawReserve: number;
  /** @format double */
  bookingReserve: number;
}

export interface WalletRes {
  principal: WalletPrincipalRes;
  user: UserPrincipalRes;
}

export interface WithdrawalCompleteRes {
  /** @format date-time */
  completedAt: string;
  note?: string | null;
  receipt?: string | null;
}

export interface WithdrawalPayoutRes {
  confirmationNumber?: string | null;
  /** @format double */
  fee: number;
  /** @format int32 */
  reconcileAttempts: number;
  /**
   * HAND-ADDED (zinc PR feat/paynow-approve-payout) pending swagger
   * regeneration: Airwallex PayNow payout progress.
   * @format int32
   */
  attempt?: number;
  /** Airwallex transfer id; null = the transfer has not been created yet */
  transferId?: string | null;
  /** Raw Airwallex transfer status (IN_APPROVAL, PROCESSING, SENT, PAID, FAILED, ...) */
  gatewayStatus?: string | null;
  /** @format date-time — when zinc last saw gatewayStatus */
  gatewayCheckedAt?: string | null;
  /** why the payout last failed; null = no failure recorded */
  lastError?: string | null;
  reference?: string | null;
  remarks?: string | null;
  /**
   * HAND-ADDED (zinc safety contract): Airwallex reported PAID and then
   * FAILED (a late bank rejection). The ledger was already collected, so the
   * payout cannot be safely retried or marked paid automatically: finance
   * must reconcile by hand. Defaults to false when absent.
   */
  postSettlementFailure?: boolean;
  /** Authoritative pre-settlement gateway failure; absent/false is unsafe to retry. */
  definitivelyFailed?: boolean;
}

/**
 * HAND-ADDED (zinc PR feat/paynow-approve-payout) pending swagger
 * regeneration. POST Withdrawal/{id}/approve body (the body itself is
 * optional): the payee's legal name, required for a PayNow payout.
 */
export interface ApproveWithdrawalReq {
  payeeName?: string | null;
  /**
   * HAND-ADDED (pieces contract v1.9): the legs the admin reviewed. A Pieces
   * approve always sends them; zinc answers 409 legs_changed (nothing executed)
   * if the withdrawal no longer matches.
   */
  expectedLegs?: ApproveExpectedLegReq[] | null;
}

export interface ApproveExpectedLegReq {
  legId: string;
  /** each PayNow leg carries the beneficiary the admin was shown for THAT leg (phone +65-XXXXXXXX) */
  payNow?: { fullName: string; phone: string } | null;
  status: string;
  /** @format double */
  gross: number;
  /** @format double */
  net: number;
}

/**
 * HAND-ADDED (zinc PR feat/paynow-approve-payout) pending swagger
 * regeneration. The generated payout receipt PDF (separate from the
 * admin-uploaded `complete.receipt`); url is signed and short-lived (~1h).
 */
export interface PayoutReceiptRes {
  key: string;
  url?: string | null;
}

export interface WithdrawalPrincipalRes {
  /** @format uuid */
  id: string;
  /** @format date-time */
  createAt: string;
  status: WithdrawalStatusRes;
  record: WithdrawalRecordRes;
  complete: WithdrawalCompleteRes;
  payout?: WithdrawalPayoutRes | null;
  /** HAND-ADDED (zinc PR feat/paynow-approve-payout): the payee's legal name for a PayNow payout */
  payeeName?: string | null;
  /** HAND-ADDED (zinc PR feat/paynow-approve-payout): generated payout receipt PDF */
  payoutReceipt?: PayoutReceiptRes | null;
  /** HAND-ADDED (pieces contract v1): Legacy (absent = Legacy) or Pieces */
  flow?: WithdrawalFlow | null;
  quoteHash?: string | null;
  /** @format date-time */
  syncedAt?: string | null;
  verified?: boolean | null;
  /** admin only; null for customers */
  syncDiff?: WithdrawalSyncDiffRes[] | null;
  payNowFullName?: string | null;
  /** own withdrawal: full; in emails: masked */
  payNowPhone?: string | null;
  /** paynow_details_required | payout_unknown | ... when RequireManualIntervention */
  manualReason?: string | null;
  /** v1.12: echoes the create key */
  clientRequestId?: string | null;
  /** HAND-ADDED (contract v2.0): the one source a single-source withdrawal is paid from; null for older ones */
  source?: WithdrawalSourceRefRes | null;
  /**
   * HAND-ADDED (zinc, pieces): the fee collected when the withdrawal settled (the fair share of what was paid out).
   * Null until settled and on rows settled before the fair-share fee.
   * @format double
   */
  finalFee?: number | null;
}

export interface WithdrawalRecordRes {
  /** @format double */
  amount: number;
  payNowNumber?: string | null;
  /** HAND-ADDED (zinc PR #36): "PayNow" or "CardRefund" */
  method: string;
}

/**
 * HAND-ADDED (zinc PR #36). Card-refund evidence: one row per refund created
 * against a funding payment intent. Status: Created | Settled | Failed.
 */
export interface WithdrawalRefundRes {
  paymentIntentId: string;
  airwallexRefundId?: string | null;
  /** @format double */
  amount: number;
  status: string;
  /** @format date-time */
  createdAt: string;
  /** @format date-time */
  settledAt?: string | null;
  /**
   * HAND-ADDED (zinc PR #67): why Airwallex last refused or failed to create
   * this slice's refund (<= 1024 chars); null when no create failure is
   * recorded, cleared once a refund id is stored.
   */
  lastError?: string | null;
  /**
   * HAND-ADDED (zinc PR #77): the card network's reference for the refund
   * (ARN). Airwallex usually issues it once the refund is ACCEPTED, before it
   * settles; null = not issued yet.
   */
  acquirerReferenceNumber?: string | null;
  /**
   * HAND-ADDED (zinc PR #77): Airwallex's last-seen word for the refund
   * (RECEIVED / ACCEPTED / SETTLED / FAILED); null = never checked.
   */
  gatewayStatus?: string | null;
  /** @format date-time — HAND-ADDED (zinc PR #77): when zinc last saw gatewayStatus */
  gatewayCheckedAt?: string | null;
}

/**
 * HAND-ADDED (zinc PR #36). GET Withdrawal/refundable/{userId}: how much the
 * user could withdraw via card refunds right now, and the window (days) the
 * pool was computed over.
 */
export interface RefundablePoolRes {
  /** @format double */
  pool: number;
  /** @format int32 */
  windowDays: number;
  /**
   * @format double — HAND-ADDED (zinc PR #145): money a card refused that is back in the wallet; a classic PayNow
   * withdrawal may always take it, even under FallbackOnly. Absent on older zinc.
   */
  refundRejectedByCard?: number | null;
  /**
   * @format double — HAND-ADDED (zinc PR #145): the exact amount a CLASSIC PayNow withdrawal may take right now
   * (FallbackOnly: only the money the cards cannot take; Enabled: usable non-promo money; Disabled: 0).
   * Absent on older zinc, where the form keeps the old "amount above the pool" rule.
   */
  payNowRoom?: number | null;
}

/**
 * HAND-ADDED (zinc withdrawal-policy PR) pending swagger regeneration.
 * GET Withdrawal/settings/current: the platform withdrawal-method policy.
 * When zinc has no settings row it answers the defaults
 * { cardRefundEnabled: true, payNowMode: "FallbackOnly", sweepEnabled: false }.
 */
export interface WithdrawalSettingsRes {
  cardRefundEnabled: boolean;
  /** "Enabled" | "Disabled" | "FallbackOnly" */
  payNowMode: string;
  sweepEnabled: boolean;
  /** SGD, zinc #115: the smallest withdrawal the server accepts; absent on older zinc (argon falls back to 1.00) */
  minWithdrawalAmount?: number | null;
  /** zinc App:PayByHand:Enabled: may an admin pay a part by hand now? Absent on an older zinc (treated as off). */
  payByHandEnabled?: boolean | null;
}

/**
 * HAND-ADDED (zinc withdrawal-policy PR) pending swagger regeneration.
 * POST Withdrawal/settings (admin): same shape as the current settings.
 */
export interface SetWithdrawalSettingsReq {
  cardRefundEnabled: boolean;
  /** "Enabled" | "Disabled" | "FallbackOnly" */
  payNowMode: string;
  sweepEnabled: boolean;
}

export interface WithdrawalRes {
  principal: WithdrawalPrincipalRes;
  user: UserPrincipalRes;
  completer: UserPrincipalRes;
  wallet: WalletPrincipalRes;
  /** HAND-ADDED (zinc PR #36): card-refund evidence fragments */
  refunds: WithdrawalRefundRes[];
  /** HAND-ADDED (pieces contract v1): legs of a Pieces withdrawal; [] / absent for Legacy */
  legs?: WithdrawalLegRes[] | null;
}

export interface WithdrawalStatusRes {
  status?: string | null;
}

// ---------------------------------------------------------------------------
// HAND-ADDED (withdrawal-pieces API contract v1, zinc PR #88 —
// docs/withdrawal-pieces-api.md) pending swagger regeneration. Money is SGD
// with at most 2 decimal places; timestamps are UTC ISO-8601.
// ---------------------------------------------------------------------------

/** Where a piece's money goes on withdrawal. */
export type PieceSource = 'Card' | 'PayNow' | 'AdminCredit' | 'Promo' | 'Unknown';

/** Why part of a piece can only go out by PayNow. */
export type PayNowReason =
  | 'paynow_deposit'
  | 'admin_credit'
  | 'unknown_source'
  | 'too_old'
  | 'no_refund_room'
  | 'card_refund_failed'
  | 'card_refund_disabled';

/**
 * Why part of a piece cannot be withdrawn at all. funding_* / unknown_source (zinc #109): card money is never
 * PayNow cash unless its intent is proven to still hold it.
 */
export type BlockedReason =
  | 'promo'
  | 'paynow_disabled'
  | 'unknown_source'
  | 'funding_unverified'
  | 'funding_reversed'
  | 'funding_frozen';

export interface PieceCardRes {
  brand: string;
  /** null for a Google Pay / Apple Pay source: its payments carry different device-token last4s */
  last4: string | null;
}

export interface WithdrawalFeeSpecRes {
  /** @format double — e.g. 2.5 = 2.5% */
  percentage: number;
  /** @format double */
  flatAmount: number;
  /** @format double */
  cap?: number | null;
}

export interface WithdrawalPiecesTotalsRes {
  /** @format double */
  available: number;
  /** @format double */
  card: number;
  /** @format double */
  payNow: number;
  /** @format double */
  blocked: number;
}

export interface WithdrawalPieceRes {
  /** @format uuid — the lotId */
  id: string;
  source: PieceSource;
  /** @format date-time */
  createdAt: string;
  /** @format double — deposited amount */
  original: number;
  /** @format double — Usable now */
  available: number;
  /** @format double */
  cardAmount: number;
  /** @format double */
  payNowAmount: number;
  /** @format double */
  blockedAmount: number;
  /** set when payNowAmount > 0 */
  payNowReason?: PayNowReason | null;
  /** set when blockedAmount > 0 */
  blockedReason?: BlockedReason | null;
  /** null unless source is Card */
  card?: PieceCardRes | null;
  /** @format date-time — after this the card part turns PayNow; null if n/a */
  cardRailUntil?: string | null;
  verified: boolean;
}

export interface WithdrawalPiecesRes {
  /** @format date-time */
  syncedAt: string;
  verified: boolean;
  feeSpec: WithdrawalFeeSpecRes;
  totals: WithdrawalPiecesTotalsRes;
  pieces: WithdrawalPieceRes[];
}

export interface WithdrawalPickReq {
  /** @format uuid */
  lotId: string;
  /** @format double — at most 2 decimal places */
  amount: number;
}

export interface WithdrawalQuoteReq {
  /** @format uuid — admins only, to act for a user */
  userId?: string | null;
  picks: WithdrawalPickReq[];
}

export interface WithdrawalQuoteCardLegRes {
  /** @format uuid */
  lotId: string;
  card: PieceCardRes;
  /** @format date-time */
  pieceCreatedAt: string;
  /** @format double */
  gross: number;
  /** @format double */
  fee: number;
  /** @format double */
  net: number;
  absorbedByFee: boolean;
  verified: boolean;
  /** zinc #125 (Back to card breakdown): "googlepay" | "applepay" for a wallet payment (card.last4 is then null); null for a plain card; absent on older zinc */
  via?: string | null;
  /** @format date-time — zinc #125: the last moment this payment can still be refunded to its card */
  refundUntil?: string | null;
  /** zinc #125: short reference of the ONE payment this leg refunds (never the gateway id) */
  paymentRef?: string | null;
}

export interface WithdrawalQuotePayNowPartRes {
  /** @format uuid */
  lotId: string;
  /** @format double */
  amount: number;
  reason: PayNowReason;
}

export interface WithdrawalQuotePayNowLegRes {
  /** @format double */
  gross: number;
  /** @format double */
  fee: number;
  /** @format double */
  net: number;
  absorbedByFee: boolean;
  parts: WithdrawalQuotePayNowPartRes[];
}

export interface WithdrawalQuoteRes {
  quoteHash: string;
  /** @format date-time — 10 minutes after creation */
  expiresAt: string;
  /** @format date-time */
  syncedAt: string;
  verified: boolean;
  feeSpec: WithdrawalFeeSpecRes;
  cardLegs: WithdrawalQuoteCardLegRes[];
  /** null when there is no PayNow part */
  payNowLeg?: WithdrawalQuotePayNowLegRes | null;
  /** @format double */
  totalGross: number;
  /** @format double */
  totalFee: number;
  /** @format double */
  totalNet: number;
  /** true iff payNowLeg exists and is not absorbedByFee */
  needsPayNowDetails: boolean;
  /** contract v2.0: the source the quote was asked for, echoed as {key, kind, card} (zinc WithdrawalSourceRes) */
  source?: WithdrawalSourceRefRes | null;
}

export interface CreatePiecesWithdrawalReq {
  picks: WithdrawalPickReq[];
  quoteHash: string;
  /**
   * v1.11: client-generated UUID, unique per wallet. The same key with the same
   * picks returns the ORIGINAL withdrawal (200), so a lost response can be retried
   * safely; the same key with a different body is 409 idempotency_conflict.
   */
  clientRequestId: string;
  /** required iff the quote's needsPayNowDetails */
  payNowFullName?: string | null;
  /** required iff the quote's needsPayNowDetails */
  payNowPhone?: string | null;
}

export interface SetPayNowDetailsReq {
  payNowFullName: string;
  payNowPhone: string;
}

export type WithdrawalFlow = 'Legacy' | 'Pieces';

export type WithdrawalLegRail = 'Card' | 'PayNow';

export type WithdrawalLegStatus =
  | 'Pending'
  | 'Processing'
  | 'Completed'
  | 'Failed'
  | 'SwitchedToPayNow'
  | 'Cancelled'
  | 'Skipped'
  /** contract v2.0: a card refund definitively failed and its money went back to the wallet */
  | 'ReturnedToWallet';

export interface WithdrawalSyncDiffRes {
  /** @format uuid */
  lotId: string;
  field: string;
  /** @format double */
  before: number;
  /** @format double */
  after: number;
}

export interface WithdrawalLegSliceRes {
  /** @format uuid */
  lotId: string;
  /** @format double */
  amount: number;
  source: PieceSource;
  /** @format date-time */
  pieceCreatedAt: string;
  /** OPTIONAL (zinc follow-up): the whole top-up this slice was cut from; older zinc omits it */
  topUpAmount?: number | null;
}

export interface WithdrawalLegRes {
  id: string;
  rail: WithdrawalLegRail;
  status: WithdrawalLegStatus;
  absorbedByFee: boolean;
  /** @format double */
  gross: number;
  /** @format double */
  fee: number;
  /** @format double */
  net: number;
  verified: boolean;
  /** card legs only */
  card?: PieceCardRes | null;
  slices: WithdrawalLegSliceRes[];
  /** card legs once created, else null */
  refund?: WithdrawalRefundRes | null;
  /** PayNow leg once created, else null (lastError is admin-only) */
  payout?: WithdrawalPayoutRes | null;
  definitivelyFailed: boolean;
  /** @format date-time */
  completedAt?: string | null;
  /**
   * Contract v1.3: this PayNow leg's own receipt PDF once PAID. For flow=Pieces
   * principal.payoutReceipt is always null; receipts are read from legs only.
   */
  receipt?: PayoutReceiptRes | null;
  /**
   * Contract v1.3: a Pending card leg that no longer qualifies for the card rail
   * (age, refund room, card refund disabled). Approve refuses it; the admin may
   * switch it to PayNow.
   */
  railChanged?: boolean;
  /** Contract v1.11: server-computed — Approve would execute this leg now (Pending non-absorbed, or Processing + unconfirmed + inside the redrive window). */
  executable: boolean;
  /** @format date-time — Processing + unconfirmed legs: end of the 6-day same-attempt re-drive window */
  redrivableUntil?: string | null;
  /** both rails */
  postSettlementFailure: boolean;
  /** v1.12: PayNow legs: the effective beneficiary (frozen at transfer creation, else the current stored details) */
  payNow?: { fullName: string; phone: string } | null;
  /** too_old | no_refund_room | card_refund_disabled */
  railChangedReason?: string | null;
  /** zinc #109: money of a returned leg kept as fee because a fee-carrying leg failed (fair-share fee) */
  feeRetained?: number;
  /** zinc #106 (#13): an admin holds this failed card leg for manual resolution (the automatic return is suppressed) */
  manualClaimed?: boolean;
  /** admin-only */
  manualClaimedBy?: string | null;
  /** @format date-time */
  manualClaimedAt?: string | null;
  /** admin-only */
  manualClaimNote?: string | null;
  /** zinc #106 (#14): a refund settled after this leg's money went back to the wallet */
  /** @format date-time */
  lateSettledAt?: string | null;
  /** open until an admin resolves it; withdrawals of the wallet are frozen meanwhile */
  lateSettlementOpen?: boolean;
  /** @format date-time */
  lateResolvedAt?: string | null;
  /** admin-only */
  lateResolutionNote?: string | null;
  /** zinc round 3: the request key of a retained card refund whose existence at Airwallex is UNKNOWN (asked for, none listed); an owner types it to resolve past it */
  unknownRefundRequestKey?: string | null;
  /** zinc #125, card legs: "googlepay" | "applepay" when the refunded payment came through a wallet (card.last4 is then null for customers) */
  via?: string | null;
  /** @format date-time — zinc #125, card legs: when the refunded payment topped the wallet up */
  topUpAt?: string | null;
  /** zinc #125, card legs: short reference of the ONE payment this leg refunds */
  paymentRef?: string | null;
  /** pay by hand: how an admin paid this leg outside Airwallex ("paynow" | "bank" | "card_manual_refund"); null otherwise */
  handPaidVia?: string | null;
  /** pay by hand, admin callers only: the id of the admin who paid it (completedAt says when) */
  handPaidBy?: string | null;
  /** pay by hand step 1: an admin holds this part (Approve skips it, a cancel / reject is refused) */
  handHeld?: boolean;
  /** admin callers only: the id of the admin who holds it */
  handHeldBy?: string | null;
  /** admin callers only, HAND-ADDED (zinc #156 round 5): the way of paying the holder declared at Start ("paynow" | "bank" | "card_manual_refund"), stored with the hold; null on a legacy hold (any way: zinc decides) or no hold */
  handHoldPaidVia?: string | null;
  /**
   * admin callers only, HAND-ADDED (zinc, follow-up to #156): while a PayNow part is held, the server's own decision taken at Start
   * on whether this hold pays CARD money out as cash (true) or not (false). zinc follows this stored decision at submit, never the
   * slices as they are by then. null = not held, a card part, or a hold without it (a legacy hold, an older zinc): read the part
   * as it is now.
   */
  handHoldCardMoney?: boolean | null;
  /** @format date-time */
  handHeldAt?: string | null;
  /** @format date-time — a Processing part may only be paid by hand from this time on (a day after it was sent) */
  handPayableFrom?: string | null;
}

/** zinc #106: the reason an admin gives when claiming a failed card leg / resolving a late settlement. */
export interface LegNoteReq {
  note?: string | null;
}

/** HAND-ADDED (zinc #156 round 3): resolve-late-settlement; overrideRequestKey is the OWNER-ONLY override of an unknown refund */
export interface ResolveLateReq {
  note?: string | null;
  overrideRequestKey?: string | null;
}

/**
 * zinc #109: a refund or dispute on a deposit that zinc did not make. While one is unresolved and `freezes`,
 * the wallet behind it cannot withdraw. Resolving moves no money.
 */
export interface FundingLossRes {
  /** @format uuid */
  id: string;
  /** refund | dispute */
  kind: string;
  gatewayObjectId: string;
  paymentIntentId: string;
  /** @format uuid */
  paymentId?: string | null;
  /** @format uuid */
  walletId?: string | null;
  /** @format double */
  amount: number;
  currency: string;
  status: string;
  lastEventName: string;
  /** @format date-time */
  firstSeenAt: string;
  /** @format date-time */
  lastSeenAt: string;
  freezes: boolean;
  active: boolean;
  /** @format date-time */
  resolvedAt?: string | null;
  resolvedBy?: string | null;
  resolutionNote?: string | null;
}

export interface ResolveFundingLossReq {
  /** required, 1-4096 characters: how the loss was handled */
  note: string;
}

/** Wallet-pieces admin ledger (existing zinc endpoint; shape from zinc WalletPiecesDetails). */
export interface AdminWalletPieceRes {
  /** @format uuid */
  id: string;
  /** string name or numeric enum value */
  source: PieceSource | number;
  /** @format date-time */
  createdAt: string;
  /** @format double */
  original: number;
  /** @format double */
  usable: number;
  /** @format double */
  bookingReserve: number;
  /** @format double */
  withdrawReserve: number;
}

export interface AdminWalletPieceMovementRes {
  /** @format uuid */
  id: string;
  /** @format uuid */
  lotId: string;
  /** @format uuid */
  transactionId: string;
  from?: string | number | null;
  to?: string | number | null;
  /** @format double */
  amount: number;
  /** @format date-time */
  createdAt: string;
}

export interface AdminWalletPiecesRes {
  /** @format uuid */
  walletId: string;
  piecesBroken: boolean;
  balance: { usable: number; bookingReserve: number; withdrawReserve: number };
  pieces: AdminWalletPieceRes[];
  movements: AdminWalletPieceMovementRes[];
  /** @format int32 */
  nextMovementSkip?: number | null;
}

// ---------------------------------------------------------------------------
// HAND-ADDED (withdrawal-pieces API contract v2.0: single-source withdrawals)
// pending swagger regeneration. The customer withdraws from ONE source at a time:
// one card (refunded to it) or PayNow. Allocation inside the source is server-side.
// ---------------------------------------------------------------------------

export type WithdrawalSourceKind = 'card' | 'paynow';

export interface WithdrawalSourceRes {
  /** `card:<fingerprint>` | `wallet:<googlepay|applepay>:<brand>` | `card:<brand>-<last4>` | `intent:<payment intent id>` | `card` (every card, zinc #125) | `paynow` (opaque to argon) */
  key: string;
  kind: WithdrawalSourceKind;
  /** card sources only */
  card?: PieceCardRes | null;
  /** @format double — floored to cents */
  available: number;
  verified: boolean;
  /** @format date-time — card sources: the earliest moment part of it turns PayNow (too_old); null if n/a */
  availableUntil?: string | null;
  /** PayNow source: which kinds of money are in it */
  reasons?: PayNowReason[] | null;
  /** @format date-time — card sources: earliest top-up still in this source (zinc #122); null for PayNow / older zinc */
  firstTopUpAt?: string | null;
  /** @format date-time — card sources: latest top-up still in this source (zinc #122); null for PayNow / older zinc */
  lastTopUpAt?: string | null;
  /**
   * card sources: "googlepay" | "applepay" when the money came through a wallet (one source for every
   * payment, its device tokens carry their own last4); null for a plain card. Absent on older zinc.
   */
  via?: string | null;
  /** @format int32 — card sources: how many top-ups hold this source's money; null for PayNow / absent on older zinc */
  topUpCount?: number | null;
  /** card sources: where the money goes after `availableUntil` ("paynow"); absent on older zinc */
  afterAvailableUntil?: string | null;
}

export interface WithdrawalSourcesRes {
  /** @format date-time */
  syncedAt: string;
  verified: boolean;
  feeSpec: WithdrawalFeeSpecRes;
  /** SGD, zinc #115: the smallest withdrawal the server accepts; absent on older zinc (argon falls back to 1.00) */
  minWithdrawalAmount?: number | null;
  /** card sources ordered by their oldest piece, then the PayNow row (always present) */
  sources: WithdrawalSourceRes[];
  /**
   * zinc #125 "Back to card": every card source together (key `card`, card brand/last4 null). Quote / create
   * with source `card` split the amount over every card payment (oldest first, one refund per payment, each to
   * its own payment). Kept out of `sources`. Absent on older zinc: argon then shows one box per card.
   */
  allCards?: WithdrawalSourceRes | null;
}

export interface WithdrawalSourceQuoteReq {
  /** @format uuid — admins only, to act for a user */
  userId?: string | null;
  source: string;
  /** @format double — at most 2 decimal places */
  amount: number;
}

export interface CreateSourceWithdrawalReq {
  source: string;
  /** @format double — at most 2 decimal places */
  amount: number;
  quoteHash: string;
  /** client-generated UUID: the same key + same body replays the original withdrawal */
  clientRequestId: string;
  /** required iff source = paynow: the legal name registered with PayNow */
  payNowFullName?: string | null;
  /** required iff source = paynow: SG mobile */
  payNowPhone?: string | null;
}

export interface WithdrawalSourceRefRes {
  key: string;
  kind: WithdrawalSourceKind;
  card?: PieceCardRes | null;
}

// HAND-ADDED (zinc staff roles, owner decision !A174) pending swagger regeneration.
export interface MyRolesRes {
  userId: string;
  /** effective staff roles: Descope JWT roles ∪ zinc grants (owner ⇒ admin), lowercase */
  roles: string[];
  admin: boolean;
  owner: boolean;
}

export interface RoleGrantRes {
  /** @format uuid */
  id: string;
  userId: string;
  /** admin | owner */
  role: string;
  grantedBy: string;
  /** @format date-time */
  grantedAt: string;
  reason?: string | null;
  revokedBy?: string | null;
  /** @format date-time */
  revokedAt?: string | null;
  revokeReason?: string | null;
  active: boolean;
}

export interface RoleSightingRes {
  role: string;
  /** @format date-time */
  lastSeenAt: string;
}

export interface RoleMemberRes {
  userId: string;
  /** username / email are self-reported via the user sync (not verified) — userId is the identity */
  username?: string | null;
  email?: string | null;
  /** zinc grants — revocable from Argon */
  grants: RoleGrantRes[];
  /** roles seen on the user's Descope sign-in token (last 2 days) — only removable in Descope */
  jwtRoles: RoleSightingRes[];
  effectiveRoles: string[];
}

export interface GrantRoleReq {
  userId: string;
  role: string;
  reason?: string | null;
}

/**
 * HAND-ADDED (zinc admin audit trail, !A162) — one immutable row of the
 * owner-only admin money audit trail. Rows hold ids, amounts and enum words;
 * `reason` is the admin's own note. `type` is an open set (new event types ship
 * with zinc): argon renders unknown types by their raw name.
 */
export interface AdminAuditEventRes {
  id: string;
  /** @format int64 */
  seq: number;
  /** @format date-time */
  occurredAt: string;
  /** the JWT subject of whoever acted */
  actorId: string;
  /** admin | tin | user | system */
  actorKind: string;
  type: string;
  outcome: string;
  walletId?: string | null;
  userId?: string | null;
  withdrawalId?: string | null;
  legId?: string | null;
  ledgerTransactionId?: string | null;
  subjectId?: string | null;
  subjectKind?: string | null;
  /** @format double */
  amount?: number | null;
  /** @format double */
  fee?: number | null;
  /** credit | debit | none */
  direction: string;
  reason?: string | null;
  beneficiaryHash?: string | null;
  details: Record<string, string | null>;
}

/** HAND-ADDED (zinc admin audit trail): one newest-first page, keyset paged. */
export interface AdminAuditPageRes {
  items: AdminAuditEventRes[];
  /** pass back as `cursor` for the next page; null/absent on the last page @format int64 */
  nextCursor?: number | null;
}

/** HAND-ADDED (zinc cash float): sums over a set of wallets. */
export interface CashFloatTotalsRes {
  /** @format int32 */
  walletCount: number;
  /** @format int32 */
  usableWallets: number;
  /** @format int32 */
  withdrawingWallets: number;
  /** @format int32 */
  inBookingsWallets: number;
  /** @format int32 */
  anyMoneyWallets: number;
  /** @format double */
  usable: number;
  /** @format double */
  withdrawReserve: number;
  /** @format double */
  bookingReserve: number;
  /** @format double */
  total: number;
}

export interface CashFloatExclusionRes {
  userId: string;
  username?: string | null;
  email?: string | null;
  note: string;
  addedBy: string;
  /** @format date-time */
  addedAt: string;
  walletId?: string | null;
  /** @format double */
  usable: number;
  /** @format double */
  withdrawReserve: number;
  /** @format double */
  bookingReserve: number;
}

export interface CashFloatBalanceRes {
  currency: string;
  /** @format double */
  available: number;
  /** @format double */
  pending: number;
  /** @format double */
  total: number;
}

export interface AirwallexFloatRes {
  /** false: the gateway could not be read (the float is still right) */
  available: boolean;
  /** @format date-time */
  asOf?: string | null;
  balances: CashFloatBalanceRes[];
}

export interface CashFloatCoverRes {
  /** @format double */
  airwallexAvailable: number;
  /** @format double */
  owed: number;
  /** @format double */
  margin: number;
  covers: boolean;
}

export interface CashFloatRes {
  /** @format date-time */
  generatedAt: string;
  currency: string;
  customers: CashFloatTotalsRes;
  excluded: CashFloatTotalsRes;
  exclusions: CashFloatExclusionRes[];
  airwallex: AirwallexFloatRes;
  cover?: CashFloatCoverRes | null;
}

export interface ExcludeWalletReq {
  /** a user id or an email */
  identifier?: string | null;
  note?: string | null;
}

/**
 * HAND-ADDED (zinc approve-audit PR): GET admin/withdrawals/{id}/card-refund-preview — the exact card refunds an
 * old-style "back to card" Approve would start, planned by the same code Approve uses (read-only: it asks
 * Airwallex for the refunds already made, never writes). `card` is null when the payment's card is not stored;
 * `via` is "googlepay" | "applepay" for a phone-wallet payment (last4 is then the device's, not the card's).
 */
export interface CardRefundPreviewFragmentRes {
  /** @format uuid */
  paymentId: string;
  /** short reference of the payment */
  paymentRef: string;
  /** @format date-time — when the payment topped the wallet up */
  topUpAt: string;
  /** @format double */
  amount: number;
  card?: { brand?: string | null; last4?: string | null } | null;
  via?: string | null;
  /** how the payment was made: card (card, googlepay, applepay) / pay_now / unknown; absent on an older zinc */
  source?: string | null;
}

export interface CardRefundPreviewRes {
  /** @format uuid */
  withdrawalId: string;
  /** @format double */
  gross: number;
  /** @format double */
  fee: number;
  /** @format double */
  net: number;
  fragments: CardRefundPreviewFragmentRes[];
}

// ---------------------------------------------------------------------------
// HAND-ADDED (zinc GET api/v1/admin/withdrawals/list, docs/admin-withdrawal-list.md) pending swagger regeneration.
// The admin withdrawals list in ONE call: a page of rows with the customer, the money, every leg / refund and the
// card-window deadline. Admin only.
// ---------------------------------------------------------------------------

export interface AdminListUserRes {
  id: string;
  username: string;
}

/** old-style Pending back-to-card: a card payment the refund would go to (database estimate, no gateway) */
export interface AdminListPlannedCardRes {
  /** @format uuid */
  paymentId: string;
  paymentRef: string;
  /** @format date-time */
  topUpAt: string;
  amount: number;
  card?: PieceCardRes | null;
  via?: string | null;
  source: string;
}

export interface AdminListDeadlineRes {
  /** @format date-time — when the card window closes */
  at: string;
  /** rounded up; negative once closed */
  daysLeft: number;
  /** closed, or under 7 days left */
  urgent: boolean;
  closed: boolean;
  windowDays: number;
  /** pieces | legacy */
  basis: string;
}

export interface AdminWithdrawalListRowRes {
  principal: WithdrawalPrincipalRes;
  user: AdminListUserRes;
  /** @format uuid */
  walletId: string;
  amount: number;
  /** null while not known (an old-style payout's fee is set at approval) */
  fee?: number | null;
  net?: number | null;
  legs: WithdrawalLegRes[];
  refunds: WithdrawalRefundRes[];
  plannedCards: AdminListPlannedCardRes[];
  deadline?: AdminListDeadlineRes | null;
  /** card_window_urgent | card_window_closed */
  flags: string[];
}

export interface AdminWithdrawalListRes {
  total: number;
  limit: number;
  skip: number;
  rows: AdminWithdrawalListRowRes[];
}

/**
 * HAND-ADDED (zinc service switches, wire contract v2) pending swagger regeneration — swap these for the
 * generated types later. GET Service/switches (anonymous): what customers may do right now.
 */
export interface ServiceSwitchesRes {
  /** false = new top-ups are refused (409 `deposits_disabled`). A missing field means enabled. */
  depositsEnabled?: boolean | null;
  /** false = new bookings are refused (409 `bookings_disabled`). A missing field means enabled. */
  newBookingsEnabled?: boolean | null;
}

/** HAND-ADDED: one switch as the admin page shows it (a missing database row = enabled + nulls). */
export interface ServiceSwitchStateRes {
  enabled: boolean;
  /** ISO-8601 UTC */
  changedAt?: string | null;
  /** username, else user id */
  changedBy?: string | null;
  reason?: string | null;
}

export type ServiceSwitchKey = 'deposits' | 'new_bookings';

/** HAND-ADDED: one flip, newest first in the history. */
export interface ServiceSwitchHistoryItemRes {
  key: ServiceSwitchKey;
  enabled: boolean;
  action: 'paused' | 'resumed';
  /** ISO-8601 UTC */
  changedAt: string;
  changedBy: string;
  reason: string;
}

/** HAND-ADDED: GET Service/switches/history and the answer of PUT Service/switches/{key} (admins + owners). */
export interface ServiceSwitchesAdminRes {
  deposits: ServiceSwitchStateRes;
  newBookings: ServiceSwitchStateRes;
  history: ServiceSwitchHistoryItemRes[];
}

/** HAND-ADDED: PUT Service/switches/{key}. `reason` is required, 3-500 characters. */
export interface SetServiceSwitchReq {
  enabled: boolean;
  reason: string;
}
