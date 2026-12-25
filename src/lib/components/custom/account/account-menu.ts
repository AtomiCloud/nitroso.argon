// The account menu, grouped under small headings for staff. Links, labels, hrefs and role rules are the ones the
// menu always had; only the grouping and the order inside a group are new. A customer keeps the flat list, no
// headings. A group with no link for the role is dropped, so no empty heading is ever shown.

export interface MenuLink {
  id: string;
  href: string;
  /** i18n key under account.* */
  label: string;
  /** label values (the balance amount) are supplied by the component */
  balance?: boolean;
}

export interface MenuGroup {
  id: string;
  /** i18n key of the heading, or null for the customer's flat list */
  heading: string | null;
  links: MenuLink[];
}

interface Roles {
  roles?: string[] | null;
}

export const isStaff = (session: Roles | null | undefined) => !!session?.roles?.includes('admin');
// the owner links live inside the admin block, as they always did
export const isOwnerStaff = (session: Roles | null | undefined) =>
  isStaff(session) && !!session?.roles?.includes('owner');

export function accountMenuGroups(
  session: Roles | null | undefined,
  user: { principal?: { id?: string } | null; wallet?: { id?: string } | null } | null | undefined,
): MenuGroup[] {
  const admin = isStaff(session);
  const owner = isOwnerStaff(session);
  // a customer is scoped to themselves; staff see everyone
  const scoped = (path: string) => (admin ? path : `${path}?userId=${user?.principal?.id}`);
  const link = (id: string, href: string, label: string, extra: Partial<MenuLink> = {}): MenuLink => ({
    id,
    href,
    label,
    ...extra,
  });

  const balance = link('balance', `/wallets/${user?.wallet?.id}`, 'balance', { balance: true });
  const bookings = link('bookings', scoped('/bookings'), 'manageBookings');
  const passengers = link('passengers', scoped('/passengers'), 'passengers');
  const withdrawals = link('withdrawals', scoped('/withdrawals'), 'withdrawals');
  const transactions = link('transactions', scoped('/transactions'), 'transactions');
  const profile = link('profile', '/profile', 'profile');

  if (!admin) {
    // the thin line between the balance and the rest is part of today's customer menu
    return [
      { id: 'flat-balance', heading: null, links: [balance] },
      { id: 'flat', heading: null, links: [bookings, passengers, withdrawals, transactions, profile] },
    ];
  }

  const groups: MenuGroup[] = [
    {
      id: 'operations',
      heading: 'groupOperations',
      links: [
        bookings,
        passengers,
        link('users', '/users', 'users'),
        link('serviceSwitches', '/service-switches', 'serviceSwitches'),
      ],
    },
    {
      id: 'money',
      heading: 'groupMoney',
      links: [
        link('searchPayments', '/payments/search', 'searchPayments'),
        link('wallets', '/wallets', 'wallets'),
        withdrawals,
        transactions,
        link('repairPayments', '/payments/repair', 'repairPayments'),
        link('fundingLosses', '/funding-losses', 'fundingLosses'),
        ...(owner ? [link('cashFloat', '/cash-float', 'cashFloat')] : []),
      ],
    },
    {
      id: 'prices',
      heading: 'groupPrices',
      links: [
        link('costs', '/costs', 'costs'),
        link('discounts', '/discounts', 'discounts'),
        link('fees', '/fees', 'fees'),
      ],
    },
    {
      id: 'reports',
      heading: 'groupReports',
      links: [
        link('stats', '/stats', 'stats'),
        link('analysis', '/analysis', 'analysis'),
        ...(owner ? [link('pnl', '/pnl', 'pnl'), link('audit', '/audit', 'audit')] : []),
      ],
    },
  ];
  if (owner)
    groups.push({
      id: 'partners',
      heading: 'groupPartners',
      links: [
        link('partners', '/partners', 'partners'),
        link('invoices', '/partners/invoices', 'invoices'),
        link('roles', '/roles', 'roles'),
      ],
    });
  groups.push({ id: 'mine', heading: 'groupMine', links: [balance, profile] });
  return groups.filter(g => g.links.length > 0);
}
