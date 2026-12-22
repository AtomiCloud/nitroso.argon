// Old-style PayNow Approve: could part of this payout go back to the customer's card(s) instead?
// Card money leaving by PayNow is the stolen-card cash-out pattern, so the admin sees it BEFORE pressing Approve.
//
// The rule (pure, cents): the customer's wallet money is `usable + withdrawReserve` (the reserve holds this payout and
// any other pending ones; booking reserve is not withdrawable). `pool` is zinc's card-only refundable pool (card /
// Google Pay / Apple Pay payments inside the refund window, minus refunds already made). Money that is NOT card money is
// `max(0, walletMoney - pool)`: PayNow can carry that much without touching a card. Whatever of this payout is above it
// could have been refunded to a card: `cardShare = amount - min(amount, nonCard)`. Warn when `cardShare > 0`.
// Approve is never blocked by this. An older zinc, a failed read or an answer that does not parse = no warning, only a
// small "card check unavailable" note.
import type { PieceCardRes, RefundablePoolRes, WalletPrincipalRes } from '$lib/api/core/data-contracts';
import { cardBrand, cardLast4 } from './pieces/badges';
import { boxTitle, walletVia, type Translate } from './pieces/sheet';

const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const money = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const cents = (v: number) => Math.round(v * 100);

/** zinc's card-only pool and the window it was computed over; anything partial is refused. */
export function parsePool(v: unknown): RefundablePoolRes | null {
  if (!object(v) || !money(v.pool)) return null;
  const windowDays =
    typeof v.windowDays === 'number' && Number.isFinite(v.windowDays) && v.windowDays > 0 ? v.windowDays : 0;
  return { pool: v.pool, windowDays };
}

/** The customer's id and wallet from the withdrawal read (`user.id`, `wallet`); null when either is missing or odd. */
export function parseOwner(v: unknown): { userId: string; wallet: WalletPrincipalRes } | null {
  if (!object(v) || !object(v.user) || typeof v.user.id !== 'string' || v.user.id === '') return null;
  const w = v.wallet;
  if (!object(w) || !money(w.usable) || !money(w.withdrawReserve)) return null;
  return { userId: v.user.id, wallet: w as unknown as WalletPrincipalRes };
}

export interface CardCheck {
  /** the whole wallet's withdrawable money (usable + withdrawReserve) */
  walletMoney: number;
  /** card money (zinc's pool) */
  pool: number;
  /** money that is not card money: PayNow can carry this much without touching a card */
  nonCard: number;
  /** the part of this payout that could be refunded to a card instead */
  cardShare: number;
  windowDays: number;
}

export function cardCheck(amount: number, wallet: WalletPrincipalRes, pool: RefundablePoolRes): CardCheck | null {
  if (!money(amount) || !money(wallet.usable) || !money(wallet.withdrawReserve) || !money(pool.pool)) return null;
  const walletC = cents(wallet.usable) + cents(wallet.withdrawReserve);
  const poolC = cents(pool.pool);
  const amountC = cents(amount);
  const nonCardC = Math.max(0, walletC - poolC);
  const shareC = amountC - Math.min(amountC, nonCardC);
  return {
    walletMoney: walletC / 100,
    pool: poolC / 100,
    nonCard: nonCardC / 100,
    cardShare: shareC / 100,
    windowDays: pool.windowDays,
  };
}

export const hasCardMoney = (c: CardCheck | null): c is CardCheck => c != null && c.cardShare > 0;

export interface CardLine {
  label: string;
  available: number;
}

/** The customer's cards from GET Withdrawal/sources (card sources with money in them); [] on anything odd. */
export function cardLines(data: unknown, t: Translate, unknown: string): CardLine[] {
  if (!object(data) || !Array.isArray(data.sources)) return [];
  const lines: CardLine[] = [];
  for (const s of data.sources) {
    if (!object(s) || s.kind !== 'card' || !money(s.available) || s.available <= 0) continue;
    // a malformed card field is skipped here: the brand/last4 helpers would throw on it and hold the whole check
    if (
      object(s.card) &&
      ((s.card.brand != null && typeof s.card.brand !== 'string') ||
        (s.card.last4 != null && typeof s.card.last4 !== 'string'))
    )
      continue;
    const card = (object(s.card) ? s.card : null) as unknown as PieceCardRes | null;
    const via = walletVia(s.via);
    const label = boxTitle({ kind: 'card', brand: cardBrand(card), last4: via ? '' : cardLast4(card), via }, t);
    lines.push({ label: label || unknown, available: s.available });
  }
  return lines;
}
