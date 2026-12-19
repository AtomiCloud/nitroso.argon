<script lang="ts">
    /**
     * Big amount display + quick-amount chips + on-screen keypad, shared by the
     * Top up and Withdraw sheets. The physical keyboard works too (digits, ".",
     * Backspace) while `active`, except when focus is in a text field.
     * `value` is the raw typed text (see ./amount.ts); bind to it.
     */
    import {Delete} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    import {KEYPAD_LAYOUT, centsToTyped, chipSelected, displayTyped, keyFromKeyboard, pressKey, type KeypadKey} from "./amount";

    export let value = "";
    /** quick amounts; each SETS the amount (never adds) */
    export let chips: { label: string; cents: number; testid?: string; disabled?: boolean }[] = [];
    /** listen to the physical keyboard (true while the sheet is open) */
    export let active = true;
    export let disabled = false;
    /** accessible name of the amount, e.g. "Top up amount" */
    export let label: string;

    function press(k: KeypadKey) {
        if (disabled) return;
        value = pressKey(value, k);
    }

    function setChip(cents: number) {
        if (disabled) return;
        value = centsToTyped(cents);
    }

    function isTextField(t: EventTarget | null): boolean {
        if (!(t instanceof HTMLElement)) return false;
        return t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName);
    }

    function onKeydown(e: KeyboardEvent) {
        if (!active || disabled || e.metaKey || e.ctrlKey || e.altKey || isTextField(e.target)) return;
        const k = keyFromKeyboard(e.key);
        if (k == null) return;
        e.preventDefault();
        press(k);
    }

    function keyLabel(k: KeypadKey): string | undefined {
        if (k === "backspace") return $_('wallets.keypad.backspace', { locale: $lang });
        if (k === ".") return $_('wallets.keypad.decimal', { locale: $lang });
        return undefined;
    }

    $: shown = displayTyped(value, $lang);
    $: empty = value === "";
</script>

<svelte:window on:keydown={onKeydown}/>

<div class="flex flex-col gap-3">
    <div class="flex flex-col items-center gap-1 pt-1">
        <output class="flex items-start justify-center font-semibold tabular-nums leading-none"
                aria-live="polite"
                data-testid="amount-display"
                data-value={value}>
            <span class="sr-only">{label}: S${shown}</span>
            <span class="mr-1 mt-1.5 text-2xl text-muted-foreground" aria-hidden="true">S$</span>
            <span class="text-[clamp(2.75rem,14vw,3.75rem)] [@media(max-height:640px)]:text-[2.5rem] tracking-tight {empty ? 'text-muted-foreground/50' : ''}" aria-hidden="true">{shown}</span>
            <span class="caret ml-1 mt-1 w-[3px] self-stretch rounded-full bg-[#f5b324]" aria-hidden="true"></span>
        </output>
        <slot name="hint"/>
    </div>

    {#if chips.length > 0}
        <div class="grid gap-2" style="grid-template-columns: repeat({chips.length}, minmax(0, 1fr));">
            {#each chips as chip}
                {@const on = chipSelected(value, chip.cents)}
                <button type="button"
                        class="min-h-11 rounded-full border px-1 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 {on
                            ? 'border-[#f5b324] bg-[#f5b324]/15 text-foreground'
                            : 'border-border bg-background text-foreground hover:bg-muted'}"
                        aria-pressed={on}
                        disabled={disabled || chip.disabled}
                        data-testid={chip.testid}
                        on:click={() => setChip(chip.cents)}>
                    {chip.label}
                </button>
            {/each}
        </div>
    {/if}

    <div class="grid select-none grid-cols-3 gap-2 [@media(max-height:640px)]:gap-1.5" role="group" aria-label={$_('wallets.keypad.label', { locale: $lang })}>
        {#each KEYPAD_LAYOUT as k}
            <button type="button"
                    class="flex h-12 items-center justify-center rounded-xl bg-muted text-2xl [@media(max-height:640px)]:h-11 [@media(max-height:640px)]:text-xl font-medium text-foreground transition-colors hover:bg-muted-foreground/15 active:bg-muted-foreground/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                    aria-label={keyLabel(k)}
                    {disabled}
                    data-key={k}
                    on:click={() => press(k)}>
                {#if k === "backspace"}
                    <Delete class="h-6 w-6" aria-hidden="true"/>
                {:else if k === "."}
                    <span aria-hidden="true">.</span>
                {:else}
                    {k}
                {/if}
            </button>
        {/each}
    </div>
</div>

<style>
    @keyframes caret-blink {
        0%, 49% { opacity: 1; }
        50%, 100% { opacity: 0; }
    }

    .caret {
        animation: caret-blink 1s step-end infinite;
    }

    @media (prefers-reduced-motion: reduce) {
        .caret {
            animation: none;
        }
    }
</style>
