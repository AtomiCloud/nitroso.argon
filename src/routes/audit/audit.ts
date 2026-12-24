// Pure helpers for the owner-only "Audit trail" page (!A162 / !A174).
// The API (zinc GET /api/v1/admin/audit) is an open set of event types: every
// KNOWN type maps to a friendly i18n label and a filter group; an unknown type
// (a newer zinc) renders by its raw name and is never dropped.
import { parseDate } from '@internationalized/date';
import { zoneDayStartMs } from '$lib/time/zone-day';
import { validTimeZone } from '$lib/time/viewer-zone';
import type { AdminAuditEventRes } from '$lib/api/core/data-contracts';

export const GROUPS = ['wallet', 'withdrawals', 'fees', 'bookings', 'pricing', 'roles', 'cashFloat'] as const;
export type AuditGroup = (typeof GROUPS)[number];

// every event type zinc writes today (Domain/Audit/AdminAudit.cs) → its filter group
const TYPE_GROUP: Record<string, AuditGroup> = {
  'wallet.admin_inflow': 'wallet',
  'wallet.admin_outflow': 'wallet',
  'wallet.promo': 'wallet',
  'wallet.pieces_backfill': 'wallet',

  'withdrawal.create_for_user': 'withdrawals',
  'withdrawal.approve': 'withdrawals',
  'withdrawal.reject': 'withdrawals',
  'withdrawal.cancel': 'withdrawals',
  'withdrawal.manual_complete': 'withdrawals',
  'withdrawal.force_complete_payout': 'withdrawals',
  'withdrawal.requeue': 'withdrawals',
  'withdrawal.payout_proven_retired': 'withdrawals',
  'withdrawal.paynow_details': 'withdrawals',
  'withdrawal.leg.mark_paid': 'withdrawals',
  'withdrawal.leg.switch_to_paynow': 'withdrawals',
  'withdrawal.leg.claim_manual': 'withdrawals',
  'withdrawal.leg.release_manual': 'withdrawals',
  'withdrawal.leg.resolve_late_settlement': 'withdrawals',
  'withdrawal.leg.paid_by_hand': 'withdrawals',
  'withdrawal.leg.hand_pay_started': 'withdrawals',
  'withdrawal.leg.hand_pay_released': 'withdrawals',
  'withdrawal.leg.resolve_paid_after_failure': 'withdrawals',
  'withdrawal.leg.paid_after_hand_payment': 'withdrawals',
  'withdrawal.leg.both_refunds_settled': 'withdrawals',
  'withdrawal.leg.refund_found_after_override': 'withdrawals',
  'withdrawal.pieces_fallback': 'withdrawals',
  'withdrawal.email_uncertain': 'withdrawals',
  'withdrawal.email_gave_up': 'withdrawals',
  'reconcile.gave_up': 'withdrawals',
  'withdrawal.refund_reconcile_attach': 'withdrawals',
  'withdrawal.refund_rejected_by_card': 'withdrawals',
  'withdrawal.card_refund_refusal': 'withdrawals',

  'fee.add': 'fees',
  'fee.cancel': 'fees',
  'withdrawal_settings.create': 'fees',
  'funding_loss.resolve': 'fees',
  'payment.resync_restore': 'fees',
  'payment.method_backfill': 'fees',
  'payment.sync': 'fees',

  'booking.refund': 'bookings',
  'booking.complete': 'bookings',
  'booking.complete_no_collect': 'bookings',
  'booking.revert': 'bookings',
  'booking.duplicate': 'bookings',
  'booking.recovery_expire': 'bookings',
  'booking.cancel': 'bookings',
  'booking.terminate': 'bookings',
  'booking.purchase': 'bookings',
  'booking.prioritize': 'bookings',
  'booking.cancel_override': 'bookings',
  'booking.ticket_after_refund': 'bookings',

  'pricing.cost.create': 'pricing',
  'pricing.cost_policy.create': 'pricing',
  'pricing.cost_policy.update': 'pricing',
  'pricing.cost_policy.delete': 'pricing',
  'pricing.discount.create': 'pricing',
  'pricing.discount.update': 'pricing',
  'pricing.discount.delete': 'pricing',
  'pricing.priority_settings.set': 'pricing',
  'pricing.priority_access.add': 'pricing',
  'pricing.priority_access.remove': 'pricing',
  'pricing.ktmb_cost.set': 'pricing',
  'pricing.ktmb_fx.set': 'pricing',
  'pricing.extra_role.grant': 'pricing',
  'pricing.extra_role.remove': 'pricing',

  'role.grant': 'roles',
  'role.revoke': 'roles',

  'cash_float.exclude': 'cashFloat',
  'cash_float.include': 'cashFloat',
};

