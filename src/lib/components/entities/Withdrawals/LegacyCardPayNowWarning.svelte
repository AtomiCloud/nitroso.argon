<script lang="ts">
    // Detail page of a Pending old-style back-to-card withdrawal (admin): reads the same read-only preview as the Approve
    // dialog, ONCE, and marks in red every planned refund that sits on a payment that is not a card payment. Anything else
    // (older zinc without the route or the field, a failure, all cards) renders nothing.
    import {api} from "../../../../store";
    import {callPieces} from "./pieces/call";
    import {fragmentCardLabel, nonCardFragments, parseCardRefundPreview} from "./card-refund-preview";
    import {CARD_UNKNOWN_KEY} from "./pieces/badges";
    import {viewerTz} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    import {onMount} from "svelte";
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatEventDate} from "$lib/i18n";
    import type {CardRefundPreviewFragmentRes} from "$lib/api/core/data-contracts";

    export let withdrawalId: string;
    /** the list page already read the preview: use its flagged refunds and read nothing */
    export let preloaded: CardRefundPreviewFragmentRes[] | null = null;

    let flagged: CardRefundPreviewFragmentRes[] = [];
    const t = (key: string, values?: Record<string, string | number>) => $_(key, {locale: $lang, values});

    $: if (preloaded) flagged = preloaded;
    onMount(async () => {
        if (preloaded) return;
        const call = await callPieces(() => $api.vAdminWithdrawalCardRefundPreview(withdrawalId, "1.0", {cache: 'no-store'}), '');
        if (call.kind === 'ok') flagged = nonCardFragments(parseCardRefundPreview(call.data));
    });
</script>
{#if flagged.length > 0}
    <div class="mt-2 flex flex-col gap-1 rounded-lg border border-destructive p-3 text-sm" role="alert" data-testid="legacy-card-paynow-warning">
        {#each flagged as f (f.paymentId)}
            <div class="flex flex-col" data-testid="legacy-card-paynow-fragment">
                <div class="flex justify-between gap-2">
                    <span class="min-w-0 break-words font-medium">{fragmentCardLabel(f, t) || $_(CARD_UNKNOWN_KEY, {locale: $lang})}</span>
                    <span class="shrink-0 font-semibold tabular-nums">{formatMoney(f.amount, $lang)}</span>
                </div>
                <div class="text-xs text-muted-foreground">
                    {$_('withdrawals.admin.topUp', {locale: $lang})}
                    <EventTime value={f.topUpAt} reserve={formatEventDate(f.topUpAt, $lang, null)}>{formatEventDate(f.topUpAt, $lang, $viewerTz)}</EventTime>
                    {#if f.paymentRef} · {$_('withdrawals.admin.paymentRef', {locale: $lang, values: {ref: f.paymentRef}})}{/if}
                </div>
                <div class="font-medium text-destructive">{$_('withdrawals.approve.notCardPayment', {locale: $lang})}</div>
            </div>
        {/each}
        <div class="font-medium text-destructive">{$_('withdrawals.approve.payNowBlocked', {locale: $lang})}</div>
    </div>
{/if}
