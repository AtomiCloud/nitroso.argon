<script lang="ts">
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    import {Button} from "$lib/components/ui/button";
    import {Badge} from "$lib/components/ui/badge";
    import {toResult} from "$lib/utility";
    import {describeProblem} from "$lib/components/entities/Withdrawals/pieces/problem";
    import {api} from "../../../../store";
    import {toast} from "svelte-sonner";
    import {invalidateAll} from "$app/navigation";
    import type {WithdrawalPrincipalRes} from "$lib/api/core/data-contracts";
    import {LucideLoader} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {noteAction} from "./live-status";
    import {lang, formatEventDateTime} from "$lib/i18n";
    import {
        canRefreshPayout,
        PAYOUT_STAGE_BADGE,
        PAYOUT_STAGE_I18N,
        payoutError,
        payoutStage,
    } from "./payout";

    export let withdrawal: WithdrawalPrincipalRes;
    // admins get the "Refresh status" button
    export let admin = false;
    // compact renders the smaller, muted style used by list cards
    export let compact = false;

    import {createWaitingClock} from "./waiting-clock";
    import {createWaitingObserver} from "./waiting";
    const clock = createWaitingClock();
    const now = clock.now;
    $: clock.active(withdrawal.status.status === 'Processing');
    const observe = createWaitingObserver(clock.observations);
    $: waits = observe({principal: withdrawal}, $now);
    let refreshing = false;

    $: stage = payoutStage(withdrawal);
    $: payout = withdrawal.payout ?? null;
    $: error = payoutError(payout);
    $: showRefresh = admin && canRefreshPayout(withdrawal) && (waits.length === 0 || waits.some(w => w.overdue));

    // Ask the backend to re-check the transfer against Airwallex right now.
    async function refresh() {
        if (refreshing) return;
        refreshing = true;
        noteAction();
        await toResult(() => $api.vWithdrawalReconcileCreate(withdrawal.id, "1.0"
        ), $_('withdrawals.reconcile.failed', {locale: $lang})).match({
            ok: () => {
                toast.info($_('withdrawals.reconcile.success', {locale: $lang}));
                invalidateAll();
            },
            err: (e) => {
                console.error(e);
                toast.error(describeProblem(e, (k, v) => $_(k, { locale: $lang, values: v }), $_('withdrawals.reconcile.failed', { locale: $lang })));
            }
        })
        refreshing = false;
        noteAction();
    }
</script>

{#if stage !== 'none'}
    <div class="flex flex-col gap-1 {compact ? 'text-sm text-muted-foreground' : ''}" data-testid="payout-status">
        <div class="flex flex-wrap items-center gap-2">
            <span>{$_('withdrawals.payout.label', {locale: $lang})}</span>
            <Badge class={PAYOUT_STAGE_BADGE[stage]}>{$_(PAYOUT_STAGE_I18N[stage], {locale: $lang})}</Badge>
            {#if showRefresh}
                <!-- a fallback: the server re-checks by itself and the page updates on its own -->
                <Button variant="link" size="sm" class="h-auto p-0" on:click={refresh} disabled={refreshing} data-testid="payout-refresh">
                    {#if refreshing}
                        <LucideLoader class="mr-1 h-3 w-3 animate-spin"/>
                    {/if}
                    {$_(refreshing ? 'actions.refreshing' : 'actions.refreshNow', {locale: $lang})}
                </Button>
            {/if}
        </div>
        {#if stage === 'awaitingApproval'}
            <div>{$_('withdrawals.payout.awaitingHint', {locale: $lang})}</div>
        {/if}
        {#if payout?.transferId}
            <div>
                {$_('withdrawals.payout.transferId', {locale: $lang})}
                <span class="font-mono break-all">{payout.transferId}</span>
            </div>
        {/if}
        {#if payout?.reference}
            <div>
                {$_('withdrawals.payout.reference', {locale: $lang})}
                <span class="font-mono break-all">{payout.reference}</span>
            </div>
        {/if}
        {#if payout?.gatewayStatus}
            <div>
                {$_('withdrawals.payout.gatewayStatus', {locale: $lang})}
                <span class="font-mono">{payout.gatewayStatus}</span>
            </div>
        {/if}
        <div>
            {#if payout?.gatewayCheckedAt}
                <EventTime value={payout.gatewayCheckedAt} reserve={reserveEventTime($_('withdrawals.payout.checkedAt', {locale: $lang, values: {at: formatEventDateTime(payout.gatewayCheckedAt, $lang, null)}}))}>{$_('withdrawals.payout.checkedAt', {locale: $lang, values: {at: formatEventDateTime(payout.gatewayCheckedAt, $lang, $viewerTz)}})}</EventTime>
            {:else if stage !== 'paid'}
                {$_('withdrawals.payout.notChecked', {locale: $lang})}
            {/if}
        </div>
        <!-- raw gateway errors are operator-only -->
        {#if error && admin}
            <div class="text-destructive font-medium break-words">
                {$_('withdrawals.payout.lastError', {locale: $lang, values: {message: error}})}
            </div>
        {/if}
    </div>
{/if}
