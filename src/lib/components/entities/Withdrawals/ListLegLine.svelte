<script lang="ts">
    /**
     * One leg (new style) or one refund / payee (old style) as a compact line of the admin list card:
     * a card leg = brand ••••last4 + amount + the top-up date(s); a PayNow leg = payee + masked phone + amount.
     * The top-up lines are the existing LegSources; the line itself is built by list-card.ts.
     */
    import {viewerTz} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    import {Landmark, CreditCard} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatEventDate} from "$lib/i18n";
    import {CARD_UNKNOWN_KEY} from "./pieces/badges";
    import LegSources from "./pieces/LegSources.svelte";
    import HandPaidLine from "./pieces/HandPaidLine.svelte";
    import {isHeldStale} from "./pieces/pay-by-hand";

    export let now: Date = new Date();
    import type {ListLine} from "./list-card";
    import type {Tone} from "./pieces/admin-panel";

    export let line: ListLine;

    const CHIP: Record<Tone, string> = {
        ok: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
        info: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
        warn: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
        bad: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
        mut: 'bg-muted text-muted-foreground',
    };
</script>

<li class="flex flex-col gap-1 rounded-xl border bg-card p-3 text-sm" data-testid="list-leg" data-rail={line.rail}>
    <div class="flex items-start justify-between gap-3">
        <div class="flex min-w-0 items-start gap-2">
            <span class="mt-0.5 shrink-0 {line.rail === 'Card' ? 'text-blue-700 dark:text-blue-300' : 'text-violet-700 dark:text-violet-300'}" aria-hidden="true">
                {#if line.rail === 'Card'}<CreditCard class="h-4 w-4"/>{:else}<Landmark class="h-4 w-4"/>{/if}
            </span>
            <div class="min-w-0">
                <div class="break-words font-medium leading-snug" data-testid="list-leg-title">
                    {#if line.rail === 'Card'}
                        {#if line.cardLabel}
                            {$_('withdrawals.pieces.leg.cardTitle', {locale: $lang, values: {card: line.cardLabel}})}
                        {:else if line.refundStatus}
                            {$_('withdrawals.listCard.cardRefund', {locale: $lang})}
                        {:else}
                            {$_('withdrawals.pieces.leg.cardTitle', {locale: $lang, values: {card: $_(CARD_UNKNOWN_KEY, {locale: $lang})}})}
                        {/if}
                    {:else if line.payee}
                        {$_('withdrawals.listCard.payNowTo', {locale: $lang, values: {name: line.payee}})}
                    {:else}
                        {$_('withdrawals.listCard.payNowNoPayee', {locale: $lang})}
                    {/if}
                </div>
                {#if line.phoneMasked}
                    <div class="text-xs text-muted-foreground" data-testid="list-leg-phone">{$_('withdrawals.listCard.phoneEnding', {locale: $lang, values: {phone: line.phoneMasked}})}</div>
                {/if}
            </div>
        </div>
        <div class="flex shrink-0 flex-col items-end gap-1">
            <span class="font-semibold tabular-nums" data-testid="list-leg-amount">{formatMoney(line.amount, $lang)}</span>
            {#if line.statusKey && line.tone}
                <span class="rounded-full px-2 py-0.5 text-xs font-semibold {CHIP[line.tone]}" data-tone={line.tone}>{$_(line.statusKey, {locale: $lang})}</span>
            {:else if line.refundStatus}
                <span class="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">{$_('withdrawals.refunds.status.' + line.refundStatus, {locale: $lang, default: line.refundStatus})}</span>
            {/if}
        </div>
    </div>
    {#if line.gross != null && line.fee != null && line.fee > 0}
        <div class="text-xs text-muted-foreground tabular-nums">{$_('withdrawals.pieces.leg.gross', {locale: $lang})} {formatMoney(line.gross, $lang)} · {$_('withdrawals.listCard.fee', {locale: $lang})} {formatMoney(line.fee, $lang)}</div>
    {/if}
    {#if line.slices.length > 0}
        <LegSources slices={line.slices} testid="list-leg-sources"/>
    {/if}
    {#if line.topUpAt}
        <div class="text-xs text-muted-foreground" data-testid="list-leg-topup">
            {$_('withdrawals.admin.topUp', {locale: $lang})}
            <EventTime value={line.topUpAt} reserve={formatEventDate(line.topUpAt, $lang, null)}>{formatEventDate(line.topUpAt, $lang, $viewerTz)}</EventTime>
            {#if line.paymentRef} · {$_('withdrawals.admin.paymentRef', {locale: $lang, values: {ref: line.paymentRef}})}{/if}
        </div>
    {:else if line.paymentRef}
        <div class="text-xs text-muted-foreground">{$_('withdrawals.admin.paymentRef', {locale: $lang, values: {ref: line.paymentRef}})}</div>
    {/if}
    {#if line.handPaidVia}
        <HandPaidLine via={line.handPaidVia} by={line.handPaidBy} at={line.handPaidAt} testid="list-hand-paid"/>
    {:else if line.handHeld}
        <HandPaidLine held via="held" by={line.handHeldBy} at={line.handHeldAt} stale={isHeldStale({handHeld: true, handHeldAt: line.handHeldAt}, now)} testid="list-hand-held"/>
    {/if}
    {#if line.notCard}
        <div class="text-xs font-medium text-destructive">{$_('withdrawals.listCard.notCard', {locale: $lang})}</div>
    {/if}
</li>
