<script lang="ts">
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    /** The live quote: card lines, PayNow line, fee, "You receive". Display only; all numbers come from the server quote. */
    import {createEventDispatcher} from "svelte";
    import {Button} from "$lib/components/ui/button";
    import {LucideLoader} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatEventTime} from "$lib/i18n";
    import {quoteExpired, quoteView, type QuoteState} from "./quote";
    import {describeProblem} from "./problem";
    import {CARD_UNKNOWN_KEY} from "./badges";

    export let state: QuoteState;
    /** the picks currently on screen; a quote for other picks is never shown as current */
    export let picksKey: string;
    export let now: Date = new Date();
    /** single-source screen (v2.0): one amount line instead of one line per leg; where it goes is shown on the chosen row */
    export let compact = false;

    const dispatch = createEventDispatcher<{retry: void}>();

    $: view = state.status === "ready" && state.picksKey === picksKey ? quoteView(state.quote) : null;
    $: expired = state.status === "ready" ? quoteExpired(state.quote, now) : false;
</script>

<div class="rounded-lg border p-3 flex flex-col gap-2 text-sm" data-testid="quote-panel">
    <p class="font-medium text-foreground">{$_('withdrawals.pieces.quote.title', {locale: $lang})}</p>
    {#if state.status === "loading" || (state.status === "ready" && !view)}
        <div class="flex items-center gap-2 text-muted-foreground" data-testid="quote-loading">
            <LucideLoader class="h-4 w-4 animate-spin"/>
            {$_('withdrawals.pieces.quote.loading', {locale: $lang})}
        </div>
    {:else if state.status === "error"}
        <p class="text-destructive" role="alert" data-testid="quote-error">
            {describeProblem(state.problem, (k, values) => $_(k, {locale: $lang, values}), $_('withdrawals.pieces.quote.failed', {locale: $lang}))}
        </p>
        <Button variant="outline" size="sm" class="self-start" on:click={() => dispatch('retry')}>{$_('actions.retry', {locale: $lang})}</Button>
    {:else if view && compact}
        <div class="flex justify-between gap-2" data-testid="quote-amount">
            <span>{$_('withdrawals.sources.quoteAmount', {locale: $lang})}</span>
            <span class="tabular-nums">{formatMoney(view.totalGross, $lang)}</span>
        </div>
    {/if}
    {#if view}
        {#if !compact}
        {#each view.cardLines as l (l.lotId)}
            <div class="flex justify-between gap-2" data-testid="quote-card-line">
                <span>{$_('withdrawals.pieces.quote.cardLine', {locale: $lang, values: {card: l.label || $_(CARD_UNKNOWN_KEY, {locale: $lang})}})}</span>
                <span class="tabular-nums">
                    {#if l.absorbedByFee}
                        <span class="text-muted-foreground">{$_('withdrawals.pieces.quote.absorbed', {locale: $lang})}</span>
                    {:else}
                        {formatMoney(l.net, $lang)}
                    {/if}
                </span>
            </div>
        {/each}
        {#if view.payNowLine}
            <div class="flex justify-between gap-2" data-testid="quote-paynow-line">
                <span>{$_('withdrawals.pieces.quote.payNowLine', {locale: $lang})}</span>
                <span class="tabular-nums">
                    {#if view.payNowLine.absorbedByFee}
                        <span class="text-muted-foreground">{$_('withdrawals.pieces.quote.absorbed', {locale: $lang})}</span>
                    {:else}
                        {formatMoney(view.payNowLine.net, $lang)}
                    {/if}
                </span>
            </div>
        {/if}
        {/if}
        <div class="flex justify-between gap-2 text-muted-foreground" data-testid="quote-fee">
            <span>{$_('withdrawals.pieces.quote.fee', {locale: $lang})}</span>
            <span class="tabular-nums">{formatMoney(view.totalFee, $lang)}</span>
        </div>
        <div class="flex justify-between gap-2 font-semibold text-foreground" data-testid="quote-total">
            <span>{$_('withdrawals.pieces.quote.total', {locale: $lang})}</span>
            <span class="tabular-nums">{formatMoney(view.totalNet, $lang)}</span>
        </div>
        {#if !view.verified}
            <p class="text-xs text-muted-foreground" data-testid="quote-unverified">{$_('withdrawals.pieces.quote.unverified', {locale: $lang})}</p>
        {/if}
        {#if expired}
            <p class="text-xs text-destructive" data-testid="quote-expired">{$_('withdrawals.pieces.quote.expired', {locale: $lang})}</p>
        {:else}
            <p class="text-xs text-muted-foreground"><EventTime value={view.expiresAt} reserve={reserveEventTime($_('withdrawals.pieces.quote.validUntil', {locale: $lang, values: {time: formatEventTime(view.expiresAt, $lang, null)}}))}>{$_('withdrawals.pieces.quote.validUntil', {locale: $lang, values: {time: formatEventTime(view.expiresAt, $lang, $viewerTz)}})}</EventTime></p>
        {/if}
    {/if}
</div>
