<script lang="ts">
    /** The admin withdrawals list: a column header (desktop only) and one compact AdminWithdrawalRow per withdrawal. */
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    import type {AdminWithdrawalListRowRes, WithdrawalRes} from "$lib/api/core/data-contracts";
    import AdminWithdrawalRow from "./AdminWithdrawalRow.svelte";
    import {rowAsWithdrawal} from "./admin-list";
    import {summariseHolds} from "./pieces/pay-by-hand";

    export let rows: AdminWithdrawalListRowRes[];
    export let now: Date;
    export let isAdmin = true;
    export let currentUserId: string | null = null;
    export let onUpdated: (principal: AdminWithdrawalListRowRes['principal']) => void = () => {};
    /** a full fresh read of one withdrawal (an Approve answer): the row takes its legs and refunds too */
    export let onFresh: (fresh: WithdrawalRes) => void = () => {};

    // parts an admin holds to pay by hand (zinc never expires a hold: the admin may have paid): counted, flagged after a day
    $: holds = summariseHolds(rows.map(rowAsWithdrawal), now);
</script>

<div class="flex flex-col gap-2" data-testid="admin-list">
    {#if holds.held > 0}
        <p class="rounded-lg border px-3 py-2 text-sm {holds.stale > 0 ? 'border-destructive font-medium text-destructive' : ''}" role={holds.stale > 0 ? 'alert' : 'status'} data-testid="list-holds" data-stale={holds.stale}>
            {$_('withdrawals.payByHand.listHolds', {locale: $lang, values: {held: holds.held}})}{#if holds.stale > 0}<span class="px-1.5">·</span>{$_('withdrawals.payByHand.listHoldsStale', {locale: $lang, values: {stale: holds.stale}})}{/if}
        </p>
    {/if}
    <div class="hidden grid-cols-[minmax(15rem,1.4fr)_10rem_minmax(11rem,2.2fr)_9.5rem_8.5rem_12.5rem] gap-x-3 px-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground xl:grid" aria-hidden="true">
        <div class="pl-10">{$_('withdrawals.listCard.colCustomer', {locale: $lang})}</div>
        <div>{$_('withdrawals.listCard.colAmount', {locale: $lang})}</div>
        <div>{$_('withdrawals.listCard.colParts', {locale: $lang})}</div>
        <div>{$_('withdrawals.listCard.colAge', {locale: $lang})}</div>
        <div>{$_('withdrawals.listCard.colWindow', {locale: $lang})}</div>
        <div></div>
    </div>
    {#each rows as row (row.principal.id)}
        <AdminWithdrawalRow {row} {now} {isAdmin} {currentUserId} {onUpdated} {onFresh}/>
    {/each}
</div>
