import type { AdminWalletPiecesRes } from '$lib/api/core/data-contracts';

// zinc's LotSource / LotContainer enums, in declaration order, in case the API emits numbers
const SOURCES = ['Card', 'PayNow', 'AdminCredit', 'Promo', 'Unknown'];
const CONTAINERS = ['Usable', 'BookingReserve', 'WithdrawReserve'];

const name = (v: string | number | null | undefined, names: string[]): string =>
  v == null ? '—' : typeof v === 'number' ? (names[v] ?? String(v)) : v;

/** The admin ledger as flat table rows. Enum values may arrive as names or numbers. */
export function adminPiecesView(res: AdminWalletPiecesRes) {
  return {
    broken: res.piecesBroken === true,
    balance: res.balance,
    nextSkip: res.nextMovementSkip ?? null,
    pieces: (res.pieces ?? []).map(p => ({ ...p, source: name(p.source, SOURCES) })),
    movements: (res.movements ?? []).map(m => ({
      ...m,
      from: name(m.from, CONTAINERS),
      to: name(m.to, CONTAINERS),
    })),
  };
}
