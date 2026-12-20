<script lang="ts">
    /**
     * The note under a locked Approve. Confirmed sending uses the rail-specific waiting window;
     * an unclear outcome keeps its existing red notice and refresh action. Payment safety is unchanged.
     */
    import {createEventDispatcher} from "svelte";
    import {Button} from "$lib/components/ui/button";
    import WithdrawalWaiting from "./WithdrawalWaiting.svelte";
    import type {WithdrawalRes} from "$lib/api/core/data-contracts";
    import {createWaitingObserver} from "./waiting";
    import {createWaitingClock} from "./waiting-clock";
    import {LucideLoader} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    import type {ApprovalNotice} from "./live-status";

    export let notice: ApprovalNotice;
    export let refreshing = false;
    export let withdrawal: (Pick<WithdrawalRes, 'principal'> & Partial<Pick<WithdrawalRes, 'legs' | 'refunds'>>) | null = null;
    const clock = createWaitingClock();
    const now = clock.now;
    $: clock.active(withdrawal?.principal.status.status === 'Processing');
    const observe = createWaitingObserver(clock.observations);
    $: waits = withdrawal ? observe(withdrawal, $now) : [];
    $: waiting = notice.tone === 'calm' && waits.length > 0;
    $: showRefresh = !waiting || waits.some(w => w.overdue);

    const dispatch = createEventDispatcher<{refresh: void}>();
</script>

<div class="flex flex-col gap-1 text-sm" data-testid="approval-notice" data-tone={notice.tone}>
    {#if waiting && withdrawal}
        <WithdrawalWaiting {withdrawal} admin summary/>
    {:else}
    <p role="status"
       class="flex items-center gap-2 rounded-xl px-3 py-2.5 font-medium {notice.tone === 'danger' ? 'text-destructive bg-destructive/10' : 'text-blue-800 bg-blue-50 dark:text-blue-200 dark:bg-blue-950/60'}">
        {#if notice.tone === 'calm'}<LucideLoader class="h-4 w-4 shrink-0 animate-spin"/>{/if}<span>{$_(notice.i18nKey, {locale: $lang})}</span>
    </p>
    {/if}
    <div class="flex flex-wrap items-center justify-center gap-x-1 gap-y-0">
        {#if notice.tone === 'calm' && !waiting}<span class="text-xs text-muted-foreground">{$_('withdrawals.approve.notMoving', {locale: $lang})}</span>{/if}
        {#if showRefresh}
        <Button variant="link" size="sm" class="h-auto min-h-[44px] px-1 py-0 text-muted-foreground" disabled={refreshing} on:click={() => dispatch('refresh')} data-testid="approval-refresh">
            {#if refreshing}<LucideLoader class="mr-1 h-3 w-3 animate-spin"/>{/if}
            {$_(refreshing ? 'actions.refreshing' : 'actions.refreshNow', {locale: $lang})}
        </Button>
        {/if}
        <slot/>
    </div>
</div>
