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

import type {
  AirwallexEvent,
  AnnounceFeeReq,
  AnnouncementBroadcastRes,
  AnnouncementSendRes,
  BookingAnalysisRes,
  BookingAnalysisProfitBucketRes,
  BookingAnalysisPnlRowRes,
  BookingBoostPageRes,
  BookingBoostRes,
  BookingCountRes,
  BookingKtmbCheckRes,
  BookingTicketAfterRefundRes,
  CancelOverrideReq,
  BookingPrincipalRes,
  BookingQueueRes,
  BookingRes,
  BookingSearchCountRes,
  BookingStatRes,
  BookingTerminalPnlRowRes,
  TravelAnalysisBucketRes,
  CancelWithdrawalReq,
  FundingLossRes,
  LegNoteReq,
  ResolveLateReq,
  ResolveFundingLossReq,
  CapturedPaymentRes,
  CostPolicyPrincipalRes,
  CostPolicyReq,
  CostPrincipalRes,
  CostSlotSummaryRes,
  CostSummaryRes,
  CreateBookingReq,
  CreateCostReq,
  CreateDiscountReq,
  CreateMilestoneReq,
  CreatePassengerReq,
  CreatePaymentReq,
  CreatePaymentRes,
  CreateUserReq,
  CreateWithdrawalReq,
  DiscountPrincipalRes,
  ErrorInfo,
  FeeChangeRes,
  FeeRes,
  GatewayFeeSyncRes,
  KtmbCostChangeRes,
  KtmbCostRes,
  KtmbFxRateRes,
  KtmbFxRes,
  LatestScheduleRes,
  MaterializedCostRes,
  MilestoneRes,
  PassengerPrincipalRes,
  PassengerRes,
  BookingAvailabilityRes,
  ServiceSwitchesRes,
  ServiceSwitchesAdminRes,
  SetServiceSwitchReq,
  PaymentLimitsRes,
  PaymentPrincipalRes,
  PaymentRes,
  PriorityAccessRes,
  PriorityEligibilityRes,
  PrioritySettingsRes,
  RefundablePoolRes,
  RejectWithdrawalReq,
  ResyncCountRes,
  ResyncPaymentsReq,
  ResyncPaymentsRes,
  ScheduleBulkUpdateReq,
  SchedulePrincipalRes,
  ScheduleRecordReq,
  SetFeeReq,
  SetKtmbCostReq,
  SetKtmbFxReq,
  SetPrioritySettingsReq,
  SetWithdrawalSettingsReq,
  TimingPrincipalRes,
  TimingReq,
  TimingRes,
  TransactionPrincipalRes,
  TransactionRes,
  TransferReq,
  UpdateDiscountReq,
  UpdatePassengerReq,
  UpdateUserReq,
  UserExistRes,
  UserPartnerPnlRowRes,
  UserPrincipalRes,
  UserRes,
  UserWipeRes,
  WalletPrincipalRes,
  WalletRes,
  WithdrawalPrincipalRes,
  ApproveWithdrawalReq,
  WithdrawalRes,
  WithdrawalSettingsRes,
  WithdrawalPiecesRes,
  WithdrawalQuoteReq,
  WithdrawalQuoteRes,
  CreatePiecesWithdrawalReq,
  SetPayNowDetailsReq,
  AdminWalletPiecesRes,
  CardRefundPreviewRes,
  AdminWithdrawalListRes,
  WithdrawalSourcesRes,
  WithdrawalSourceQuoteReq,
  CreateSourceWithdrawalReq,
  MyRolesRes,
  RoleGrantRes,
  RoleMemberRes,
  AdminAuditEventRes,
  AdminAuditPageRes,
  CashFloatRes,
  CashFloatExclusionRes,
  ExcludeWalletReq,
  GrantRoleReq,
} from './data-contracts';
import { ContentType, HttpClient, type RequestParams } from './http-client';

