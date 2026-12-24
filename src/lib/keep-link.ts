/**
 * For a link that opens its file for anyone who has it: a click with any button still follows it, but nothing listening
 * further up the page is handed the address.
 */
export function keepLink(node: HTMLElement): void {
  const keep = (e: Event) => e.stopPropagation();
  for (const type of ['click', 'auxclick']) node.addEventListener(type, keep);
}