export const KNOWN_TYPES: string[] = Object.keys(TYPE_GROUP);

export function groupOf(type: string): AuditGroup | undefined {
  return Object.prototype.hasOwnProperty.call(TYPE_GROUP, type) ? TYPE_GROUP[type] : undefined;
}

/** Exact event types of a group (sent to zinc as `types=`). */
export function groupTypes(group: AuditGroup): string[] {
  return KNOWN_TYPES.filter(t => TYPE_GROUP[t] === group);
}

export function isGroup(v: unknown): v is AuditGroup {
  return typeof v === 'string' && (GROUPS as readonly string[]).includes(v);
}

/** i18n key of a KNOWN type's plain-words label; undefined for an unknown type (render the raw type). */
export function typeLabelKey(type: string): string | undefined {
  return groupOf(type) ? `audit.type.${type.replace(/\./g, '_')}` : undefined;
}

/**
 * What to show for an event type: the plain-words label of a KNOWN type, else a readable sentence made from the key
 * ("withdrawal.leg.some_new_thing" -> "Withdrawal leg some new thing"), never the raw key. The raw key stays on the
 * detail page for support.
 */
export function typeText(type: string, label: (key: string) => string): string {
  const key = typeLabelKey(type);
  if (key) return label(key);
  const words = type.replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : type;
}

export function groupLabelKey(group: AuditGroup): string {
  return `audit.group.${group}`;
}

const KINDS = ['admin', 'tin', 'user', 'system'];

// ---------------------------------------------------------------- who

/** First 8 characters of an id — enough to recognise, short enough for a phone. */
export function shortId(id: string): string {
  return id.length > 8 ? id.slice(0, 8) : id;
}

export type Actor = { kind: 'system' } | { kind: 'tin' } | { kind: 'person'; id: string; actorKind: string }; // admin / user (or an unknown kind): a real account

/** Who acted: zinc itself, the tin automation, or an account (admin / user). */
export function actorOf(e: Pick<AdminAuditEventRes, 'actorId' | 'actorKind'>): Actor {
  const k = (e.actorKind ?? '').toLowerCase();
  if (k === 'system') return { kind: 'system' };
  if (k === 'tin') return { kind: 'tin' };
  return { kind: 'person', id: e.actorId, actorKind: KINDS.includes(k) ? k : 'unknown' };
}

// ---------------------------------------------------------------- money

export type Money = { sign: '+' | '−' | ''; amount: number | null; fee: number | null };

/** Amount with its credit / debit sign (credit +, debit −, none unsigned) and the fee, if any. */
export function moneyOf(e: Pick<AdminAuditEventRes, 'amount' | 'fee' | 'direction'>): Money {
  const d = (e.direction ?? '').toLowerCase();
  return {
    sign: d === 'credit' ? '+' : d === 'debit' ? '−' : '',
    amount: e.amount ?? null,
    fee: e.fee ?? null,
  };
}

// ---------------------------------------------------------------- filters

export type AuditFilters = {
  group: AuditGroup | '';
  actorId: string;
  withdrawalId: string;
  walletId: string;
  /** viewer calendar day yyyy-MM-dd, inclusive */
  from: string;
  /** viewer calendar day yyyy-MM-dd, inclusive */
  to: string;
};

export const EMPTY_FILTERS: AuditFilters = { group: '', actorId: '', withdrawalId: '', walletId: '', from: '', to: '' };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function validDay(v: string): boolean {
  // round-trip: JS silently rolls 2026-02-31 over to March
  if (!DAY.test(v)) return false;
  const t = new Date(`${v}T00:00:00Z`).getTime();
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v;
}

