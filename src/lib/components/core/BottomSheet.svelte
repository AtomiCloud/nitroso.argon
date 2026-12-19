<script lang="ts">
    /**
     * A sheet that slides up over the page on phones and sits as a centred
     * dialog from `sm` up. Closes on the X, the backdrop and Escape; keeps Tab
     * inside while open and gives focus back to whatever opened it.
     */
    import {createEventDispatcher, onDestroy, tick} from "svelte";
    import {X} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";

    export let open = false;
    export let title: string;
    /** stable test/a11y hook, e.g. "topup-sheet" */
    export let testid: string | undefined = undefined;

    const dispatch = createEventDispatcher<{ close: void }>();
    const titleId = `sheet-title-${Math.random().toString(36).slice(2, 9)}`;

    let panel: HTMLDivElement | null = null;
    let opener: Element | null = null;
    // the page's own overflow before we locked it, restored on close (and if we are destroyed while open)
    let savedOverflow: string | null = null;
    let wasOpen = false;

    $: if (open !== wasOpen) {
        wasOpen = open;
        if (open) onOpen();
        else onClosed();
    }

    async function onOpen() {
        if (typeof document === "undefined") return;
        opener = document.activeElement;
        savedOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        await tick();
        panel?.focus();
    }

    function unlockScroll() {
        if (typeof document === "undefined" || savedOverflow === null) return;
        document.body.style.overflow = savedOverflow;
        savedOverflow = null;
    }

    // e.g. browser Back while the sheet is up: the next page must still scroll
    onDestroy(unlockScroll);

    function onClosed() {
        if (typeof document === "undefined") return;
        unlockScroll();
        if (opener instanceof HTMLElement) opener.focus();
        opener = null;
    }

    function close() {
        dispatch("close");
    }

    function onKeydown(e: KeyboardEvent) {
        if (!open) return;
        if (e.key === "Escape") {
            e.preventDefault();
            close();
            return;
        }
        if (e.key !== "Tab" || !panel) return;
        const focusable = Array.from(panel.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ));
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
        }
    }
</script>

<svelte:window on:keydown={onKeydown}/>

{#if open}
    <div class="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" data-testid={testid}>
        <!-- Escape closes the sheet from the keyboard; the backdrop is a pointer-only shortcut. -->
        <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
        <div class="sheet-backdrop absolute inset-0 bg-slate-950/50" aria-hidden="true" on:click={close}></div>
        <div bind:this={panel}
             class="sheet-panel relative flex max-h-[100dvh] w-full flex-col overflow-y-auto overscroll-contain rounded-t-3xl border-border bg-background text-foreground shadow-2xl outline-none sm:max-h-[92dvh] sm:max-w-md sm:rounded-3xl dark:border"
             role="dialog"
             aria-modal="true"
             aria-labelledby={titleId}
             tabindex="-1">
            <div class="flex justify-center pt-2.5 sm:hidden" aria-hidden="true">
                <div class="h-1 w-10 rounded-full bg-muted-foreground/30"></div>
            </div>
            <div class="flex items-center justify-between gap-2 px-4 pt-2 sm:pt-4">
                <h2 id={titleId} class="text-xl font-semibold tracking-tight">{title}</h2>
                <button type="button"
                        class="-mr-2 inline-flex h-11 w-11 items-center justify-center rounded-full text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        aria-label={$_('actions.close', { locale: $lang })}
                        on:click={close}>
                    <X class="h-6 w-6" aria-hidden="true"/>
                </button>
            </div>
            <div class="flex flex-col gap-3 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-1">
                <slot/>
            </div>
        </div>
    </div>
{/if}

<style>
    @keyframes sheet-fade {
        from { opacity: 0; }
        to { opacity: 1; }
    }

    @keyframes sheet-rise {
        from { transform: translateY(32px); opacity: 0; }
        to { transform: translateY(0); opacity: 1; }
    }

    .sheet-backdrop {
        animation: sheet-fade 160ms ease-out both;
    }

    .sheet-panel {
        animation: sheet-rise 220ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
    }

    @media (prefers-reduced-motion: reduce) {
        .sheet-backdrop, .sheet-panel {
            animation: none;
        }
    }
</style>
