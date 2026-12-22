<script lang="ts">
    /**
     * "Paid by hand via PayNow · by @admin · 22 Dec, 3:04 pm": the badge an admin sees on a part somebody paid outside Airwallex,
     * on the withdrawal page and on the list card. With `held`: "Held to pay by hand · by @admin · since ...", the part an
     * admin took before paying it. The name is looked up best-effort; without it the short id stays.
     */
    import {_} from "svelte-i18n";
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    import {lang, formatEventDateTime} from "$lib/i18n";
    import AdminName from "./AdminName.svelte";
    import {viaLabelKey} from "./pay-by-hand";

    export let via: string | null;
    export let by: string | null = null;
    export let at: string | null = null;
    export let testid = 'hand-paid';
    export let held = false;
    /** a hold older than a day: the admin may have paid, so it never expires by itself, but it is flagged */
    export let stale = false;

    $: viaKey = viaLabelKey(via);
</script>

{#if via}
    <p class="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs" data-testid={testid}>
        <span class="rounded-full px-2 py-0.5 font-semibold {held && stale ? 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200' : held ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200' : 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200'}" data-testid="{testid}-badge">{$_(held ? 'withdrawals.payByHand.heldBadge' : 'withdrawals.payByHand.badge', {locale: $lang})}</span>
        {#if viaKey && !held}<span>{$_(viaKey, {locale: $lang})}</span>{/if}
        {#if by}<span class="text-muted-foreground" data-testid="{testid}-by">· {$_('withdrawals.payByHand.by', {locale: $lang, values: {who: ''}})}<AdminName id={by}/></span>{/if}
        {#if held && stale}<span class="font-medium text-destructive" data-testid="{testid}-stale">· {$_('withdrawals.payByHand.heldStaleShort', {locale: $lang})}</span>{/if}
        {#if at}<span class="text-muted-foreground">· <EventTime value={at} reserve={reserveEventTime(formatEventDateTime(at, $lang, null))}>{formatEventDateTime(at, $lang, $viewerTz)}</EventTime></span>{/if}
    </p>
{/if}