/** Start of a viewer calendar day as UTC. Invalid days or zones are ignored. */
export function viewerDayStartIso(day: string, zone: string | null): string | undefined {
  if (!validDay(day) || !validTimeZone(zone)) return undefined;
  return new Date(zoneDayStartMs(parseDate(day), zone!)).toISOString();
}

/** Exclusive end = next calendar midnight, including 23/25-hour daylight saving days. */
export function viewerDayEndExclusiveIso(day: string, zone: string | null): string | undefined {
  if (!validDay(day) || !validTimeZone(zone)) return undefined;
  return new Date(zoneDayStartMs(parseDate(day).add({ days: 1 }), zone!)).toISOString();
}

/** Filters ← query string (deep links: ?withdrawalId=&walletId=&actorId=&group=&from=&to=). */
export function filtersFromSearch(p: URLSearchParams): AuditFilters {
  const group = p.get('group') ?? '';
  return {
    group: isGroup(group) ? group : '',
    actorId: (p.get('actorId') ?? '').trim(),
    withdrawalId: (p.get('withdrawalId') ?? '').trim(),
    walletId: (p.get('walletId') ?? '').trim(),
    from: validDay(p.get('from') ?? '') ? (p.get('from') as string) : '',
    to: validDay(p.get('to') ?? '') ? (p.get('to') as string) : '',
  };
}

/** Query string ← filters (only non-empty values), without the leading "?". */
export function filtersToSearch(f: AuditFilters): string {
  const p = new URLSearchParams();
  for (const k of ['group', 'actorId', 'withdrawalId', 'walletId', 'from', 'to'] as const) {
    if (f[k]) p.set(k, f[k]);
  }
  return p.toString();
}

export function hasFilters(f: AuditFilters): boolean {
  return Object.values(f).some(v => v !== '');
}

export type AuditQuery = {
  walletId?: string;
  withdrawalId?: string;
  actorId?: string;
  types?: string;
  from?: string;
  to?: string;
  cursor?: number;
  limit: number;
};

export const PAGE_SIZE = 50;

/** The zinc query for these filters; cursor is the previous page's nextCursor. */
export function buildQuery(
  f: AuditFilters,
  zone: string | null,
  cursor?: number | null,
  limit = PAGE_SIZE,
): AuditQuery {
  const q: AuditQuery = { limit };
  if (f.walletId) q.walletId = f.walletId;
  if (f.withdrawalId) q.withdrawalId = f.withdrawalId;
  if (f.actorId) q.actorId = f.actorId;
  if (f.group) q.types = groupTypes(f.group).join(',');
  const from = viewerDayStartIso(f.from, zone);
  if (from) q.from = from;
  const to = viewerDayEndExclusiveIso(f.to, zone);
  if (to) q.to = to;
  if (cursor != null) q.cursor = cursor;
  return q;
}

// ---------------------------------------------------------------- paging

/** Whether a (possibly older zinc) answer row belongs to the chosen group — zinc filters too; this is the safety net. */
export function inGroup(e: Pick<AdminAuditEventRes, 'type'>, group: AuditGroup | ''): boolean {
  return group === '' || groupOf(e.type) === group;
}

/** Append the next page below the loaded ones; a row seen twice (a concurrent write shifted a page) is kept once. */
export function appendPage(
  loaded: AdminAuditEventRes[],
  page: AdminAuditEventRes[],
  group: AuditGroup | '' = '',
): AdminAuditEventRes[] {
  const seen = new Set(loaded.map(e => e.id));
  const out = [...loaded];
  for (const e of page) {
    if (seen.has(e.id) || !inGroup(e, group)) continue;
    seen.add(e.id);
    out.push(e);
  }
  return out;
}

/** The cursor of the next page, or null when this was the last one. */
export function nextCursorOf(page: { nextCursor?: number | null } | null | undefined): number | null {
  return page?.nextCursor ?? null;
}

// ---------------------------------------------------------------- details

