// The exact card refunds an old-style "back to card" Approve would start (zinc: GET admin/withdrawals/{id}/card-refund-preview).
// The admin reads it in the Approve dialog BEFORE pressing Approve. It is read-only and on demand, and an older zinc
// without the route (404) simply leaves the dialog on its plain "chosen at approval" wording.
import type { CardRefundPreviewFragmentRes, CardRefundPreviewRes, PieceCardRes } from '$lib/api/core/data-contracts';
import { boxTitle, type Translate } from './pieces/sheet';
import { cardBrand } from './pieces/badges';
import type { ProblemLike } from './pieces/problem';
import { typeSuffix } from './pieces/problem';

const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const money = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** Validate zinc's answer; anything partial is refused (the dialog then keeps its plain wording). */
export function parseCardRefundPreview(v: unknown): CardRefundPreviewRes | null {
  if (!object(v) || typeof v.withdrawalId !== 'string') return null;
  if (!money(v.gross) || !money(v.fee) || !money(v.net) || !Array.isArray(v.fragments) || v.fragments.length === 0)
    return null;
  for (const f of v.fragments) {
    if (!object(f) || typeof f.paymentId !== 'string' || !money(f.amount) || f.amount <= 0) return null;
    if (typeof f.topUpAt !== 'string' || !Number.isFinite(Date.parse(f.topUpAt))) return null;
    if (f.card != null) {
      if (!object(f.card)) return null;
      if (f.card.brand != null && typeof f.card.brand !== 'string') return null;
      if (f.card.last4 != null && typeof f.card.last4 !== 'string') return null;
    }
    if (f.source != null && typeof f.source !== 'string') return null;
  }
  return v as unknown as CardRefundPreviewRes;
}

/** "Visa •••• 4242" / "Visa via Google Pay" / "Visa" (brand only) / "" when the card is not stored. */
export function fragmentCardLabel(f: CardRefundPreviewFragmentRes, t: Translate): string {
  const brand = cardBrand({ brand: f.card?.brand ?? '', last4: f.card?.last4 ?? '' } as PieceCardRes);
  const via = f.via === 'googlepay' || f.via === 'applepay' ? f.via : null;
  if (!f.card && !via) return '';
  return boxTitle({ kind: 'card', brand, last4: via ? '' : (f.card?.last4 ?? ''), via }, t);
}

export type PreviewFailure =
  | { kind: 'pool'; required: number; available: number }
  | { kind: 'other'; problem: ProblemLike }
  | { kind: 'missing' };

/** Why there is no preview: the pool is too small (shown with its numbers), the route is missing (old zinc), or another problem. */
export function previewFailure(problem: ProblemLike): PreviewFailure {
  const code = typeSuffix(problem.type);
  if (code === 'insufficient_refundable_pool') {
    const d = object(problem.data) ? problem.data : {};
    if (money(d.required) && money(d.available)) return { kind: 'pool', required: d.required, available: d.available };
  }
  if (problem.status === 404 || problem.status === 405 || problem.status === 0) return { kind: 'missing' };
  return { kind: 'other', problem };
}

/**
 * A planned refund whose payment zinc says is NOT a card payment (PayNow, or no method stored): it cannot be refunded to
 * a card. An older zinc sends no `source`: nothing is flagged, the dialog behaves as before.
 */
export function isNonCardFragment(f: CardRefundPreviewFragmentRes): boolean {
  return typeof f.source === 'string' && f.source !== 'card';
}

/** The planned refunds that cannot go back to a card. */
export function nonCardFragments(p: CardRefundPreviewRes | null): CardRefundPreviewFragmentRes[] {
  return p ? p.fragments.filter(isNonCardFragment) : [];
}
