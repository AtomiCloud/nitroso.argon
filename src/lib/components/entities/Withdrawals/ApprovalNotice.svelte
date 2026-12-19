<script lang="ts">
    /**
     * The note under a locked Approve: calm ("Sending to the bank… updates automatically") for a normal in-flight
     * payout, red ("Status unknown") when the outcome really is unclear. "Refresh now" is only a fallback link:
     * the page updates by itself. The words come from approvalNotice() (live-status.ts).
     */
    import {createEventDispatcher} from "svelte";
    import {Button} from "$lib/components/ui/button";
    import {LucideLoader} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    import type {ApprovalNotice} from "./live-status";

    export let notice: ApprovalNotice;
    export let refreshing = false;

    const dispatch = createEventDispatcher<{refresh: void}>();
</script>

<div class="flex flex-col gap-1 text-sm" data-testid="approval-notice" data-tone={notice.tone}>
    <p role="status"
       class="flex items-center gap-2 rounded-xl px-3 py-2.5 font-medium {notice.tone === 'danger' ? 'text-destructive bg-destructive/10' : 'text-blue-800 bg-blue-50 dark:text-blue-200 dark:bg-blue-950/60'}">
        {#if notice.tone === 'calm'}<LucideLoader class="h-4 w-4 shrink-0 animate-spin"/>{/if}<span>{$_(notice.i18nKey, {locale: $lang})}</span>
    </p>
    <div class="flex flex-wrap items-center justify-center gap-x-1 gap-y-0">
        {#if notice.tone === 'calm'}<span class="text-xs text-muted-foreground">{$_('withdrawals.approve.notMoving', {locale: $lang})}</span>{/if}
        <Button variant="link" size="sm" class="h-auto min-h-[44px] px-1 py-0 text-muted-foreground" disabled={refreshing} on:click={() => dispatch('refresh')} data-testid="approval-refresh">
            {#if refreshing}<LucideLoader class="mr-1 h-3 w-3 animate-spin"/>{/if}
            {$_(refreshing ? 'actions.refreshing' : 'actions.refreshNow', {locale: $lang})}
        </Button>
        <slot/>
    </div>
</div>
