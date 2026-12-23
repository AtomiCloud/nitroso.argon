// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { waitLocale } from 'svelte-i18n';
import { tick } from 'svelte';
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/stores', async () => {
  const { writable, readable } = await import('svelte/store');
  return { page: writable({ data: { locale: 'en' } }), navigating: readable(null), updated: readable(false) };
});
const { goto } = await import('$app/navigation');
const { default: SearchPage } = await import('./+page.svelte');

// fake id only
const REF = 'int_fakefakefake0001';
let component: InstanceType<typeof SearchPage> | undefined;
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
});

describe('/payments/search box', () => {
  it('starts from the ?ref= of the URL', () => {
    mount(REF);
    expect(box().value).toBe(REF);
  });

  it('keeps what was typed, and Enter (form submit) goes to ?ref=<trimmed id>', async () => {
    mount('');
    await type(`  ${REF} `);
    expect(box().value).toBe(`  ${REF} `);
    document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(goto).toHaveBeenCalledTimes(1);
    expect(goto).toHaveBeenCalledWith(`/payments/search?ref=${REF}`);
  });

  it('the Search button submits what was typed', async () => {
    mount('');
    await type(REF);
    document.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await tick();
    expect(goto).toHaveBeenCalledWith(`/payments/search?ref=${REF}`);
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
    expect(goto).toHaveBeenCalledWith(`/payments/search?ref=${REF}`);
  });

  it('typing over a ?ref= page survives a same-ref re-render', async () => {
    const c = mount('int_oldoldold');
    await type(REF);
    c.$set({ data: { ref: 'int_oldoldold', isOwner: false, result: { kind: 'idle' } } as never });
    await tick();
    expect(box().value).toBe(REF);
  });

  it('a real URL change (new ?ref=, back / forward) still updates the box', async () => {
    const c = mount('int_oldoldold');
    await type('half typed');
    c.$set({ data: { ref: REF, isOwner: false, result: { kind: 'idle' } } as never });
    await tick();
    expect(box().value).toBe(REF);
  });
});
