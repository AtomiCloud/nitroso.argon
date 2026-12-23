import { describe, expect, it } from 'vitest';
import Validation from './Validation.svelte';
import FormInput from './form/FormInput.svelte';

type Renderable = { render(props: Record<string, unknown>): { html: string } };
const render = (c: unknown, props: Record<string, unknown>) => (c as Renderable).render(props).html;
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// the admin wallet dialogs (Add / Deduct Usable Balance, Promo) showed the literal word "null" under their fields
describe('the error line under a form field', () => {
  it('holds no text when there is no error (never the word "null")', () => {
    const html = render(Validation, { errors: undefined, taints: {}, path: 'amount' });
    expect(text(html)).toBe('');
    expect(html).not.toMatch(/null/);
  });
  it('holds no text for an error that is not shown yet (field untouched)', () => {
    const errors = [{ code: 'custom', message: 'Amount is required', path: ['amount'] }];
    expect(text(render(Validation, { errors, taints: {}, path: 'amount' }))).toBe('');
  });
  it('shows the message once the field was touched', () => {
    const errors = [{ code: 'custom', message: 'Amount is required', path: ['amount'] }];
    expect(text(render(Validation, { errors, taints: { amount: true }, path: 'amount' }))).toBe('Amount is required');
  });
  it('a FormInput without an error holds no text either', () => {
    const html = render(FormInput, { errors: undefined, path: 'amount', value: '' });
    expect(html).not.toMatch(/null/);
  });
});
