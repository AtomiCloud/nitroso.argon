// @vitest-environment jsdom
/**
 * A " · " separator that OPENS an element or a block (`<span>· {x}</span>`, `{#if c} · {x}{/if}`) loses its first space
 * in the client build: Svelte trims the whitespace at the start of every tag and block. The line then reads
 * "Approved a withdrawal· −S$44.85" (b7805594 dropped four separators this way; #481 restored them; three more spots were glued).
 *
 * Rule: such a separator is written as an expression, `{' · '}`. This file holds the rule, proves it against what the
 * client build really puts on screen, and scans every component with it.
 */
import { describe, expect, it } from 'vitest';
import { compile, parse } from 'svelte/compiler';
// @ts-expect-error svelte/internal ships no type declarations
import * as svelte from 'svelte/internal';

type Node = {
  type: string;
  name?: string;
  start?: number;
  end?: number;
  raw?: string;
  children?: Node[];
  else?: (Node & { elseif?: Node }) | null;
  pending?: Node | null;
  then?: Node | null;
  catch?: Node | null;
};

/** what puts nothing on screen before what follows it: a comment, a {@const}, the script and style tags */
function rendersNothing(node: Node): boolean {
  return (
    node.type === 'Comment' ||
    node.type === 'ConstTag' ||
    (node.type === 'Element' && (node.name === 'script' || node.name === 'style'))
  );
}

/** A node is the first thing its element or block puts on screen. */
const firstOnScreen = (siblings: Node[], index: number): boolean => siblings.slice(0, index).every(rendersNothing);