export class Api<SecurityDataType = unknown> extends HttpClient<SecurityDataType> {
  /**
   * No description
   *
   * @tags Admin
   * @name VAdminInflowCreate
   * @request POST:/api/v{version}/Admin/inflow/{userId}
   * @secure
   */
  vAdminInflowCreate = (userId: string, version: string, data: TransferReq, params: RequestParams = {}) =>
    this.request<WalletPrincipalRes, any>({
      path: `/api/v${version}/Admin/inflow/${userId}`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Admin
   * @name VAdminOutflowCreate
   * @request POST:/api/v{version}/Admin/outflow/{userId}
   * @secure
   */
  vAdminOutflowCreate = (userId: string, version: string, data: TransferReq, params: RequestParams = {}) =>
    this.request<WalletPrincipalRes, any>({
      path: `/api/v${version}/Admin/outflow/${userId}`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Admin
   * @name VAdminPromoCreate
   * @request POST:/api/v{version}/Admin/promo/{userId}
   * @secure
   */
  vAdminPromoCreate = (userId: string, version: string, data: TransferReq, params: RequestParams = {}) =>
    this.request<WalletPrincipalRes, any>({
      path: `/api/v${version}/Admin/promo/${userId}`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * @description HAND-ADDED (zinc fix/airwallex-background-rate-limit) pending
   * swagger regeneration. How many stored payments the "credited" resync scope
   * would look at: rows whose wallet was credited but whose stored status went
   * backwards (OnlyAdmin).
   *
   * @tags Admin
   * @name VAdminPaymentsResyncCreditedCountList
   * @request GET:/api/v{version}/Admin/payments/resync/credited/count
   * @secure
   */
  vAdminPaymentsResyncCreditedCountList = (version: string, params: RequestParams = {}) =>
    this.request<ResyncCountRes, any>({
      path: `/api/v${version}/Admin/payments/resync/credited/count`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * @description HAND-ADDED pending swagger regeneration. Reconcile stored
   * payments against Airwallex (GET only) and repair rows an out-of-order
   * webhook regressed. dryRun (default) returns the plan plus a confirmToken;
   * applying needs dryRun=false AND that token, for the same scope / cursor /
   * pageSize, at most 30 minutes old (409 otherwise). OnlyAdmin.
   *
   * @tags Admin
   * @name VAdminPaymentsResyncCreate
   * @request POST:/api/v{version}/Admin/payments/resync
   * @secure
   */
  vAdminPaymentsResyncCreate = (version: string, data: ResyncPaymentsReq, params: RequestParams = {}) =>
    this.request<ResyncPaymentsRes, any>({
      path: `/api/v${version}/Admin/payments/resync`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Announcement
   * @name VAnnouncementFeeCreate
   * @request POST:/api/v{version}/Announcement/fee
   * @secure
   */
  vAnnouncementFeeCreate = (version: string, data: AnnounceFeeReq, params: RequestParams = {}) =>
    this.request<AnnouncementBroadcastRes, any>({
      path: `/api/v${version}/Announcement/fee`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Announcement
   * @name VAnnouncementFeeCreate2
   * @request POST:/api/v{version}/Announcement/fee/{userId}
   * @originalName vAnnouncementFeeCreate
   * @duplicate
   * @secure
   */
  vAnnouncementFeeCreate2 = (userId: string, version: string, data: AnnounceFeeReq, params: RequestParams = {}) =>
    this.request<AnnouncementSendRes, any>({
      path: `/api/v${version}/Announcement/fee/${userId}`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingDetail
   * @request GET:/api/v{version}/Booking
   * @secure
   */
  vBookingDetail = (
    version: string,
    query?: {
      Date?: string;
      Direction?: string;
      Status?: string;
      Time?: string;
      UserId?: string;
      PassportNumber?: string;
      PassengerName?: string;
      SortBy?: string;
      /** @format int32 */
      Limit?: number;
      /** @format int32 */
      Skip?: number;
    },
    params: RequestParams = {},
  ) =>
    this.request<BookingPrincipalRes[], any>({
      path: `/api/v${version}/Booking`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingSearchCountDetail
   * @request GET:/api/v{version}/Booking/search/count
   * @secure
   */
  vBookingSearchCountDetail = (
    version: string,
    query?: {
      Date?: string;
      Direction?: string;
      Status?: string;
      Time?: string;
      UserId?: string;
      PassportNumber?: string;
      PassengerName?: string;
      SortBy?: string;
      /** @format int32 */
      Limit?: number;
      /** @format int32 */
      Skip?: number;
    },
    params: RequestParams = {},
  ) =>
    this.request<BookingSearchCountRes, any>({
      path: `/api/v${version}/Booking/search/count`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingStatsDetail
   * @request GET:/api/v{version}/Booking/stats
   * @secure
   */
  vBookingStatsDetail = (
    version: string,
    query?: {
      after?: string;
      before?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<BookingStatRes[], any>({
      path: `/api/v${version}/Booking/stats`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc PR #37) pending swagger regeneration — sales/revenue
   * analysis for the admin Analysis page (OnlyAdmin). After/Before are
   * dd-MM-yyyy, inclusive, on the SGT calendar date of completion.
   *
   * @tags Booking
   * @name VBookingAnalysisDetail
   * @request GET:/api/v{version}/Booking/analysis
   * @secure
   */
  vBookingAnalysisDetail = (
    version: string,
    query?: {
      After?: string;
      Before?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<BookingAnalysisRes, any>({
      path: `/api/v${version}/Booking/analysis`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc PR #39) pending swagger regeneration — the boost
   * ledger, newest first, paginated (OnlyAdmin; Limit ≤ 200). After/Before
   * are dd-MM-yyyy on the SGT calendar date of the boost.
   *
   * @tags Booking
   * @name VBookingAnalysisBoostsDetail
   * @request GET:/api/v{version}/Booking/analysis/boosts
   * @secure
   */
  vBookingAnalysisBoostsDetail = (
    version: string,
    query?: {
      After?: string;
      Before?: string;
      /** @format int32 */
      Limit?: number;
      /** @format int32 */
      Skip?: number;
    },
    params: RequestParams = {},
  ) =>
    this.request<BookingBoostPageRes, any>({
      path: `/api/v${version}/Booking/analysis/boosts`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc travel-date analysis) pending swagger regeneration —
   * how many tickets were SECURED for each travel date in the range, bucketed
   * into 6-hour quarters of the day (00–06, 06–12, 12–18, 18–24). After/Before
   * are dd-MM-yyyy, inclusive, on the SGT calendar date of TRAVEL (not
   * completion); only non-empty buckets are returned (OnlyAdmin).
   *
   * @tags Booking
   * @name VBookingAnalysisTravelDetail
   * @request GET:/api/v{version}/Booking/analysis/travel
   * @secure
   */
  vBookingAnalysisTravelDetail = (
    version: string,
    query?: {
      After?: string;
      Before?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<TravelAnalysisBucketRes[], any>({
      path: `/api/v${version}/Booking/analysis/travel`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc profit by travel day) pending swagger regeneration —
   * profit-per-6h-bucket view of COMPLETED bookings grouped by SGT TRAVEL
   * date (both directions merged). Only non-empty buckets are returned; the
   * UI zero-fills absent ones. Both revenue and cost are SGD. After/Before
   * are dd-MM-yyyy, inclusive, on the SGT calendar date of TRAVEL. OnlyAdmin.
   *
   * @tags Booking
   * @name VBookingAnalysisProfitDetail
   * @request GET:/api/v{version}/Booking/analysis/profit
   * @secure
   */
  vBookingAnalysisProfitDetail = (
    version: string,
    query?: {
      After?: string;
      Before?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<BookingAnalysisProfitBucketRes[], any>({
      path: `/api/v${version}/Booking/analysis/profit`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc P&L tab) pending swagger regeneration — monthly P&L
   * rollup (deposits, withdrawals + their fee income, gateway fees,
   * ticket revenue, KTMB cost) sorted ascending by month. After/Before are
   * dd-MM-yyyy, inclusive, on the SGT completion calendar. Only months with
   * activity are returned; the UI zero-fills gaps. gatewayFees may be 0
   * while the Airwallex fee backfill is still running. OnlyAdmin.
   *
   * @tags Booking
   * @name VBookingAnalysisPnlDetail
   * @request GET:/api/v{version}/Booking/analysis/pnl
   * @secure
   */
  vBookingAnalysisPnlDetail = (
    version: string,
    query?: {
      After?: string;
      Before?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<BookingAnalysisPnlRowRes[], any>({
      path: `/api/v${version}/Booking/analysis/pnl`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc terminal P&L, 1.62.x) pending swagger regeneration —
   * terminal-event monthly P&L: profit recognized when money reaches a
   * terminal state (completed booking, terminated booking, paid-out
   * withdrawal), with every deposited dollar carrying its gateway-fee share
   * via the month's blended gwRate. After/Before are dd-MM-yyyy, inclusive,
   * on the SGT calendar. Sorted ascending by month; empty months are
   * omitted and the UI zero-fills gaps. OnlyAdmin.
   *
   * @tags Booking
   * @name VBookingPnlTerminalDetail
   * @request GET:/api/v{version}/Booking/pnl/terminal
   * @secure
   */
  vBookingPnlTerminalDetail = (
    version: string,
    query?: {
      After?: string;
      Before?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<BookingTerminalPnlRowRes[], any>({
      path: `/api/v${version}/Booking/pnl/terminal`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc PR #39) pending swagger regeneration — the KTMB ticket
   * cost in effect right now per direction + queued future changes
   * (AdminOrTin).
   *
   * @tags Booking
   * @name VBookingKtmbCostCurrentDetail
   * @request GET:/api/v{version}/Booking/ktmb-cost/current
   * @secure
   */
  vBookingKtmbCostCurrentDetail = (version: string, params: RequestParams = {}) =>
    this.request<KtmbCostRes, any>({
      path: `/api/v${version}/Booking/ktmb-cost/current`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc PR #39) pending swagger regeneration — queue a
   * per-direction KTMB cost change, immediate when effectiveAt is omitted
   * (OnlyAdmin; insert-only, effective-dated like the withdrawal fee queue).
   *
   * @tags Booking
   * @name VBookingKtmbCostCreate
   * @request POST:/api/v{version}/Booking/ktmb-cost
   * @secure
   */
  vBookingKtmbCostCreate = (version: string, data: SetKtmbCostReq, params: RequestParams = {}) =>
    this.request<KtmbCostChangeRes, any>({
      path: `/api/v${version}/Booking/ktmb-cost`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc ktmb actual cost) pending swagger regeneration — the
   * current MYR→SGD FX rate (SGD per 1 MYR) plus recent rate rows, used to
   * convert each booking's actual recorded KTMB cost into SGD (AdminOrTin).
   *
   * @tags Booking
   * @name VBookingKtmbFxDetail
   * @request GET:/api/v{version}/Booking/ktmb-fx
   * @secure
   */
  vBookingKtmbFxDetail = (version: string, params: RequestParams = {}) =>
    this.request<KtmbFxRes, any>({
      path: `/api/v${version}/Booking/ktmb-fx`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc ktmb actual cost) pending swagger regeneration — insert
   * a new MYR→SGD FX rate (SGD per 1 MYR, rate > 0), immediate when
   * effectiveAt is omitted (OnlyAdmin; insert-only, effective-dated like the
   * KTMB cost queue).
   *
   * @tags Booking
   * @name VBookingKtmbFxCreate
   * @request POST:/api/v{version}/Booking/ktmb-fx
   * @secure
   */
  vBookingKtmbFxCreate = (version: string, data: SetKtmbFxReq, params: RequestParams = {}) =>
    this.request<KtmbFxRateRes, any>({
      path: `/api/v${version}/Booking/ktmb-fx`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingRefundDetail
   * @request GET:/api/v{version}/Booking/refund
   * @secure
   */
  vBookingRefundDetail = (version: string, params: RequestParams = {}) =>
    this.request<BookingPrincipalRes[], any>({
      path: `/api/v${version}/Booking/refund`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingRecoveringCreate
   * @request POST:/api/v{version}/Booking/recovering/{id}
   * @secure
   */
  vBookingRecoveringCreate = (id: string, version: string, params: RequestParams = {}) =>
    this.request<BookingPrincipalRes, any>({
      path: `/api/v${version}/Booking/recovering/${id}`,
      method: 'POST',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingDuplicateCreate
   * @request POST:/api/v{version}/Booking/duplicate/{id}
   * @secure
   */
  vBookingDuplicateCreate = (id: string, version: string, params: RequestParams = {}) =>
    this.request<BookingPrincipalRes, any>({
      path: `/api/v${version}/Booking/duplicate/${id}`,
      method: 'POST',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingManualInterventionCreate
   * @request POST:/api/v{version}/Booking/manual-intervention/{id}
   * @secure
   */
  vBookingManualInterventionCreate = (id: string, version: string, params: RequestParams = {}) =>
    this.request<BookingPrincipalRes, any>({
      path: `/api/v${version}/Booking/manual-intervention/${id}`,
      method: 'POST',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingReserveDetail
   * @request GET:/api/v{version}/Booking/reserve/{Direction}/{Date}/{Time}
   * @secure
   */
  vBookingReserveDetail = (
    date: string,
    direction: string,
    time: string,
    version: string,
    params: RequestParams = {},
  ) =>
    this.request<BookingPrincipalRes, any>({
      path: `/api/v${version}/Booking/reserve/${direction}/${date}/${time}`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingDetail2
   * @request GET:/api/v{version}/Booking/{id}
   * @originalName vBookingDetail
   * @duplicate
   * @secure
   */
  vBookingDetail2 = (
    id: string,
    version: string,
    query?: {
      userId?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<BookingRes, any>({
      path: `/api/v${version}/Booking/${id}`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingKtmbCheckAfterRefundList
   * @request GET:/api/v{version}/Booking/ktmb-check/after-refund
   * @secure
   */
  vBookingKtmbCheckAfterRefundList = (version: string, params: RequestParams = {}) =>
    this.request<BookingTicketAfterRefundRes[], any>({
      path: `/api/v${version}/Booking/ktmb-check/after-refund`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingKtmbCheckDetail
   * @request GET:/api/v{version}/Booking/{id}/ktmb-check
   * @secure
   */
  vBookingKtmbCheckDetail = (id: string, version: string, params: RequestParams = {}) =>
    this.request<BookingKtmbCheckRes, any>({
      path: `/api/v${version}/Booking/${id}/ktmb-check`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingKtmbCheckCreate
   * @request POST:/api/v{version}/Booking/{id}/ktmb-check
   * @secure
   */
  vBookingKtmbCheckCreate = (id: string, version: string, params: RequestParams = {}) =>
    this.request<BookingKtmbCheckRes, any>({
      path: `/api/v${version}/Booking/${id}/ktmb-check`,
      method: 'POST',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingQueueDetail
   * @request GET:/api/v{version}/Booking/{id}/queue
   * @secure
   */
  vBookingQueueDetail = (
    id: string,
    version: string,
    query?: {
      userId?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<BookingQueueRes, any>({
      path: `/api/v${version}/Booking/${id}/queue`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc PR #42): booking-scoped priority eligibility — hour
   * policies evaluated against the timeslot's departure, plus slotCap /
   * slotsLeft when a cap is configured.
   *
   * @tags Booking
   * @name VBookingPriorityEligibilityDetail2
   * @request GET:/api/v{version}/Booking/{id}/priority/eligibility
   * @secure
   */
  vBookingPriorityEligibilityDetail2 = (
    id: string,
    version: string,
    query?: {
      userId?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<PriorityEligibilityRes, any>({
      path: `/api/v${version}/Booking/${id}/priority/eligibility`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingCompleteCreate
   * @request POST:/api/v{version}/Booking/complete/{id}
   * @secure
   */
  vBookingCompleteCreate = (
    id: string,
    version: string,
    data: {
      /** @format binary */
      file?: File;
    },
    query?: {
      bookingNo?: string;
      ticketNo?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<BookingPrincipalRes, any>({
      path: `/api/v${version}/Booking/complete/${id}`,
      method: 'POST',
      query: query,
      body: data,
      secure: true,
      type: ContentType.FormData,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingCompleteNoCollectCreate
   * @request POST:/api/v{version}/Booking/complete-no-collect/{id}
   * @secure
   */
  vBookingCompleteNoCollectCreate = (
    id: string,
    version: string,
    data: {
      /** @format binary */
      file?: File;
    },
    query?: {
      bookingNo?: string;
      ticketNo?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<BookingPrincipalRes, any>({
      path: `/api/v${version}/Booking/complete-no-collect/${id}`,
      method: 'POST',
      query: query,
      body: data,
      secure: true,
      type: ContentType.FormData,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc service switches) pending swagger regeneration —
   * whether customers can start new bookings (any signed-in caller).
   *
   * @tags Booking
   * @name VBookingAvailabilityList
   * @request GET:/api/v{version}/Booking/availability
   * @secure
   */
  vBookingAvailabilityList = (version: string, params: RequestParams = {}) =>
    this.request<BookingAvailabilityRes, any>({
      path: `/api/v${version}/Booking/availability`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingCountsDetail
   * @request GET:/api/v{version}/Booking/counts
   * @secure
   */
  vBookingCountsDetail = (version: string, params: RequestParams = {}) =>
    this.request<BookingCountRes[], any>({
      path: `/api/v${version}/Booking/counts`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingCountsDetail2
   * @request GET:/api/v{version}/Booking/counts/{Direction}/{Date}
   * @originalName vBookingCountsDetail
   * @duplicate
   * @secure
   */
  vBookingCountsDetail2 = (date: string, direction: string, version: string, params: RequestParams = {}) =>
    this.request<BookingCountRes[], any>({
      path: `/api/v${version}/Booking/counts/${direction}/${date}`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingBuyingCreate
   * @request POST:/api/v{version}/Booking/buying/{id}
   * @secure
   */
  vBookingBuyingCreate = (id: string, version: string, params: RequestParams = {}) =>
    this.request<BookingPrincipalRes, any>({
      path: `/api/v${version}/Booking/buying/${id}`,
      method: 'POST',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingRevertCreate
   * @request POST:/api/v{version}/Booking/revert/{id}
   * @secure
   */
  vBookingRevertCreate = (
    id: string,
    version: string,
    query?: {
      force?: boolean;
    },
    params: RequestParams = {},
  ) =>
    this.request<BookingPrincipalRes, any>({
      path: `/api/v${version}/Booking/revert/${id}`,
      method: 'POST',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingRefundCreate
   * @request POST:/api/v{version}/Booking/refund/{id}
   * @secure
   */
  vBookingRefundCreate = (id: string, version: string, params: RequestParams = {}) =>
    this.request<BookingPrincipalRes, any>({
      path: `/api/v${version}/Booking/refund/${id}`,
      method: 'POST',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingPurchaseCreate
   * @request POST:/api/v{version}/Booking/{userId}/purchase
   * @secure
   */
  vBookingPurchaseCreate = (userId: string, version: string, data: CreateBookingReq, params: RequestParams = {}) =>
    this.request<BookingPrincipalRes, any>({
      path: `/api/v${version}/Booking/${userId}/purchase`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingCancelOverrideCreate
   * @request POST:/api/v{version}/Booking/cancel-override/{id}
   * @secure
   */
  vBookingCancelOverrideCreate = (id: string, version: string, data: CancelOverrideReq, params: RequestParams = {}) =>
    this.request<BookingPrincipalRes, any>({
      path: `/api/v${version}/Booking/cancel-override/${id}`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingCancelCreate
   * @request POST:/api/v{version}/Booking/cancel/{id}
   * @secure
   */
  vBookingCancelCreate = (
    id: string,
    version: string,
    query?: {
      userId?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<BookingPrincipalRes, any>({
      path: `/api/v${version}/Booking/cancel/${id}`,
      method: 'POST',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingTerminateCreate
   * @request POST:/api/v{version}/Booking/terminate/{id}
   * @secure
   */
  vBookingTerminateCreate = (
    id: string,
    version: string,
    query?: {
      userId?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<BookingPrincipalRes, any>({
      path: `/api/v${version}/Booking/terminate/${id}`,
      method: 'POST',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc slot-aware eligibility) pending swagger regeneration —
   * optional slot context (Direction WToJ|JToW, Date dd-MM-yyyy, Time
   * HH:mm:ss, all three together or none) so hour-bounded policies and the
   * slot cap apply to the timeslot about to be purchased.
   *
   * @tags Booking
   * @name VBookingPriorityEligibilityDetail
   * @request GET:/api/v{version}/Booking/priority/eligibility
   * @secure
   */
  vBookingPriorityEligibilityDetail = (
    version: string,
    query?: {
      Direction?: string;
      Date?: string;
      Time?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<PriorityEligibilityRes, any>({
      path: `/api/v${version}/Booking/priority/eligibility`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingPrioritySettingsDetail
   * @request GET:/api/v{version}/Booking/priority/settings
   * @secure
   */
  vBookingPrioritySettingsDetail = (version: string, params: RequestParams = {}) =>
    this.request<PrioritySettingsRes, any>({
      path: `/api/v${version}/Booking/priority/settings`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingPrioritySettingsCreate
   * @request POST:/api/v{version}/Booking/priority/settings
   * @secure
   */
  vBookingPrioritySettingsCreate = (version: string, data: SetPrioritySettingsReq, params: RequestParams = {}) =>
    this.request<PrioritySettingsRes, any>({
      path: `/api/v${version}/Booking/priority/settings`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingPriorityAccessDetail
   * @request GET:/api/v{version}/Booking/priority/access
   * @secure
   */
  vBookingPriorityAccessDetail = (version: string, params: RequestParams = {}) =>
    this.request<PriorityAccessRes[], any>({
      path: `/api/v${version}/Booking/priority/access`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingPriorityAccessCreate
   * @request POST:/api/v{version}/Booking/priority/access/{userId}
   * @secure
   */
  vBookingPriorityAccessCreate = (userId: string, version: string, params: RequestParams = {}) =>
    this.request<PriorityAccessRes, any>({
      path: `/api/v${version}/Booking/priority/access/${userId}`,
      method: 'POST',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingPriorityAccessDelete
   * @request DELETE:/api/v{version}/Booking/priority/access/{userId}
   * @secure
   */
  vBookingPriorityAccessDelete = (userId: string, version: string, params: RequestParams = {}) =>
    this.request<void, any>({
      path: `/api/v${version}/Booking/priority/access/${userId}`,
      method: 'DELETE',
      secure: true,
      ...params,
    });
  /**
   * No description
   *
   * @tags Booking
   * @name VBookingPrioritizeCreate
   * @request POST:/api/v{version}/Booking/{id}/prioritize
   * @secure
   */
  vBookingPrioritizeCreate = (
    id: string,
    version: string,
    query?: {
      userId?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<BookingPrincipalRes, any>({
      path: `/api/v${version}/Booking/${id}/prioritize`,
      method: 'POST',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc free admin boost): admin only; slots left for a gift, whatever the customer's own rules say
   *
   * @tags Booking
   * @name VBookingPrioritizeFreeDetail
   * @request GET:/api/v{version}/Booking/{id}/prioritize/free
   * @secure
   */
  vBookingPrioritizeFreeDetail = (id: string, version: string, params: RequestParams = {}) =>
    this.request<PriorityEligibilityRes, any>({
      path: `/api/v${version}/Booking/${id}/prioritize/free`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc free admin boost): admin only; the customer pays nothing
   *
   * @tags Booking
   * @name VBookingPrioritizeFreeCreate
   * @request POST:/api/v{version}/Booking/{id}/prioritize/free
   * @secure
   */
  vBookingPrioritizeFreeCreate = (id: string, version: string, params: RequestParams = {}) =>
    this.request<BookingPrincipalRes, any>({
      path: `/api/v${version}/Booking/${id}/prioritize/free`,
      method: 'POST',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc free admin boost): admin only; the booking's own row of the boost ledger, 404 when not boosted
   *
   * @tags Booking
   * @name VBookingBoostDetail
   * @request GET:/api/v{version}/Booking/{id}/boost
   * @secure
   */
  vBookingBoostDetail = (id: string, version: string, params: RequestParams = {}) =>
    this.request<BookingBoostRes, any>({
      path: `/api/v${version}/Booking/${id}/boost`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Cost
   * @name VCostDetail
   * @request GET:/api/v{version}/Cost
   * @secure
   */
  vCostDetail = (version: string, params: RequestParams = {}) =>
    this.request<CostPrincipalRes[], any>({
      path: `/api/v${version}/Cost`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Cost
   * @name VCostCreate
   * @request POST:/api/v{version}/Cost
   * @secure
   */
  vCostCreate = (version: string, data: CreateCostReq, params: RequestParams = {}) =>
    this.request<CostPrincipalRes, any>({
      path: `/api/v${version}/Cost`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Cost
   * @name VCostCurrentDetail
   * @request GET:/api/v{version}/Cost/current
   * @secure
   */
  vCostCurrentDetail = (version: string, params: RequestParams = {}) =>
    this.request<CostPrincipalRes, any>({
      path: `/api/v${version}/Cost/current`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Cost
   * @name VCostSelfDetail
   * @request GET:/api/v{version}/Cost/self
   * @secure
   */
  vCostSelfDetail = (version: string, params: RequestParams = {}) =>
    this.request<MaterializedCostRes, any>({
      path: `/api/v${version}/Cost/self`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Cost
   * @name VCostSummaryDetail
   * @request GET:/api/v{version}/Cost/summary
   * @secure
   */
  vCostSummaryDetail = (
    version: string,
    query?: {
      Date?: string;
      Time?: string;
      Direction?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<CostSummaryRes, any>({
      path: `/api/v${version}/Cost/summary`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Cost
   * @name VCostSummaryBatchDetail
   * @request GET:/api/v{version}/Cost/summary/batch
   * @secure
   */
  vCostSummaryBatchDetail = (
    version: string,
    query?: {
      Date?: string;
      Direction?: string;
      /** comma-separated HH:mm:ss list, 1-100 entries */
      Times?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<CostSlotSummaryRes[], any>({
      path: `/api/v${version}/Cost/summary/batch`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Cost
   * @name VCostPoliciesDetail
   * @request GET:/api/v{version}/Cost/policies
   * @secure
   */
  vCostPoliciesDetail = (version: string, params: RequestParams = {}) =>
    this.request<CostPolicyPrincipalRes[], any>({
      path: `/api/v${version}/Cost/policies`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Cost
   * @name VCostPoliciesCreate
   * @request POST:/api/v{version}/Cost/policies
   * @secure
   */
  vCostPoliciesCreate = (version: string, data: CostPolicyReq, params: RequestParams = {}) =>
    this.request<CostPolicyPrincipalRes, any>({
      path: `/api/v${version}/Cost/policies`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Cost
   * @name VCostPoliciesUpdate
   * @request PUT:/api/v{version}/Cost/policies/{id}
   * @secure
   */
  vCostPoliciesUpdate = (id: string, version: string, data: CostPolicyReq, params: RequestParams = {}) =>
    this.request<CostPolicyPrincipalRes, any>({
      path: `/api/v${version}/Cost/policies/${id}`,
      method: 'PUT',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Cost
   * @name VCostPoliciesDelete
   * @request DELETE:/api/v{version}/Cost/policies/{id}
   * @secure
   */
  vCostPoliciesDelete = (id: string, version: string, params: RequestParams = {}) =>
    this.request<void, any>({
      path: `/api/v${version}/Cost/policies/${id}`,
      method: 'DELETE',
      secure: true,
      ...params,
    });
  /**
   * No description
   *
   * @tags Discount
   * @name VDiscountDetail
   * @request GET:/api/v{version}/Discount
   * @secure
   */
  vDiscountDetail = (
    version: string,
    query?: {
      Search?: string;
      DiscountType?: string;
      MatchMode?: string;
      MatchTarget?: string[];
      Disabled?: boolean;
    },
    params: RequestParams = {},
  ) =>
    this.request<DiscountPrincipalRes[], any>({
      path: `/api/v${version}/Discount`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Discount
   * @name VDiscountCreate
   * @request POST:/api/v{version}/Discount
   * @secure
   */
  vDiscountCreate = (version: string, data: CreateDiscountReq, params: RequestParams = {}) =>
    this.request<DiscountPrincipalRes, any>({
      path: `/api/v${version}/Discount`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Discount
   * @name VDiscountDetail2
   * @request GET:/api/v{version}/Discount/{id}
   * @originalName vDiscountDetail
   * @duplicate
   * @secure
   */
  vDiscountDetail2 = (id: string, version: string, params: RequestParams = {}) =>
    this.request<DiscountPrincipalRes, any>({
      path: `/api/v${version}/Discount/${id}`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Discount
   * @name VDiscountUpdate
   * @request PUT:/api/v{version}/Discount/{id}
   * @secure
   */
  vDiscountUpdate = (id: string, version: string, data: UpdateDiscountReq, params: RequestParams = {}) =>
    this.request<DiscountPrincipalRes, any>({
      path: `/api/v${version}/Discount/${id}`,
      method: 'PUT',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Discount
   * @name VDiscountDelete
   * @request DELETE:/api/v{version}/Discount/{id}
   * @secure
   */
  vDiscountDelete = (id: string, version: string, params: RequestParams = {}) =>
    this.request<void, any>({
      path: `/api/v${version}/Discount/${id}`,
      method: 'DELETE',
      secure: true,
      ...params,
    });
  /**
   * No description
   *
   * @tags Milestone
   * @name VMilestoneList
   * @request GET:/api/v{version}/Milestone
   * @secure
   */
  vMilestoneList = (version: string, params: RequestParams = {}) =>
    this.request<MilestoneRes[], any>({
      path: `/api/v${version}/Milestone`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Milestone
   * @name VMilestoneCreate
   * @request POST:/api/v{version}/Milestone
   * @secure
   */
  vMilestoneCreate = (version: string, data: CreateMilestoneReq, params: RequestParams = {}) =>
    this.request<MilestoneRes, any>({
      path: `/api/v${version}/Milestone`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Milestone
   * @name VMilestoneDelete
   * @request DELETE:/api/v{version}/Milestone/{id}
   * @secure
   */
  vMilestoneDelete = (id: string, version: string, params: RequestParams = {}) =>
    this.request<MilestoneRes, any>({
      path: `/api/v${version}/Milestone/${id}`,
      method: 'DELETE',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Passenger
   * @name VPassengerDetail
   * @request GET:/api/v{version}/Passenger
   * @secure
   */
  vPassengerDetail = (
    version: string,
    query?: {
      UserId?: string;
      Name?: string;
      /** @format int32 */
      Limit?: number;
      /** @format int32 */
      Skip?: number;
    },
    params: RequestParams = {},
  ) =>
    this.request<PassengerPrincipalRes[], any>({
      path: `/api/v${version}/Passenger`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Passenger
   * @name VPassengerDetail2
   * @request GET:/api/v{version}/Passenger/{userId}/{id}
   * @originalName vPassengerDetail
   * @duplicate
   * @secure
   */
  vPassengerDetail2 = (userId: string, id: string, version: string, params: RequestParams = {}) =>
    this.request<PassengerRes, any>({
      path: `/api/v${version}/Passenger/${userId}/${id}`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Passenger
   * @name VPassengerCreate
   * @request POST:/api/v{version}/Passenger/{userId}
   * @secure
   */
  vPassengerCreate = (userId: string, version: string, data: CreatePassengerReq, params: RequestParams = {}) =>
    this.request<PassengerPrincipalRes, any>({
      path: `/api/v${version}/Passenger/${userId}`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Passenger
   * @name VPassengerUpdate
   * @request PUT:/api/v{version}/Passenger/{id}
   * @secure
   */
  vPassengerUpdate = (
    id: string,
    version: string,
    data: UpdatePassengerReq,
    query?: {
      userId?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<PassengerPrincipalRes, any>({
      path: `/api/v${version}/Passenger/${id}`,
      method: 'PUT',
      query: query,
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Passenger
   * @name VPassengerDelete
   * @request DELETE:/api/v{version}/Passenger/{id}
   * @secure
   */
  vPassengerDelete = (
    id: string,
    version: string,
    query?: {
      userId?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<void, any>({
      path: `/api/v${version}/Passenger/${id}`,
      method: 'DELETE',
      query: query,
      secure: true,
      ...params,
    });
  /**
   * No description
   *
   * @tags Payment
   * @name VPaymentDetail
   * @request GET:/api/v{version}/Payment
   * @secure
   */
  vPaymentDetail = (
    version: string,
    query?: {
      /** @format uuid */
      Id?: string;
      /** @format uuid */
      WalletId?: string;
      /** @format uuid */
      TransactionId?: string;
      Reference?: string;
      Gateway?: string;
      /** @format double */
      Min?: number;
      /** @format double */
      Max?: number;
      CreatedBefore?: string;
      CreatedAfter?: string;
      LastUpdatedBefore?: string;
      LastUpdatedAfter?: string;
      Status?: string;
      /** @format int32 */
      Limit?: number;
      /** @format int32 */
      Skip?: number;
    },
    params: RequestParams = {},
  ) =>
    this.request<PaymentPrincipalRes[], any>({
      path: `/api/v${version}/Payment`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc PR #37) pending swagger regeneration — payment intents
   * that captured money in the (inclusive SGT date) range, newest first,
   * capped at 100 (OnlyAdmin). After/Before are dd-MM-yyyy.
   *
   * @tags Payment
   * @name VPaymentCapturedDetail
   * @request GET:/api/v{version}/Payment/captured
   * @secure
   */
  vPaymentCapturedDetail = (
    version: string,
    query?: {
      After?: string;
      Before?: string;
      /** @format int32 */
      Limit?: number;
    },
    params: RequestParams = {},
  ) =>
    this.request<CapturedPaymentRes[], any>({
      path: `/api/v${version}/Payment/captured`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc PR #39) pending swagger regeneration — pull Airwallex's
   * own fees for the range's captured intents into the analysis store
   * (AdminOrTin). After/Before are dd-MM-yyyy; fees post with delay, so
   * `missing` intents may resolve on a later sync; hasMore = run again.
   *
   * @tags Payment
   * @name VPaymentGatewayFeesSyncCreate
   * @request POST:/api/v{version}/Payment/gateway-fees/sync
   * @secure
   */
  vPaymentGatewayFeesSyncCreate = (
    version: string,
    query?: {
      After?: string;
      Before?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<GatewayFeeSyncRes, any>({
      path: `/api/v${version}/Payment/gateway-fees/sync`,
      method: 'POST',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Payment
   * @name VPaymentIdDetail
   * @request GET:/api/v{version}/Payment/id/{id}
   * @secure
   */
  vPaymentIdDetail = (id: string, version: string, params: RequestParams = {}) =>
    this.request<PaymentRes, any>({
      path: `/api/v${version}/Payment/id/${id}`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Payment
   * @name VPaymentIdDelete
   * @request DELETE:/api/v{version}/Payment/id/{id}
   * @secure
   */
  vPaymentIdDelete = (id: string, version: string, params: RequestParams = {}) =>
    this.request<PaymentRes, any>({
      path: `/api/v${version}/Payment/id/${id}`,
      method: 'DELETE',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Payment
   * @name VPaymentReferenceDetail
   * @request GET:/api/v{version}/Payment/reference/{reference}
   * @secure
   */
  vPaymentReferenceDetail = (reference: string, version: string, params: RequestParams = {}) =>
    this.request<PaymentRes, any>({
      path: `/api/v${version}/Payment/reference/${reference}`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Payment
   * @name VPaymentReferenceDelete
   * @request DELETE:/api/v{version}/Payment/reference/{reference}
   * @secure
   */
  vPaymentReferenceDelete = (reference: string, version: string, params: RequestParams = {}) =>
    this.request<PaymentRes, any>({
      path: `/api/v${version}/Payment/reference/${reference}`,
      method: 'DELETE',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc Payment:MinDepositAmount PR) pending swagger regeneration —
   * the top-up limits in effect (any signed-in caller).
   *
   * @tags Payment
   * @name VPaymentLimitsList
   * @request GET:/api/v{version}/Payment/limits
   * @secure
   */
  vPaymentLimitsList = (version: string, params: RequestParams = {}) =>
    this.request<PaymentLimitsRes, any>({
      path: `/api/v${version}/Payment/limits`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Payment
   * @name VPaymentCreate
   * @request POST:/api/v{version}/Payment/{walletId}
   * @secure
   */
  vPaymentCreate = (
    walletId: string,
    version: string,
    data: CreatePaymentReq,
    query?: {
      userId?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<CreatePaymentRes, any>({
      path: `/api/v${version}/Payment/${walletId}`,
      method: 'POST',
      query: query,
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Payment
   * @name VPaymentWebhookCreate
   * @request POST:/api/v{version}/Payment/webhook
   * @secure
   */
  vPaymentWebhookCreate = (version: string, data: AirwallexEvent, params: RequestParams = {}) =>
    this.request<void, any>({
      path: `/api/v${version}/Payment/webhook`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      ...params,
    });
  /**
   * No description
   *
   * @tags Schedule
   * @name VScheduleLatestDetail
   * @request GET:/api/v{version}/Schedule/latest
   * @secure
   */
  vScheduleLatestDetail = (version: string, params: RequestParams = {}) =>
    this.request<LatestScheduleRes, any>({
      path: `/api/v${version}/Schedule/latest`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Schedule
   * @name VScheduleRangeDetail
   * @request GET:/api/v{version}/Schedule/range/{From}/{To}
   * @secure
   */
  vScheduleRangeDetail = (from: string, to: string, version: string, params: RequestParams = {}) =>
    this.request<SchedulePrincipalRes[], any>({
      path: `/api/v${version}/Schedule/range/${from}/${to}`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Schedule
   * @name VScheduleDetail
   * @request GET:/api/v{version}/Schedule/{Date}
   * @secure
   */
  vScheduleDetail = (date: string, version: string, params: RequestParams = {}) =>
    this.request<SchedulePrincipalRes, any>({
      path: `/api/v${version}/Schedule/${date}`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Schedule
   * @name VScheduleUpdate
   * @request PUT:/api/v{version}/Schedule/{Date}
   * @secure
   */
  vScheduleUpdate = (date: string, version: string, data: ScheduleRecordReq, params: RequestParams = {}) =>
    this.request<SchedulePrincipalRes, any>({
      path: `/api/v${version}/Schedule/${date}`,
      method: 'PUT',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Schedule
   * @name VScheduleDelete
   * @request DELETE:/api/v{version}/Schedule/{Date}
   * @secure
   */
  vScheduleDelete = (date: string, version: string, params: RequestParams = {}) =>
    this.request<void, any>({
      path: `/api/v${version}/Schedule/${date}`,
      method: 'DELETE',
      secure: true,
      ...params,
    });
  /**
   * No description
   *
   * @tags Schedule
   * @name VScheduleBulkUpdate
   * @request PUT:/api/v{version}/Schedule/bulk
   * @secure
   */
  vScheduleBulkUpdate = (version: string, data: ScheduleBulkUpdateReq, params: RequestParams = {}) =>
    this.request<void, any>({
      path: `/api/v${version}/Schedule/bulk`,
      method: 'PUT',
      body: data,
      secure: true,
      type: ContentType.Json,
      ...params,
    });
  /**
   * No description
   *
   * @tags Timing
   * @name VTimingDetail
   * @request GET:/api/v{version}/Timing/{Direction}
   * @secure
   */
  vTimingDetail = (direction: string, version: string, params: RequestParams = {}) =>
    this.request<TimingRes, any>({
      path: `/api/v${version}/Timing/${direction}`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Timing
   * @name VTimingUpdate
   * @request PUT:/api/v{version}/Timing/{Direction}
   * @secure
   */
  vTimingUpdate = (direction: string, version: string, data: TimingReq, params: RequestParams = {}) =>
    this.request<TimingPrincipalRes, any>({
      path: `/api/v${version}/Timing/${direction}`,
      method: 'PUT',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Transaction
   * @name VTransactionDetail
   * @request GET:/api/v{version}/Transaction
   * @secure
   */
  vTransactionDetail = (
    version: string,
    query?: {
      Search?: string;
      TransactionType?: string;
      /** @format uuid */
      Id?: string;
      /** @format uuid */
      WalletId?: string;
      userId?: string;
      Before?: string;
      After?: string;
      /** @format int32 */
      Limit?: number;
      /** @format int32 */
      Skip?: number;
    },
    params: RequestParams = {},
  ) =>
    this.request<TransactionPrincipalRes[], any>({
      path: `/api/v${version}/Transaction`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Transaction
   * @name VTransactionDetail2
   * @request GET:/api/v{version}/Transaction/{id}
   * @originalName vTransactionDetail
   * @duplicate
   * @secure
   */
  vTransactionDetail2 = (
    id: string,
    version: string,
    query?: {
      userId?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<TransactionRes, any>({
      path: `/api/v${version}/Transaction/${id}`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Transaction
   * @name VTransactionDelete
   * @request DELETE:/api/v{version}/Transaction/{id}
   * @secure
   */
  vTransactionDelete = (id: string, version: string, params: RequestParams = {}) =>
    this.request<TransactionRes, any>({
      path: `/api/v${version}/Transaction/${id}`,
      method: 'DELETE',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags User
   * @name VUserDetail
   * @request GET:/api/v{version}/User
   * @secure
   */
  vUserDetail = (
    version: string,
    query?: {
      Id?: string;
      Username?: string;
      Email?: string;
      /** @format int32 */
      Limit?: number;
      /** @format int32 */
      Skip?: number;
    },
    params: RequestParams = {},
  ) =>
    this.request<UserPrincipalRes[], any>({
      path: `/api/v${version}/User`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags User
   * @name VUserCreate
   * @request POST:/api/v{version}/User
   * @secure
   */
  vUserCreate = (version: string, data: CreateUserReq, params: RequestParams = {}) =>
    this.request<UserPrincipalRes, any>({
      path: `/api/v${version}/User`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags User
   * @name VUserMeDetail
   * @request GET:/api/v{version}/User/Me
   * @secure
   */
  vUserMeDetail = (version: string, params: RequestParams = {}) =>
    this.request<string, any>({
      path: `/api/v${version}/User/Me`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags User
   * @name VUserMeAllDetail
   * @request GET:/api/v{version}/User/Me/All
   * @secure
   */
  vUserMeAllDetail = (version: string, params: RequestParams = {}) =>
    this.request<UserRes, any>({
      path: `/api/v${version}/User/Me/All`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags User
   * @name VUserDetail2
   * @request GET:/api/v{version}/User/{id}
   * @originalName vUserDetail
   * @duplicate
   * @secure
   */
  vUserDetail2 = (id: string, version: string, params: RequestParams = {}) =>
    this.request<UserRes, any>({
      path: `/api/v${version}/User/${id}`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags User
   * @name VUserUpdate
   * @request PUT:/api/v{version}/User/{id}
   * @secure
   */
  vUserUpdate = (id: string, version: string, data: UpdateUserReq, params: RequestParams = {}) =>
    this.request<UserPrincipalRes, any>({
      path: `/api/v${version}/User/${id}`,
      method: 'PUT',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags User
   * @name VUserDelete
   * @request DELETE:/api/v{version}/User/{id}
   * @secure
   */
  vUserDelete = (id: string, version: string, params: RequestParams = {}) =>
    this.request<void, any>({
      path: `/api/v${version}/User/${id}`,
      method: 'DELETE',
      secure: true,
      ...params,
    });
  /**
   * No description
   *
   * @tags User
   * @name VUserRolesCreate
   * @request POST:/api/v{version}/User/{id}/roles/{role}
   * @secure
   */
  vUserRolesCreate = (id: string, role: string, version: string, params: RequestParams = {}) =>
    this.request<UserPrincipalRes, any>({
      path: `/api/v${version}/User/${id}/roles/${role}`,
      method: 'POST',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags User
   * @name VUserRolesDelete
   * @request DELETE:/api/v{version}/User/{id}/roles/{role}
   * @secure
   */
  vUserRolesDelete = (id: string, role: string, version: string, params: RequestParams = {}) =>
    this.request<UserPrincipalRes, any>({
      path: `/api/v${version}/User/${id}/roles/${role}`,
      method: 'DELETE',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc booking-email opt-out) pending swagger regeneration —
   * turn the user's booking emails on or off. The user themselves or an
   * admin. The ticket-bought email is always sent regardless.
   *
   * @tags User
   * @name VUserEmailNotificationsUpdate
   * @request PUT:/api/v{version}/User/{id}/email-notifications
   * @secure
   */
  vUserEmailNotificationsUpdate = (
    id: string,
    version: string,
    data: { enabled: boolean },
    params: RequestParams = {},
  ) =>
    this.request<UserPrincipalRes, any>({
      path: `/api/v${version}/User/${id}/email-notifications`,
      method: 'PUT',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc user-wipe, v1.64.x) pending swagger regeneration —
   * irreversibly wipe a user's personal data for a PDPA request: passengers
   * (names/passports), booking ticket PDFs and the account identity (username
   * becomes 'deleted-xxxxxxxx', email removed, sign-in blocked). Admin only.
   * Wallets, transactions, payments and withdrawal records (incl. PayNow /
   * confirmation / receipts) are retained for accounting (IRAS 5-year
   * retention) and payee identification. Returns 409 problem type
   * 'invalid_user_wipe_operation' when blocked — data.reason ∈ wallet_not_empty
   * | withdrawal_in_flight | already_wiped.
   *
   * @tags User
   * @name VUserWipeCreate
   * @request POST:/api/v{version}/User/{id}/wipe
   * @secure
   */
  vUserWipeCreate = (id: string, version: string, params: RequestParams = {}) =>
    this.request<UserWipeRes, any>({
      path: `/api/v${version}/User/${id}/wipe`,
      method: 'POST',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (partners page) pending swagger regeneration — every user with
   * the 'partner' extraRole. Owner only. Legacy rows may carry an empty email
   * string, so consumers must treat it as "no email on file" rather than
   * missing.
   *
   * @tags User
   * @name VUserPartnersDetail
   * @request GET:/api/v{version}/User/partners
   * @secure
   */
  vUserPartnersDetail = (version: string, params: RequestParams = {}) =>
    this.request<UserPrincipalRes[], any>({
      path: `/api/v${version}/User/partners`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (partners page) pending swagger regeneration — monthly P&L for
   * one partner over an inclusive SGT date range (dd-MM-yyyy After/Before,
   * both optional). Returns one row per active month; the UI zero-fills the
   * gaps. Owner only.
   *
   * @tags User
   * @name VUserPnlDetail
   * @request GET:/api/v{version}/User/{id}/pnl
   * @secure
   */
  vUserPnlDetail = (
    id: string,
    version: string,
    query?: {
      After?: string;
      Before?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<UserPartnerPnlRowRes[], any>({
      path: `/api/v${version}/User/${id}/pnl`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags User
   * @name VUserUsernameDetail
   * @request GET:/api/v{version}/User/username/{username}
   * @secure
   */
  vUserUsernameDetail = (username: string, version: string, params: RequestParams = {}) =>
    this.request<UserRes, any>({
      path: `/api/v${version}/User/username/${username}`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags User
   * @name VUserExistDetail
   * @request GET:/api/v{version}/User/exist/{username}
   * @secure
   */
  vUserExistDetail = (username: string, version: string, params: RequestParams = {}) =>
    this.request<UserExistRes, any>({
      path: `/api/v${version}/User/exist/${username}`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags V1Error
   * @name VErrorInfoDetail
   * @request GET:/api/v{version}/error-info
   * @secure
   */
  vErrorInfoDetail = (version: string, params: RequestParams = {}) =>
    this.request<string[], any>({
      path: `/api/v${version}/error-info`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags V1Error
   * @name VErrorInfoDetail2
   * @request GET:/api/v{version}/error-info/{id}
   * @originalName vErrorInfoDetail
   * @duplicate
   * @secure
   */
  vErrorInfoDetail2 = (id: string, version: string, params: RequestParams = {}) =>
    this.request<ErrorInfo, any>({
      path: `/api/v${version}/error-info/${id}`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Wallet
   * @name VWalletDetail
   * @request GET:/api/v{version}/Wallet
   * @secure
   */
  vWalletDetail = (
    version: string,
    query?: {
      UserId?: string;
      /** @format uuid */
      Id?: string;
      /** @format int32 */
      Limit?: number;
      /** @format int32 */
      Skip?: number;
    },
    params: RequestParams = {},
  ) =>
    this.request<WalletPrincipalRes[], any>({
      path: `/api/v${version}/Wallet`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Wallet
   * @name VWalletDetail2
   * @request GET:/api/v{version}/Wallet/{id}
   * @originalName vWalletDetail
   * @duplicate
   * @secure
   */
  vWalletDetail2 = (
    id: string,
    version: string,
    query?: {
      userId?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<WalletRes, any>({
      path: `/api/v${version}/Wallet/${id}`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Wallet
   * @name VWalletUserDetail
   * @request GET:/api/v{version}/Wallet/user/{userId}
   * @secure
   */
  vWalletUserDetail = (userId: string, version: string, params: RequestParams = {}) =>
    this.request<WalletRes, any>({
      path: `/api/v${version}/Wallet/user/${userId}`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Withdrawal
   * @name VWithdrawalDetail
   * @request GET:/api/v{version}/Withdrawal
   * @secure
   */
  vWithdrawalDetail = (
    version: string,
    query?: {
      /** @format uuid */
      Id?: string;
      UserId?: string;
      CompleterId?: string;
      /** @format double */
      Min?: number;
      /** @format double */
      Max?: number;
      Status?: string;
      Before?: string;
      After?: string;
      /** @format int32 */
      Limit?: number;
      /** @format int32 */
      Skip?: number;
    },
    params: RequestParams = {},
  ) =>
    this.request<WithdrawalPrincipalRes[], any>({
      path: `/api/v${version}/Withdrawal`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Fee
   * @name VFeeDetail
   * @request GET:/api/v{version}/Fee/{type}
   * @secure
   */
  vFeeDetail = (type: string, version: string, params: RequestParams = {}) =>
    this.request<FeeRes, any>({
      path: `/api/v${version}/Fee/${type}`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Fee
   * @name VFeeCreate
   * @request POST:/api/v{version}/Fee/{type}
   * @secure
   */
  vFeeCreate = (type: string, version: string, data: SetFeeReq, params: RequestParams = {}) =>
    this.request<FeeChangeRes, any>({
      path: `/api/v${version}/Fee/${type}`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Fee
   * @name VFeeUpcomingDetail
   * @request GET:/api/v{version}/Fee/{type}/upcoming
   * @secure
   */
  vFeeUpcomingDetail = (type: string, version: string, params: RequestParams = {}) =>
    this.request<FeeChangeRes[], any>({
      path: `/api/v${version}/Fee/${type}/upcoming`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Fee
   * @name VFeeDelete
   * @request DELETE:/api/v{version}/Fee/{id}
   * @secure
   */
  vFeeDelete = (id: string, version: string, params: RequestParams = {}) =>
    this.request<void, any>({
      path: `/api/v${version}/Fee/${id}`,
      method: 'DELETE',
      secure: true,
      ...params,
    });
  /**
   * No description
   *
   * @tags Withdrawal
   * @name VWithdrawalDetail2
   * @request GET:/api/v{version}/Withdrawal/{id}
   * @originalName vWithdrawalDetail
   * @duplicate
   * @secure
   */
  vWithdrawalDetail2 = (
    id: string,
    version: string,
    query?: {
      userId?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<WithdrawalRes, any>({
      path: `/api/v${version}/Withdrawal/${id}`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Withdrawal
   * @name VWithdrawalDelete
   * @request DELETE:/api/v{version}/Withdrawal/{id}
   * @secure
   */
  vWithdrawalDelete = (id: string, version: string, params: RequestParams = {}) =>
    this.request<WithdrawalPrincipalRes, any>({
      path: `/api/v${version}/Withdrawal/${id}`,
      method: 'DELETE',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc PR #147): the PDF receipt of one FINAL withdrawal, every leg on it (card refunds with their
   * ARN, PayNow payouts, money back in the wallet). Owner or staff only (404 for anyone else), rendered on demand;
   * 409 receipt_not_final / receipt_not_available. The app downloads it with a hand-made fetch (see
   * DownloadWithdrawalReceipt.svelte), like the CSV export; this method is for completeness.
   *
   * @tags Withdrawal
   * @name VWithdrawalReceiptDetail
   * @request GET:/api/v{version}/Withdrawal/{id}/receipt
   * @secure
   */
  vWithdrawalReceiptDetail = (id: string, version: string, params: RequestParams = {}) =>
    this.request<File, any>({
      path: `/api/v${version}/Withdrawal/${id}/receipt`,
      method: 'GET',
      secure: true,
      format: 'blob',
      ...params,
    });
  /**
   * No description
   *
   * @tags Withdrawal
   * @name VWithdrawalCreate
   * @request POST:/api/v{version}/Withdrawal/{userId}
   * @secure
   */
  vWithdrawalCreate = (userId: string, version: string, data: CreateWithdrawalReq, params: RequestParams = {}) =>
    this.request<WithdrawalPrincipalRes, any>({
      path: `/api/v${version}/Withdrawal/${userId}`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Withdrawal
   * @name VWithdrawalCancelCreate
   * @request POST:/api/v{version}/Withdrawal/{userId}/{id}/cancel
   * @secure
   */
  vWithdrawalCancelCreate = (
    id: string,
    userId: string,
    version: string,
    data: CancelWithdrawalReq,
    params: RequestParams = {},
  ) =>
    this.request<WithdrawalPrincipalRes, any>({
      path: `/api/v${version}/Withdrawal/${userId}/${id}/cancel`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Withdrawal
   * @name VWithdrawalApproveCreate
   * @request POST:/api/v{version}/Withdrawal/{id}/approve
   * @secure
   */
  vWithdrawalApproveCreate = (id: string, version: string, data?: ApproveWithdrawalReq, params: RequestParams = {}) =>
    this.request<WithdrawalPrincipalRes, any>({
      path: `/api/v${version}/Withdrawal/${id}/approve`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Withdrawal
   * @name VWithdrawalRejectCreate
   * @request POST:/api/v{version}/Withdrawal/{id}/reject
   * @secure
   */
  vWithdrawalRejectCreate = (id: string, version: string, data: RejectWithdrawalReq, params: RequestParams = {}) =>
    this.request<WithdrawalPrincipalRes, any>({
      path: `/api/v${version}/Withdrawal/${id}/reject`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Withdrawal
   * @name VWithdrawalCompleteCreate
   * @request POST:/api/v{version}/Withdrawal/{id}/complete
   * @secure
   */
  vWithdrawalCompleteCreate = (
    id: string,
    version: string,
    data: {
      /** @format binary */
      file?: File;
      /** HAND-ADDED: a back-to-card withdrawal holds card money: owner only, with the tick and a reason of 10+ characters */
      note?: string;
      acknowledgeCardCashOut?: boolean;
    },
    params: RequestParams = {},
  ) =>
    this.request<WithdrawalPrincipalRes, any>({
      path: `/api/v${version}/Withdrawal/${id}/complete`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.FormData,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Withdrawal
   * @name VWithdrawalCompletePayoutCreate
   * @request POST:/api/v{version}/Withdrawal/{id}/complete-payout
   * @secure
   */
  vWithdrawalCompletePayoutCreate = (id: string, version: string, params: RequestParams = {}) =>
    this.request<WithdrawalPrincipalRes, any>({
      path: `/api/v${version}/Withdrawal/${id}/complete-payout`,
      method: 'POST',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Withdrawal
   * @name VWithdrawalReconcileCreate
   * @request POST:/api/v{version}/Withdrawal/{id}/reconcile
   * @secure
   */
  vWithdrawalReconcileCreate = (id: string, version: string, params: RequestParams = {}) =>
    this.request<WithdrawalPrincipalRes, any>({
      path: `/api/v${version}/Withdrawal/${id}/reconcile`,
      method: 'POST',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * No description
   *
   * @tags Withdrawal
   * @name VWithdrawalRequeueCreate
   * @request POST:/api/v{version}/Withdrawal/{id}/requeue
   * @secure
   */
  vWithdrawalRequeueCreate = (id: string, version: string, params: RequestParams = {}) =>
    this.request<WithdrawalPrincipalRes, any>({
      path: `/api/v${version}/Withdrawal/${id}/requeue`,
      method: 'POST',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc PR #36) pending swagger regeneration — the user's
   * card-refundable pool (owner or admin).
   *
   * @tags Withdrawal
   * @name VWithdrawalRefundableDetail
   * @request GET:/api/v{version}/Withdrawal/refundable/{userId}
   * @secure
   */
  vWithdrawalRefundableDetail = (userId: string, version: string, params: RequestParams = {}) =>
    this.request<RefundablePoolRes, any>({
      path: `/api/v${version}/Withdrawal/refundable/${userId}`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc withdrawal-policy PR) pending swagger regeneration —
   * the current withdrawal-method policy (any authenticated user).
   *
   * @tags Withdrawal
   * @name VWithdrawalSettingsCurrentDetail
   * @request GET:/api/v{version}/Withdrawal/settings/current
   * @secure
   */
  vWithdrawalSettingsCurrentDetail = (version: string, params: RequestParams = {}) =>
    this.request<WithdrawalSettingsRes, any>({
      path: `/api/v${version}/Withdrawal/settings/current`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc withdrawal-policy PR) pending swagger regeneration —
   * set the withdrawal-method policy (admin).
   *
   * @tags Withdrawal
   * @name VWithdrawalSettingsCreate
   * @request POST:/api/v{version}/Withdrawal/settings
   * @secure
   */
  vWithdrawalSettingsCreate = (version: string, data: SetWithdrawalSettingsReq, params: RequestParams = {}) =>
    this.request<WithdrawalSettingsRes, any>({
      path: `/api/v${version}/Withdrawal/settings`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });

  /**
   * HAND-ADDED (pieces contract v1, zinc PR #88) pending swagger regeneration —
   * the user's pieces and where each part can go. 400 pieces_not_enabled while
   * the zinc flag is off.
   *
   * @tags Withdrawal
   * @name VWithdrawalPiecesDetail
   * @request GET:/api/v{version}/Withdrawal/pieces
   * @secure
   */
  vWithdrawalPiecesDetail = (version: string, query?: { userId?: string }, params: RequestParams = {}) =>
    this.request<WithdrawalPiecesRes, any>({
      path: `/api/v${version}/Withdrawal/pieces`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (pieces contract v1) — price the picked slices (fee, legs, hash).
   *
   * @tags Withdrawal
   * @name VWithdrawalQuoteCreate
   * @request POST:/api/v{version}/Withdrawal/quote
   * @secure
   */
  vWithdrawalQuoteCreate = (version: string, data: WithdrawalQuoteReq, params: RequestParams = {}) =>
    this.request<WithdrawalQuoteRes, any>({
      path: `/api/v${version}/Withdrawal/quote`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (pieces contract v1) — create a withdrawal from picks + quoteHash.
   * 409 quote_changed carries the fresh quote.
   *
   * @tags Withdrawal
   * @name VWithdrawalPiecesCreate
   * @request POST:/api/v{version}/Withdrawal
   * @secure
   */
  vWithdrawalPiecesCreate = (version: string, data: CreatePiecesWithdrawalReq, params: RequestParams = {}) =>
    this.request<WithdrawalRes, any>({
      path: `/api/v${version}/Withdrawal`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (pieces contract v1) — add/replace PayNow name + phone while the
   * withdrawal is Pending or parked with manualReason paynow_details_required.
   *
   * @tags Withdrawal
   * @name VWithdrawalPaynowDetailsUpdate
   * @request PUT:/api/v{version}/Withdrawal/{id}/paynow-details
   * @secure
   */
  vWithdrawalPaynowDetailsUpdate = (
    id: string,
    version: string,
    data: SetPayNowDetailsReq,
    params: RequestParams = {},
  ) =>
    this.request<WithdrawalRes, any>({
      path: `/api/v${version}/Withdrawal/${id}/paynow-details`,
      method: 'PUT',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (pieces contract v1) — admin: re-sync with Airwallex now.
   *
   * @tags Withdrawal
   * @name VWithdrawalSyncCreate
   * @request POST:/api/v{version}/Withdrawal/{id}/sync
   * @secure
   */
  vWithdrawalSyncCreate = (id: string, version: string, params: RequestParams = {}) =>
    this.request<WithdrawalRes, any>({
      path: `/api/v${version}/Withdrawal/${id}/sync`,
      method: 'POST',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (pieces contract v1) — admin: move a definitively failed card
   * leg to the PayNow leg.
   *
   * @tags Withdrawal
   * @name VWithdrawalLegSwitchToPaynowCreate
   * @request POST:/api/v{version}/Withdrawal/{id}/legs/{legId}/switch-to-paynow
   * @secure
   */
  vWithdrawalLegSwitchToPaynowCreate = (
    id: string,
    legId: string,
    version: string,
    /** HAND-ADDED: switching card money to PayNow is owner only and needs a reason of 10+ characters */
    data: { note?: string } = {},
    params: RequestParams = {},
  ) =>
    this.request<WithdrawalRes, any>({
      path: `/api/v${version}/Withdrawal/${id}/legs/${legId}/switch-to-paynow`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (pieces contract v1) — admin: the leg was paid by hand; upload
   * the receipt.
   *
   * @tags Withdrawal
   * @name VWithdrawalLegMarkPaidCreate
   * @request POST:/api/v{version}/Withdrawal/{id}/legs/{legId}/mark-paid
   * @secure
   */
  vWithdrawalLegMarkPaidCreate = (
    id: string,
    legId: string,
    version: string,
    data: {
      /** @format binary */
      file?: File;
      /** a CARD part is card money paid out as cash: owner only, paidVia paynow | bank + acknowledgeCardCashOut + note (10+ chars) */
      paidVia?: string;
      note?: string;
      acknowledgeCardCashOut?: boolean;
    },
    params: RequestParams = {},
  ) =>
    this.request<WithdrawalRes, any>({
      path: `/api/v${version}/Withdrawal/${id}/legs/${legId}/mark-paid`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.FormData,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (pay by hand) — admin: pay ONE part outside Airwallex and upload its receipt. paidVia is paynow | bank
   * (a PayNow part) or card_manual_refund (a card part refunded to the same card by hand: send refundId). Paying a card
   * part out as PayNow / bank cash is owner only and needs acknowledgeCardCashOut + a note of 10+ characters.
   *
   * @tags Withdrawal
   * @name VWithdrawalLegPayByHandCreate
   * @request POST:/api/v{version}/Withdrawal/{id}/legs/{legId}/pay-by-hand
   * @secure
   */
  vWithdrawalLegPayByHandCreate = (
    id: string,
    legId: string,
    version: string,
    data: {
      /** @format binary */
      file?: File;
      paidVia: string;
      note?: string;
      acknowledgeCardCashOut?: boolean;
      refundId?: string;
    },
    params: RequestParams = {},
  ) =>
    this.request<WithdrawalRes, any>({
      path: `/api/v${version}/Withdrawal/${id}/legs/${legId}/pay-by-hand`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.FormData,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (pay by hand, step 1) — admin: HOLD one part before paying it outside Airwallex. zinc reads Airwallex
   * once for a stuck or failed part. While held, Approve, a customer cancel, a reject and every other admin leave it alone.
   *
   * @tags Withdrawal
   * @name VWithdrawalLegPayByHandStartCreate
   * @request POST:/api/v{version}/Withdrawal/{id}/legs/{legId}/pay-by-hand/start
   * @secure
   */
  vWithdrawalLegPayByHandStartCreate = (
    id: string,
    legId: string,
    version: string,
    data: {
      /** how the admin means to pay: paynow | bank | card_manual_refund (required; decided BEFORE anything is paid) */
      paidVia: string;
      /** a card-money cash-out: the owner ticked the red warning (default false) */
      acknowledgeCardCashOut?: boolean;
      /** a card-money cash-out: the owner's reason (10 to 500 characters, trimmed). In the body, never the query string. */
      note?: string | null;
    },
    params: RequestParams = {},
  ) =>
    this.request<WithdrawalRes, any>({
      path: `/api/v${version}/Withdrawal/${id}/legs/${legId}/pay-by-hand/start`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (pay by hand) — admin: give a held part back (the holder, or an owner).
   *
   * @tags Withdrawal
   * @name VWithdrawalLegPayByHandReleaseCreate
   * @request POST:/api/v{version}/Withdrawal/{id}/legs/{legId}/pay-by-hand/release
   * @secure
   */
  vWithdrawalLegPayByHandReleaseCreate = (id: string, legId: string, version: string, params: RequestParams = {}) =>
    this.request<WithdrawalRes, any>({
      path: `/api/v${version}/Withdrawal/${id}/legs/${legId}/pay-by-hand/release`,
      method: 'POST',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (pay by hand follow-up) — OWNER only: close a held PayNow part that Airwallex PAID after its transfer had failed.
   * One fresh Airwallex read must prove the transfer PAID; the part then counts as paid by Airwallex. Body {note}: 10+ characters.
   *
   * @tags Withdrawal
   * @name VWithdrawalLegResolvePaidAfterFailureCreate
   * @request POST:/api/v{version}/Withdrawal/{id}/legs/{legId}/resolve-paid-after-failure
   * @secure
   */
  vWithdrawalLegResolvePaidAfterFailureCreate = (
    id: string,
    legId: string,
    version: string,
    data: LegNoteReq,
    params: RequestParams = {},
  ) =>
    this.request<WithdrawalRes, any>({
      path: `/api/v${version}/Withdrawal/${id}/legs/${legId}/resolve-paid-after-failure`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc #106, #13) — admin: durably claim a definitively failed single-source card leg
   * for manual resolution BEFORE paying it by hand. Suppresses the automatic return to the wallet.
   *
   * @tags Withdrawal
   * @name VWithdrawalLegClaimManualCreate
   * @request POST:/api/v{version}/Withdrawal/{id}/legs/{legId}/claim-manual
   * @secure
   */
  vWithdrawalLegClaimManualCreate = (
    id: string,
    legId: string,
    version: string,
    data: LegNoteReq,
    params: RequestParams = {},
  ) =>
    this.request<WithdrawalRes, any>({
      path: `/api/v${version}/Withdrawal/${id}/legs/${legId}/claim-manual`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc #106, #13) — admin: give a claimed leg back to the automatic return to the wallet.
   *
   * @tags Withdrawal
   * @name VWithdrawalLegReleaseManualCreate
   * @request POST:/api/v{version}/Withdrawal/{id}/legs/{legId}/release-manual
   * @secure
   */
  vWithdrawalLegReleaseManualCreate = (id: string, legId: string, version: string, params: RequestParams = {}) =>
    this.request<WithdrawalRes, any>({
      path: `/api/v${version}/Withdrawal/${id}/legs/${legId}/release-manual`,
      method: 'POST',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc #106, #14) — admin: close the finance incident of a refund that settled after its leg
   * was returned to the wallet (note required). Moves no money; unfreezes the wallet's withdrawals.
   *
   * @tags Withdrawal
   * @name VWithdrawalLegResolveLateSettlementCreate
   * @request POST:/api/v{version}/Withdrawal/{id}/legs/{legId}/resolve-late-settlement
   * @secure
   */
  vWithdrawalLegResolveLateSettlementCreate = (
    id: string,
    legId: string,
    version: string,
    data: ResolveLateReq,
    params: RequestParams = {},
  ) =>
    this.request<WithdrawalRes, any>({
      path: `/api/v${version}/Withdrawal/${id}/legs/${legId}/resolve-late-settlement`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc #109) — admin: refunds and disputes on deposits zinc did not make.
   *
   * @tags FundingLoss
   * @name VAdminFundingLossesList
   * @request GET:/api/v{version}/admin/funding-losses
   * @secure
   */
  vAdminFundingLossesList = (
    version: string,
    query?: { unresolvedOnly?: boolean; limit?: number },
    params: RequestParams = {},
  ) =>
    this.request<FundingLossRes[], any>({
      path: `/api/v${version}/admin/funding-losses`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc #109) — admin: mark a funding loss as handled (note required). Moves no money.
   *
   * @tags FundingLoss
   * @name VAdminFundingLossesResolveCreate
   * @request POST:/api/v{version}/admin/funding-losses/{id}/resolve
   * @secure
   */
  vAdminFundingLossesResolveCreate = (
    id: string,
    version: string,
    data: ResolveFundingLossReq,
    params: RequestParams = {},
  ) =>
    this.request<FundingLossRes, any>({
      path: `/api/v${version}/admin/funding-losses/${id}/resolve`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (pieces contract v1.8) — customer cancels a Pending Pieces
   * withdrawal; the reserved slices return to the same pieces.
   *
   * @tags Withdrawal
   * @name VWithdrawalPiecesCancelCreate
   * @request POST:/api/v{version}/Withdrawal/{id}/cancel
   * @secure
   */
  vWithdrawalPiecesCancelCreate = (
    id: string,
    version: string,
    data: CancelWithdrawalReq,
    params: RequestParams = {},
  ) =>
    this.request<WithdrawalRes, any>({
      path: `/api/v${version}/Withdrawal/${id}/cancel`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (existing zinc admin endpoint) — per-user piece ledger with movements.
   *
   * @tags WalletPieces
   * @name VAdminWalletPiecesDetail
   * @request GET:/api/v{version}/admin/wallets/{walletId}/pieces
   * @secure
   */
  vAdminWalletPiecesDetail = (
    walletId: string,
    version: string,
    query?: { skip?: number; limit?: number },
    params: RequestParams = {},
  ) =>
    this.request<AdminWalletPiecesRes, any>({
      path: `/api/v${version}/admin/wallets/${walletId}/pieces`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc approve-audit PR) — the card refunds an old-style back-to-card Approve would start (admin,
   * read-only, on demand for ONE withdrawal: it makes read-only Airwallex calls).
   *
   * @tags Withdrawal
   * @name VAdminWithdrawalCardRefundPreview
   * @request GET:/api/v{version}/admin/withdrawals/{id}/card-refund-preview
   * @secure
   */
  vAdminWithdrawalCardRefundPreview = (id: string, version: string, params: RequestParams = {}) =>
    this.request<CardRefundPreviewRes, any>({
      path: `/api/v${version}/admin/withdrawals/${id}/card-refund-preview`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc admin list PR) — the admin withdrawals list in ONE call (customer, money, every leg, card-window
   * deadline). Same filters as GET Withdrawal, plus InProgress and Q (free text). Pending first, oldest first.
   *
   * @tags Withdrawal
   * @name VAdminWithdrawalsListDetail
   * @request GET:/api/v{version}/admin/withdrawals/list
   * @secure
   */
  vAdminWithdrawalsListDetail = (
    version: string,
    query?: {
      /** @format uuid */
      Id?: string;
      UserId?: string;
      CompleterId?: string;
      /** @format double */
      Min?: number;
      /** @format double */
      Max?: number;
      Status?: string;
      InProgress?: boolean;
      Before?: string;
      After?: string;
      Q?: string;
      /** @format int32 */
      Limit?: number;
      /** @format int32 */
      Skip?: number;
    },
    params: RequestParams = {},
  ) =>
    this.request<AdminWithdrawalListRes, any>({
      path: `/api/v${version}/admin/withdrawals/list`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (contract v2.0, single-source withdrawals) pending swagger
   * regeneration — where the user's money can go back to: one row per card and
   * one PayNow row. 400 pieces_not_enabled while the zinc flag is off.
   *
   * @tags Withdrawal
   * @name VWithdrawalSourcesDetail
   * @request GET:/api/v{version}/Withdrawal/sources
   * @secure
   */
  vWithdrawalSourcesDetail = (version: string, query?: { userId?: string }, params: RequestParams = {}) =>
    this.request<WithdrawalSourcesRes, any>({
      path: `/api/v${version}/Withdrawal/sources`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (contract v2.0) — price an amount from ONE source (v2 body).
   *
   * @tags Withdrawal
   * @name VWithdrawalSourceQuoteCreate
   * @request POST:/api/v{version}/Withdrawal/quote
   * @secure
   */
  vWithdrawalSourceQuoteCreate = (version: string, data: WithdrawalSourceQuoteReq, params: RequestParams = {}) =>
    this.request<WithdrawalQuoteRes, any>({
      path: `/api/v${version}/Withdrawal/quote`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (contract v2.0) — create a withdrawal from ONE source (v2 body).
   * 409 quote_changed carries the fresh quote; idempotent on clientRequestId.
   *
   * @tags Withdrawal
   * @name VWithdrawalSourceCreate
   * @request POST:/api/v{version}/Withdrawal
   * @secure
   */
  vWithdrawalSourceCreate = (version: string, data: CreateSourceWithdrawalReq, params: RequestParams = {}) =>
    this.request<WithdrawalRes, any>({
      path: `/api/v${version}/Withdrawal`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc staff roles, !A174) pending swagger regeneration — the
   * caller's EFFECTIVE staff roles (Descope JWT roles ∪ zinc grants, owner ⇒
   * admin). Any signed-in user.
   *
   * @tags Role
   * @name VRolesMeList
   * @request GET:/api/v{version}/roles/me
   * @secure
   */
  vRolesMeList = (version: string, params: RequestParams = {}) =>
    this.request<MyRolesRes, any>({
      path: `/api/v${version}/roles/me`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc staff roles, !A174) — every admin / owner zinc knows of:
   * zinc grants plus staff roles seen on Descope tokens. Owner only.
   *
   * @tags Role
   * @name VRolesList
   * @request GET:/api/v{version}/roles
   * @secure
   */
  vRolesList = (version: string, params: RequestParams = {}) =>
    this.request<RoleMemberRes[], any>({
      path: `/api/v${version}/roles`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc staff roles, !A174) — zinc grant history. Owner only.
   *
   * @tags Role
   * @name VRolesGrantsList
   * @request GET:/api/v{version}/roles/grants
   * @secure
   */
  vRolesGrantsList = (version: string, query?: { includeRevoked?: boolean }, params: RequestParams = {}) =>
    this.request<RoleGrantRes[], any>({
      path: `/api/v${version}/roles/grants`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc service switches, wire contract v2) pending swagger regeneration —
   * what customers may do right now (anonymous).
   *
   * @tags Service
   * @name VServiceSwitchesList
   * @request GET:/api/v{version}/Service/switches
   */
  vServiceSwitchesList = (version: string, params: RequestParams = {}) =>
    this.request<ServiceSwitchesRes, any>({
      path: `/api/v${version}/Service/switches`,
      method: 'GET',
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc service switches) — both switches plus the last flips. Admins and owners.
   *
   * @tags Service
   * @name VServiceSwitchesHistoryList
   * @request GET:/api/v{version}/Service/switches/history
   * @secure
   */
  vServiceSwitchesHistoryList = (version: string, params: RequestParams = {}) =>
    this.request<ServiceSwitchesAdminRes, any>({
      path: `/api/v${version}/Service/switches/history`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc service switches) — pause or resume one switch (`deposits` | `new_bookings`).
   * Admins and owners. 400 bad key / reason, 409 `unchanged` when it is already in that state.
   *
   * @tags Service
   * @name VServiceSwitchesUpdate
   * @request PUT:/api/v{version}/Service/switches/{key}
   * @secure
   */
  vServiceSwitchesUpdate = (key: string, version: string, data: SetServiceSwitchReq, params: RequestParams = {}) =>
    this.request<ServiceSwitchesAdminRes, any>({
      path: `/api/v${version}/Service/switches/${key}`,
      method: 'PUT',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc staff roles, !A174) — grant admin or owner. Owner only.
   *
   * @tags Role
   * @name VRolesGrantsCreate
   * @request POST:/api/v{version}/roles/grants
   * @secure
   */
  vRolesGrantsCreate = (version: string, data: GrantRoleReq, params: RequestParams = {}) =>
    this.request<RoleGrantRes, any>({
      path: `/api/v${version}/roles/grants`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc staff roles, !A174) — revoke a zinc grant. Owner only.
   * 409 role_last_owner when no owner would remain.
   *
   * @tags Role
   * @name VRolesGrantsDelete
   * @request DELETE:/api/v{version}/roles/grants/{userId}/{role}
   * @secure
   */
  vRolesGrantsDelete = (
    userId: string,
    role: string,
    version: string,
    query?: { reason?: string },
    params: RequestParams = {},
  ) =>
    this.request<RoleGrantRes, any>({
      path: `/api/v${version}/roles/grants/${encodeURIComponent(userId)}/${encodeURIComponent(role)}`,
      method: 'DELETE',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc admin audit trail, !A162 / !A174) — the append-only admin
   * money audit trail, newest first, keyset paged. OWNER only (a plain admin
   * gets 403). `from` inclusive, `to` exclusive (UTC); `limit` 1..200.
   * `types` = comma-separated exact event types.
   *
   * @tags Admin
   * @name VAdminAuditList
   * @request GET:/api/v{version}/admin/audit
   * @secure
   */
  vAdminAuditList = (
    version: string,
    query?: {
      walletId?: string;
      withdrawalId?: string;
      actorId?: string;
      types?: string;
      /** @format date-time */
      from?: string;
      /** @format date-time */
      to?: string;
      /** @format int64 */
      cursor?: number;
      /** @format int32 */
      limit?: number;
    },
    params: RequestParams = {},
  ) =>
    this.request<AdminAuditPageRes, any>({
      path: `/api/v${version}/admin/audit`,
      method: 'GET',
      query: query,
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc cash float) — owner-only cash float overview.
   *
   * @tags CashFloat
   * @name VAdminCashFloatList
   * @request GET:/api/v{version}/admin/cash-float
   * @secure
   */
  vAdminCashFloatList = (version: string, params: RequestParams = {}) =>
    this.request<CashFloatRes, any>({
      path: `/api/v${version}/admin/cash-float`,
      method: 'GET',
      secure: true,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc cash float) — leave a wallet (user id or email) out of the float. Owner only.
   *
   * @tags CashFloat
   * @name VAdminCashFloatExclusionsCreate
   * @request POST:/api/v{version}/admin/cash-float/exclusions
   * @secure
   */
  vAdminCashFloatExclusionsCreate = (version: string, data: ExcludeWalletReq, params: RequestParams = {}) =>
    this.request<CashFloatExclusionRes, any>({
      path: `/api/v${version}/admin/cash-float/exclusions`,
      method: 'POST',
      body: data,
      secure: true,
      type: ContentType.Json,
      format: 'json',
      ...params,
    });
  /**
   * HAND-ADDED (zinc cash float) — put a wallet back into the float. Owner only.
   *
   * @tags CashFloat
   * @name VAdminCashFloatExclusionsDelete
   * @request DELETE:/api/v{version}/admin/cash-float/exclusions/{userId}
   * @secure
   */
  vAdminCashFloatExclusionsDelete = (userId: string, version: string, params: RequestParams = {}) =>
    this.request<CashFloatExclusionRes, any>({
      path: `/api/v${version}/admin/cash-float/exclusions/${encodeURIComponent(userId)}`,
      method: 'DELETE',
      secure: true,
      format: 'json',
      ...params,
    });
}
