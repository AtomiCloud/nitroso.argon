// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { waitLocale } from 'svelte-i18n';
import { tick } from 'svelte';
vi.mock('$app/navigation', () => ({
  goto: vi.fn(() => Promise.resolve()),
  invalidate: vi.fn(() => Promise.resolve()),
}));
vi.mock('$app/stores', async () => {
  const { writable, readable } = await import('svelte/store');
  return { page: writable({ data: { locale: 'en' } }), navigating: readable(null), updated: readable(false) };
});
const { goto, invalidate } = await import('$app/navigation');
const { typedFilter } = await import('$lib/typed-filters');
const { default: SearchPage } = await import('./+page.svelte');

// fake id only
const REF = 'int_fakefakefake0001';
let component: InstanceType<typeof SearchPage> | undefined;
const searched = async (ref: string) => {
  await vi.waitFor(() => expect(invalidate).toHaveBeenCalledTimes(1));
  expect(goto).toHaveBeenCalledTimes(1);
  expect(vi.mocked(goto).mock.calls[0][0]).toBe('/payments/search');
  expect(typedFilter('payment')).toBe(ref);
};
const mount = (ref = '') => {
  component = new SearchPage({
    target: document.body,
    props: { data: { ref, isOwner: false, result: { kind: 'idle' } } as never },
  });
  return component;
};
const box = () => document.querySelector<HTMLInputElement>('#intent-ref')!;
const type = async (v: string) => {
  const el = box();
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  await tick();
};

beforeAll(async () => {
  await waitLocale('en');
});
afterEach(() => {
  component?.$destroy();
  component = undefined;
  document.body.innerHTML = '';
  vi.mocked(goto).mockClear();
  vi.mocked(invalidate).mockClear();
});

describe('/payments/search box', () => {
  it('starts from the id that was searched', () => {
    mount(REF);
    expect(box().value).toBe(REF);
  });

  it('keeps what was typed, and Enter (form submit) searches the trimmed id, which stays out of the address', async () => {
    mount('');
    await type(`  ${REF} `);
    expect(box().value).toBe(`  ${REF} `);
    document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await searched(REF);
  });

  it('the Search button submits what was typed', async () => {
    mount('');
    await type(REF);
    document.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await tick();
    await searched(REF);
  });

  it('typing does not search on its own', async () => {
    mount('');
    await type(REF);
    expect(goto).not.toHaveBeenCalled();
  });

  it('a parent re-render with the SAME ref (new data object) does not wipe the typed text', async () => {
    const c = mount('');
    await type(REF);
    c.$set({ data: { ref: '', isOwner: false, result: { kind: 'idle' } } as never });
    await tick();
    expect(box().value).toBe(REF);
    document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await searched(REF);
  });

  it('typing over a found id survives a same-ref re-render', async () => {
    const c = mount('int_oldoldold');
    await type(REF);
    c.$set({ data: { ref: 'int_oldoldold', isOwner: false, result: { kind: 'idle' } } as never });
    await tick();
    expect(box().value).toBe(REF);
  });

  it('another search (a match, back / forward) still updates the box', async () => {
    const c = mount('int_oldoldold');
    await type('half typed');
    c.$set({ data: { ref: REF, isOwner: false, result: { kind: 'idle' } } as never });
    await tick();
    expect(box().value).toBe(REF);
  });

  it('a match is searched by a tap, and Back returns to what was searched before', async () => {
    const matches = [{ id: 'p1', externalReference: REF, amount: 5, createdAt: '2026-12-01T00:00:00Z', status: 'NEW' }];
    component = new SearchPage({
      target: document.body,
      props: { data: { ref: 'int_fake', isOwner: false, result: { kind: 'list', ref: 'int_fake', matches } } as never },
    });
    const snapshot = (component as unknown as { snapshot: { capture(): string; restore(v: string): void } }).snapshot;
    let kept = '';
    vi.mocked(goto).mockImplementationOnce(async () => void (kept = snapshot.capture()));
    document.querySelector<HTMLButtonElement>('#intent-list button')!.click();
    await searched(REF);
    expect(kept).toBe('int_fake');
    snapshot.restore(kept);
    expect(typedFilter('payment')).toBe('int_fake');
  });
});