/** A string-literal expression that is only whitespace (`{' '}`): it keeps what follows apart from the word before. */
function isSpaceExpression(source: string, node: Node): boolean {
  return (
    ['MustacheTag', 'ExpressionTag'].includes(node.type) &&
    /^\{\s*(['"`])\s*\1\s*\}$/.test(source.slice(node.start, node.end))
  );
}

/** The child lists of an element or block. A second branch ({:else}, then, catch) starts a new first-child position. */
function branches(owner: Node): Node[][] {
  const out: Node[][] = [];
  if (Array.isArray(owner.children)) out.push(owner.children);
  if (Array.isArray(owner.else?.children)) out.push(owner.else!.children!);
  for (const key of ['pending', 'then', 'catch'] as const)
    if (Array.isArray(owner[key]?.children)) out.push(owner[key]!.children!);
  return out;
}

/**
 * Does rendered content stand right before `child`, which is itself the first thing where it stands, with no space
 * between? A text node that ends in a space keeps the word apart from what follows it; whitespace that opens its own
 * element or block is dropped, so it does not separate.
 */
function wordBefore(child: Node, ancestors: Node[], source: string): boolean {
  for (let level = ancestors.length - 1; level >= 0; level--) {
    const holder = ancestors[level];
    if (holder.else?.elseif === child) {
      child = holder; // {:else if}: the branch starts where its {#if} starts
      continue;
    }
    const list = branches(holder).find(k => k.includes(child)) ?? [];
    for (let j = list.indexOf(child) - 1; j >= 0; j--) {
      const s = list[j];
      if (rendersNothing(s)) continue;
      if (isSpaceExpression(source, s)) return false;
      if (s.type === 'Text') {
        if (s.raw?.trim()) return !/\s$/.test(s.raw);
        if (!firstOnScreen(list, j)) return false; // this whitespace is on screen: it separates
        continue; // dropped: what stands before it is what the child follows
      }
      return true;
    }
    child = holder;
  }
  return false;
}

/** A component's markup with its `<script>` and `<style>` bodies emptied line by line (positions stay true). */
function markup(source: string): string {
  return source.replace(
    /(<(script|style)\b[^>]*>)([\s\S]*?)(<\/\2\s*>)/g,
    (_all, open: string, _name: string, body: string, close: string) => open + body.replace(/[^\n]/g, '') + close,
  );
}

/** Every " · " of a component that the client build glues to the word before it: its line and that line's text. */
function gluedDots(source: string): { line: number; text: string }[] {
  const text = markup(source);
  const lines = source.split('\n');
  const found: { line: number; text: string }[] = [];
  const visit = (owner: Node, ancestors: Node[]) => {
    for (const kids of branches(owner)) {
      kids.forEach((node, index) => {
        const firstSpace = node.raw?.search(/\S/) ?? -1; // where the dot itself stands
        // the dot is TEXT that goes on: more words follow it here (a lone dot in its own tag is a styled separator)
        const goesOn = (node.raw ?? '').trim().length > 1 || kids.slice(index + 1).some(s => !rendersNothing(s));
        if (
          node.type === 'Text' &&
          /^\s*\u00b7/.test(node.raw ?? '') &&
          goesOn &&
          firstOnScreen(kids, index) &&
          wordBefore(owner, ancestors, text)
        ) {
          const line = text.slice(0, (node.start ?? 0) + Math.max(firstSpace, 0)).split('\n').length;
          found.push({ line, text: (lines[line - 1] ?? '').trim() });
        }
        visit(node, [...ancestors, owner]);
      });
    }
    if (owner.else?.elseif) visit(owner.else.elseif, [...ancestors, owner]);
  };
  visit((parse(text) as unknown as { html: Node }).html, []);
  return found;
}

type ClientComponent = new (options: { target: Element; props: Record<string, unknown> }) => { $destroy(): void };

/** A small component compiled the way the browser gets it (the client build), ready to mount. */
function clientComponent(source: string): ClientComponent {
  const { js } = compile(source, { generate: 'dom', dev: false, css: 'external' });
  // the compiled module imports its runtime by name: hand it over as an argument instead
  return new Function(
    'svelte',
    js.code
      .replace(/^import\s*\{([^}]*)\}\s*from\s*["']svelte\/internal["'];?/m, 'const {$1} = svelte;')
      .replace(/^import\s+["']svelte\/internal\/disclose-version["'];?/m, '')
      .replace(/export default (\w+);?\s*$/, 'return $1;'),
  )(svelte) as ClientComponent;
}

/** What the CLIENT build puts on screen for a small component: mounted, then read as text. `X` is a component showing "A". */
async function clientText(source: string): Promise<string> {
  const Component = clientComponent(source);
  const target = document.createElement('div');
  const mounted = new Component({
    target,
    props: { a: 'A', b: 'B', c: true, d: 'D', X: clientComponent(`<script>export let t = 'A';</script><b>{t}</b>`) },
  });
  await new Promise(resolve => setTimeout(resolve, 0)); // an {#await} branch shows once its promise settles
  const shown = target.textContent ?? '';
  mounted.$destroy();
  return shown;
}

const PROPS = `<script>export let a = ''; export let b = ''; export let c = false; export let d = ''; export let X = null;</script>`;
/** a dot with a word glued to it, as in "Paid· by @admin" */
const GLUED = /\S\u00b7 /;

// [the case, what is written, what the client build shows]
const SHAPES: [string, string, string][] = [
  ['a block opens with the separator', `<p>{a}{#if c} · {b}{/if}</p>`, 'A· B'],
  ['the fix: the separator is an expression', `<p>{a}{#if c}{' · '}{b}{/if}</p>`, 'A · B'],
  ['the fix, double-quoted', `<p>{a}{#if c}{" · "}{b}{/if}</p>`, 'A · B'],
  ['a tag opens with the separator', `<p>{a}<span>· {b}</span></p>`, 'A· B'],
  ['the fix inside a tag', `<p>{a}<span>{' · '}{b}</span></p>`, 'A · B'],
  ['a tag after an element', `<p><i>{a}</i><span>· {b}</span></p>`, 'A· B'],
  ['a space before the tag keeps it apart', `<p>{a} <span>· {b}</span></p>`, 'A · B'],
  ["an explicit {' '} before the tag keeps it apart", `<p>{a}{' '}<span>· {b}</span></p>`, 'A · B'],
  ['a space before the block keeps it apart', `<p>{a} {#if c} · {b}{/if}</p>`, 'A · B'],
  ['a line break before the block keeps it apart', `<p>{a}\n{#if c}\n · {b}\n{/if}</p>`, 'A · B'],
  ['a line break before the tag keeps it apart', `<p><i>{a}</i>\n<span>· {b}</span></p>`, 'A · B'],
  [
    'a line break after a component keeps it apart',
    `<p><svelte:component this={X} />\n{#if c} · {b}{/if}</p>`,
    'A · B',
  ],
  ['after a component, on the same line', `<p><svelte:component this={X} />{#if c} · {b}{/if}</p>`, 'A· B'],
  ['a tag after a component, on the same line', `<p><svelte:component this={X} /><span>· {b}</span></p>`, 'A· B'],
  ['a lone dot in its own tag is a styled separator, not text', `<p>{a}<span class="px-1.5">·</span>{b}</p>`, 'A·B'],
  ['the separator is not the first thing in its block', `<p>{a}{#if c} x · {b}{/if}</p>`, 'Ax · B'],
  ['it follows a comment', `<p>{a}<!-- note --> · {b}</p>`, 'A · B'],
  ['an {:else} branch opens with it', `<p>{a}{#if !c}x{:else} · {b}{/if}</p>`, 'A· B'],
  ['an {:else if} branch opens with it', `<p>{a}{#if !c}x{:else if c} · {b}{/if}</p>`, 'A· B'],
  ['it follows a {@const} inside its block', `<p>{a}{#if c}{@const k = 1} · {b}{/if}</p>`, 'A· B'],
  ['a tag inside a block opens with it', `<p>{a}{#if c}<b> · {b}</b>{/if}</p>`, 'A· B'],
  ['an {#each} block opens with it', `<p>{a}{#each [1] as x} · {b}{/each}</p>`, 'A· B'],
  ['a {#key} block opens with it', `<p>{a}{#key a} · {b}{/key}</p>`, 'A· B'],
  [
    'the {:then} branch of an {#await} opens with it',
    `<p>{a}{#await Promise.resolve(1)}waiting{:then} · {b}{/await}</p>`,
    'A· B',
  ],
  ['one block inside another opens with it', `<p>{a}{#if c}{#if d} · {b}{/if}{/if}</p>`, 'A· B'],
  ['two separators: the first is glued, the second is not', `<p>{a}{#if c} · {b} · {d}{/if}</p>`, 'A· B · D'],
  ['it stands on its own line inside the block', `<p>{a}{#if c}\n  · {b}\n{/if}</p>`, 'A· B'],
  ['nothing stands before it', `<p> · {a}</p>`, '· A'],
  ['nothing stands before it, inside a block', `<p>{#if c} · {a}{/if}</p>`, '· A'],
  ['after a block that ends with the text', `<p>{a}{#if c}{b}{/if} · {d}</p>`, 'AB · D'],
  ['after an empty block', `<p>{a}{#if !c}{b}{/if} · {d}</p>`, 'A · D'],
  [
    'in a script or a style, not on screen',
    `<script context="module">const s = ' · ';</script><style>p::after { content: " · " }</style><p>{a}</p>`,
    'A',
  ],
];

describe('a " · " that opens a tag or a block', () => {
  it.each(SHAPES)('the rule says exactly what the client build shows: %s', async (_name, written, shown) => {
    const source = PROPS + written;
    const text = await clientText(source);
    expect(text).toBe(shown);
    const flagged = gluedDots(source).map(v => v.text);
    expect(flagged.length > 0, `rule: ${JSON.stringify(flagged)}; on screen: ${JSON.stringify(text)}`).toBe(
      GLUED.test(text),
    );
  });

  it('reports the line the dot is on, and that line', () => {
    const source = [
      PROPS,
      `<p>{a}{#if c}`,
      `  · {b}`,
      `{/if}</p>`,
      `<p><i>{a}</i><span>· {b}</span></p>`,
      `<p>{a}{' · '}{b}</p>`,
      ``,
    ].join('\n');
    expect(gluedDots(source)).toEqual([
      { line: 3, text: '· {b}' },
      { line: 5, text: '<p><i>{a}</i><span>· {b}</span></p>' },
    ]);
  });
});

describe('every component', () => {
  /** the source of every component under src/, read as text (the scan reads the markup, it never compiles them) */
  const sources = (
    import.meta as unknown as { glob(pattern: string, options: Record<string, unknown>): Record<string, string> }
  ).glob('/src/**/*.svelte', { query: '?raw', import: 'default', eager: true });

  it('are all read', () => {
    const files = Object.keys(sources);
    expect(files.length).toBeGreaterThan(200);
    for (const known of [
      '/src/lib/components/entities/Withdrawals/pieces/PayByHandDialog.svelte',
      '/src/routes/audit/+page.svelte',
    ])
      expect(sources[known], known).toContain('<script');
  });

  it("none glues a ' · ' to the word before it (write the separator as {' · '})", () => {
    const bad = Object.entries(sources).flatMap(([file, source]) =>
      gluedDots(source).map(v => `${file.slice(1)}:${v.line}: ${v.text}`),
    );
    expect(bad.join('\n')).toBe('');
  });
});
