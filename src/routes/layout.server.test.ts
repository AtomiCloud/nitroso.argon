/**
 * The root layout loader fetches the signed-in user from zinc on every page.
 * A 2xx whose body is not a user (null / empty / malformed) must take the
 * same path as a failed fetch — redirect to /register, or the bare session on
 * /register itself — and never throw `Cannot read properties of null
 * (reading 'principal')`.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { isRedirect } from '@sveltejs/kit';

vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: {} }) };
});
vi.mock('@auth/sveltekit/client', () => ({ signIn: vi.fn() }));

const { load } = await import('./+layout.server');

const SUB = 'user-1';
const EMAIL = 'owner@example.test';

function jwt(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64(payload)}.sig`;
}

const exp = Math.floor(Date.now() / 1000) + 3600;
const session = {
  user: { email: EMAIL },
  access_token: jwt({ sub: SUB, roles: [], exp }),
  id_token: jwt({ sub: SUB, email: EMAIL, email_verified: true, exp }),
};

const validUser = {
  principal: { id: SUB, username: 'owner', email: EMAIL, emailVerified: true, roles: [] as string[] },
  wallet: { id: 'w1', usable: 0 },
};

let userGet: () => Response;
const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
  const url = String(input);
  if (url.includes(`/User/${SUB}`)) return userGet();
  return new Response(null, { status: 404 });
});

const json = (status: number, body: unknown, contentType = 'application/json') =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': contentType } });

// zinc's response while Neon was resuming (57P01 → unhandled 500)
const ZINC_500 = {
  type: 'https://tools.ietf.org/html/rfc9110#section-15.6.1',
  title: 'An error occurred while processing your request.',
  status: 500,
  traceId: '00-abc-def-00',
};

function run(routeId: string) {
  return load({
    locals: { getSession: async () => session, locale: 'en' },
    route: { id: routeId },
  } as never);
}

/** what the loader did: returned data, redirected, or threw something else */
async function outcome(
  routeId: string,
): Promise<{ kind: 'data'; data: Record<string, unknown> } | { kind: 'redirect'; status: number; location: string }> {
  try {
    return { kind: 'data', data: (await run(routeId)) as Record<string, unknown> };
  } catch (e) {
    if (isRedirect(e)) return { kind: 'redirect', status: e.status, location: e.location };
    throw e;
  }
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'debug').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('root layout loader — user GET fails or has no user', () => {
  const failures: [string, () => Response][] = [
    ['500 problem+json (zinc DB call failed)', () => json(500, ZINC_500, 'application/problem+json')],
    ['200 with a null body', () => json(200, null)],
    ['200 with an empty body', () => json(200, undefined)],
    ['200 with a body that is not a user', () => json(200, { wallet: {} })],
  ];

  it.each(failures)('%s: redirects to /register like any failed fetch, never throws', async (_name, res) => {
    userGet = res;
    expect(await outcome('/withdrawals')).toEqual({ kind: 'redirect', status: 307, location: '/register' });
  });

  it.each(failures)('%s on /register: returns the bare session like any failed fetch', async (_name, res) => {
    userGet = res;
    const r = await outcome('/register');
    expect(r.kind).toBe('data');
    if (r.kind !== 'data') return;
    expect(r.data.session).toBe(session);
    expect(r.data.user).toBeUndefined();
  });
});

describe('root layout loader — a real user is unchanged', () => {
  it('returns the user and does not redirect', async () => {
    userGet = () => json(200, validUser);
    const r = await outcome('/withdrawals');
    expect(r.kind).toBe('data');
    if (r.kind !== 'data') return;
    expect(r.data.user).toEqual(validUser);
    expect(r.data.session).toBe(session);
  });

  it('on /register, an existing user is sent home', async () => {
    userGet = () => json(200, validUser);
    expect(await outcome('/register')).toEqual({ kind: 'redirect', status: 307, location: '/' });
  });
});

describe('root layout viewer zone data', () => {
  it('returns request-specific zones on signed-out and public early paths', async () => {
    for (const route of ['/', '/terms', '/privacy']) {
      for (const zone of ['America/Los_Angeles', 'Asia/Singapore', null]) {
        const data = await load({
          locals: { getSession: async () => (route === '/' ? null : session), locale: 'en', viewerTimeZone: zone },
          route: { id: route },
        } as never);
        expect(data).toMatchObject({ viewerTimeZone: zone });
      }
    }
  });
  it('returns the zone on registration and authenticated paths too', async () => {
    userGet = () => json(200, null);
    expect(
      await load({
        locals: { getSession: async () => session, locale: 'en', viewerTimeZone: 'America/Los_Angeles' },
        route: { id: '/register' },
      } as never),
    ).toMatchObject({ viewerTimeZone: 'America/Los_Angeles' });
    userGet = () => json(200, validUser);
    expect(
      await load({
        locals: { getSession: async () => session, locale: 'en', viewerTimeZone: 'Asia/Singapore' },
        route: { id: '/' },
      } as never),
    ).toMatchObject({ viewerTimeZone: 'Asia/Singapore' });
  });
});