/** details as sorted [key, value] pairs, nulls shown as "—"; raw (ids and enum words only). */
export function detailRows(details: Record<string, string | null> | null | undefined): [string, string][] {
  return Object.entries(details ?? {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => [k, v == null || v === '' ? '—' : v]);
}

// ---------------------------------------------------------------- deep links

/** Link to the audit trail pre-filtered (other pages show it to owners only). */
export function auditHref(f: Partial<AuditFilters>): string {
  const qs = filtersToSearch({ ...EMPTY_FILTERS, ...f });
  return qs ? `/audit?${qs}` : '/audit';
}

// ---------------------------------------------------------------- validation

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What would make zinc answer 400 for these filters, caught before asking: a non-GUID id, or From after To. */
export function filterProblem(f: AuditFilters): 'badId' | 'badRange' | null {
  if ((f.withdrawalId && !GUID.test(f.withdrawalId)) || (f.walletId && !GUID.test(f.walletId))) return 'badId';
  if (f.from && f.to && f.from > f.to) return 'badRange'; // yyyy-MM-dd compares as text
  return null;
}

// ---------------------------------------------------------------- approve legs

export interface ApproveLeg {
  legId: string;
  legNo: number;
  rail: 'Card' | 'PayNow';
  gross: number;
  net: number;
  attempt: number;
}

const MONEY = /^\d+(\.\d{1,2})?$/;

/**
 * The legs of a `withdrawal.approve` event. zinc writes `details.legs` as `legId:legNo:rail:gross:net:attempt`
 * joined by `;` (Domain/Withdrawal/LegExecution.cs). Anything that does not parse returns null (never a guess),
 * so an older or newer zinc simply shows the plain Details.
 */
export function parseApproveLegs(details: Record<string, string | null> | null | undefined): ApproveLeg[] | null {
  const raw = details?.legs;
  if (!raw) return null;
  const out: ApproveLeg[] = [];
  for (const part of raw.split(';')) {
    const f = part.split(':');
    if (f.length !== 6) return null;
    const [legId, legNo, rail, gross, net, attempt] = f;
    if (!GUID.test(legId) || (rail !== 'Card' && rail !== 'PayNow')) return null;
    if (!/^\d+$/.test(legNo) || !/^\d+$/.test(attempt) || !MONEY.test(gross) || !MONEY.test(net)) return null;
    out.push({ legId, legNo: Number(legNo), rail, gross: Number(gross), net: Number(net), attempt: Number(attempt) });
  }
  return out.length > 0 ? out : null;
}

/** A decimal string such as "57.60" from the details, or null. */
export function detailMoney(v: string | null | undefined): number | null {
  return v != null && MONEY.test(v) ? Number(v) : null;
}

export interface ApproveLegDetail {
  legNo: number;
  rail: 'Card' | 'PayNow';
  /** card brand as zinc stores it ("visa"); null for PayNow or unknown. Never the last4 and never a payee. */
  cardBrand: string | null;
  paymentId: string | null;
  /** when the refunded payment topped the wallet up (ISO), null when unknown */
  topUpAt: string | null;
  gross: number;
  fee: number;
  net: number;
}

/**
 * `details.legDetail` of a `withdrawal.approve` event (zinc approve-audit PR): entries joined by `;`, in the order
 * of `details.legs`, each `legNo|rail|cardBrand|paymentId|topUpAt|gross|fee|net` (empty = unknown). Older rows
 * have no such key and anything unreadable returns null, so the row falls back to what `legs` and the live
 * withdrawal show.
 */
export function parseLegDetail(
  details: Record<string, string | null> | null | undefined,
): Map<number, ApproveLegDetail> | null {
  const raw = details?.legDetail;
  if (!raw) return null;
  const out = new Map<number, ApproveLegDetail>();
  for (const part of raw.split(';')) {
    const f = part.split('|');
    if (f.length !== 8) return null;
    const [legNo, rail, brand, paymentId, topUpAt, gross, fee, net] = f;
    if (!/^\d+$/.test(legNo) || (rail !== 'Card' && rail !== 'PayNow')) return null;
    if (!MONEY.test(gross) || !MONEY.test(fee) || !MONEY.test(net)) return null;
    if (topUpAt !== '' && !Number.isFinite(Date.parse(topUpAt))) return null;
    if (paymentId !== '' && !GUID.test(paymentId)) return null;
    out.set(Number(legNo), {
      legNo: Number(legNo),
      rail,
      cardBrand: brand || null,
      paymentId: paymentId || null,
      topUpAt: topUpAt || null,
      gross: Number(gross),
      fee: Number(fee),
      net: Number(net),
    });
  }
  return out.size > 0 ? out : null;
}
