<script lang="ts">
    import {viewerTz} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    /**
     * Which top-up(s) one leg is taken from: the date of each top-up, how much of it this leg uses and, when the
     * API knows it, how big that top-up was (otherwise only the date and the amount used are shown, nothing invented). Always on screen (never behind a fold) because the admin
     * must see where a refund goes BEFORE pressing Approve.
     */
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatEventDate} from "$lib/i18n";
    import {legSourceLines, type TopUpOriginals} from "./where-money";

    export let slices: {lotId: string; amount: number; source: string; pieceCreatedAt: string}[] = [];
    export let originals: TopUpOriginals = {};
    export let paymentRef: string | null = null;
    export let testid = "leg-sources";

    $: lines = legSourceLines({slices} as never, originals);
</script>

{#if lines.length > 0}
    <ul class="flex flex-col gap-0.5 text-xs text-muted-foreground" data-testid={testid}>
        {#each lines as s (s.lotId)}
            <li>
                {s.source === 'Card' ? $_('withdrawals.admin.topUp', {locale: $lang}) : $_(`withdrawals.pieces.source.${s.source}`, {locale: $lang, default: s.source})}
                <EventTime value={s.at} reserve={formatEventDate(s.at, $lang, null)}>{formatEventDate(s.at, $lang, $viewerTz)}</EventTime>
                · {$_('withdrawals.admin.used', {locale: $lang, values: {amount: formatMoney(s.amount, $lang)}})}{#if s.topUp != null}{' '}{$_('withdrawals.admin.ofTopUp', {locale: $lang, values: {total: formatMoney(s.topUp, $lang)}})}{/if}
            </li>
        {/each}
        {#if paymentRef}
            <li>{$_('withdrawals.admin.paymentRef', {locale: $lang, values: {ref: paymentRef}})}</li>
        {/if}
    </ul>
{/if}
