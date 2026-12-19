/**
 * Test helpers for screens that take money through AmountKeypad (jsdom component tests only).
 * `keypadInput()` stands in for the old amount <input>: `.value` is the raw typed text
 * ('' when no keypad is on screen). `tapKeypad()` clears it and taps each character.
 */
export function keypadInput(): HTMLInputElement & { keypad: true } {
  return {
    keypad: true,
    get value() {
      return document.querySelector<HTMLElement>('[data-testid="amount-display"]')?.dataset.value ?? '';
    },
  } as unknown as HTMLInputElement & { keypad: true };
}

export function isKeypadInput(x: unknown): boolean {
  return typeof x === 'object' && x != null && (x as { keypad?: unknown }).keypad === true;
}

export function tapKeypad(value: string): void {
  const key = (k: string) => {
    const b = document.querySelector<HTMLButtonElement>(`[data-key="${k}"]`);
    if (!b) throw new Error(`keypad key ${k} is not on screen`);
    b.click();
  };
  for (let i = keypadInput().value.length; i > 0; i--) key('backspace');
  for (const ch of value) key(ch);
}
