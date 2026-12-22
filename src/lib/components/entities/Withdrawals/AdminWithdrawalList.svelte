<script lang="ts">
    /** The admin withdrawals list: a column header (desktop only) and one compact AdminWithdrawalRow per withdrawal. */
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    import type {AdminWithdrawalListRowRes, WithdrawalRes} from "$lib/api/core/data-contracts";
    import AdminWithdrawalRow from "./AdminWithdrawalRow.svelte";

    export let rows: AdminWithdrawalListRowRes[];
    export let now: Date;
    export let isAdmin = true;
    export let currentUserId: string | null = null;
    export let onUpdated: (principal: AdminWithdrawalListRowRes['principal']) => void = () => {};
    /** a full fresh read of one withdrawal (an Approve answer): the row takes its legs and refunds too */
    export let onFresh: (fresh: WithdrawalRes) => void = () => {};
</script>

<div class="flex flex-col gap-2" data-testid="admin-list">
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
