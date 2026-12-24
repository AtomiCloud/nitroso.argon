/**
 * For a link that opens its file for anyone who has it: the click still follows it, but nothing listening further up the
 * page is handed the address.
 */
export const keepLink = (e: Event): void => e.stopPropagation();
