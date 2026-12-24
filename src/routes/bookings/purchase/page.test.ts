import { beforeEach, describe, expect, it, vi } from 'vitest';

const bookings = vi.hoisted(() => vi.fn());
const ok = (data: unknown) => () => Promise.resolve({ ok: true, data });
vi.mock('../../../store', () => ({
  NewApi: () => ({
    vBookingDetail: bookings,
    vTimingDetail: ok({ principal: { timings: ['10:00:00'] } }),
    vPassengerDetail: ok([]),
    vCostSummaryDetail: ok({ final: 10 }),
    vBookingPriorityEligibilityDetail: ok({ eligible: false, fee: 0 }),
  }),
}));
vi.mock('$lib/i18n', () => ({ loadError: async () => 'failed' }));
import { load } from './+page';

const run = (query: string) =>
  load({
    parent: async () => ({ session: {}, user: { principal: { id: 'signed-in' } }, locale: 'en' }),
    url: new URL(`https://shop.test/bookings/purchase?date=13-01-2099&time=10:00:00&direction=WToJ${query}`),
    fetch: vi.fn(),
    depends: vi.fn(),
  } as unknown as Parameters<typeof load>[0]);

beforeEach(() => {
  bookings.mockReset().mockResolvedValue({ ok: true, data: [{ id: 'booking-1' }] });
});

describe('purchase page', () => {
  it.each([
    ['&userId=buyer-1', 'buyer-1'],
    ['', 'signed-in'],
  ])('reads the bookings of the buyer on exactly this train (%s)', async (query, UserId) => {
    expect(await run(query)).toMatchObject({ result: ['ok', expect.anything()], booked: [{ id: 'booking-1' }] });
    expect(bookings).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({ UserId, Date: '13-01-2099', Time: '10:00:00', Direction: 'WToJ' }),
    );
  });
  it('still sells when that read fails', async () => {
    bookings.mockRejectedValue(new Error('down'));
    expect(await run('')).toMatchObject({ result: ['ok', expect.anything()], booked: [] });
  });
});
