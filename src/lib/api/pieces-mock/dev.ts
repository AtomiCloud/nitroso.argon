import type { PiecesScenario } from './fixtures';

let instance: typeof fetch | undefined;
let passthroughRef: typeof fetch | undefined;

/**
 * The fake is loaded on first use through a dynamic import, so none of the
 * fixtures/server code is even reachable unless the dev switch below is on.
 */
function lazyMockFetch(scenario: PiecesScenario, admin: boolean): typeof fetch {
  let real: Promise<typeof fetch> | undefined;
  return async (...args) => {
    real ??= import('./server').then(m =>
      m.createPiecesMockFetch({ scenario, admin, passthrough: (...a) => (passthroughRef ?? fetch)(...a) }),
    );
    return (await real)(...args);
  };
}

/**
 * Dev-only switch. `VITE_PIECES_MOCK=<scenario> bun run dev` routes the
 * pieces endpoints to the in-browser fake (./server.ts); everything else goes
 * to the real fetch. In a production build `import.meta.env.DEV` is the
 * literal `false`, so this returns undefined and the mock (fixtures included)
 * is not part of the bundle. The fake is a singleton so a withdrawal created on
 * one page exists on the next.
 */
export function devPiecesMockFetch(passthrough?: typeof fetch): typeof fetch | undefined {
  if (!import.meta.env.DEV) return undefined;
  const scenario = import.meta.env.VITE_PIECES_MOCK as PiecesScenario | undefined;
  if (!scenario) return undefined;
  if (passthrough) passthroughRef = passthrough;
  instance ??= lazyMockFetch(scenario, import.meta.env.VITE_PIECES_MOCK_ADMIN === '1');
  return instance;
}
