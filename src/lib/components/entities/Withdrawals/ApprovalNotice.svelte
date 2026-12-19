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
    <p role="status" class={notice.tone === 'danger' ? 'text-destructive' : 'text-muted-foreground'}>
        {#if notice.tone === 'calm'}<LucideLoader class="mr-1 inline h-3 w-3 animate-spin"/>{/if}{$_(notice.i18nKey, {locale: $lang})}
    </p>
    <div class="flex flex-wrap items-center gap-2">
        <Button variant="link" size="sm" class="h-auto self-start p-0" disabled={refreshing} on:click={() => dispatch('refresh')} data-testid="approval-refresh">
            {#if refreshing}<LucideLoader class="mr-1 h-3 w-3 animate-spin"/>{/if}
            {$_(refreshing ? 'actions.refreshing' : 'actions.refreshNow', {locale: $lang})}
        </Button>
        <slot/>
    </div>
</div>
