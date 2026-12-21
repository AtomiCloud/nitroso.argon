<script lang="ts">
    import {Clock, Loader2} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang, formatEventDate} from "$lib/i18n";
    import EventTime from "$lib/time/EventTime.svelte";
    import {viewerTz} from "$lib/time/viewer-store";
    import {CARD_REFUND_MIN_DAYS, CARD_REFUND_MAX_DAYS, type WaitingState} from "./waiting";

    export let wait: WaitingState;
    export let admin = false;
    export let dates = true;
    export let message = true;
    export let prompt = true;
    $: key = wait.rail === 'card' ? (admin ? 'cardAdmin' : 'card') : wait.phase === 'awaitingApproval' ? 'payNowApproval' : wait.phase === 'preparing' ? 'payNowPreparing' : wait.spinning ? 'payNow' : 'payNowSlow';
</script>

<div class="flex flex-col gap-1 text-sm text-muted-foreground" data-testid="waiting-status" data-rail={wait.rail}>
    {#if message}
    <p class="flex items-start gap-2 font-medium">
        {#if wait.spinning}<Loader2 class="mt-0.5 h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true"/>
        {:else}<Clock class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true"/>{/if}
        <span>{$_(`withdrawals.waiting.${key}`, {locale: $lang, values: {min: CARD_REFUND_MIN_DAYS, max: CARD_REFUND_MAX_DAYS}})}</span>
    </p>
    {/if}
    {#if dates && wait.sentAt}
        <p data-testid="sent-on"><EventTime value={wait.sentAt} reserve={$_('withdrawals.waiting.sentOn', {locale: $lang, values: {date: formatEventDate(wait.sentAt, $lang, null)}})}>{$_('withdrawals.waiting.sentOn', {locale: $lang, values: {date: formatEventDate(wait.sentAt, $lang, $viewerTz)}})}</EventTime></p>
    {/if}
    {#if dates && wait.expectedBy}
        <p data-testid="expected-by"><EventTime value={wait.expectedBy} reserve={$_('withdrawals.waiting.expectedBy', {locale: $lang, values: {date: formatEventDate(wait.expectedBy, $lang, null)}})}>{$_('withdrawals.waiting.expectedBy', {locale: $lang, values: {date: formatEventDate(wait.expectedBy, $lang, $viewerTz)}})}</EventTime></p>
    {/if}
    {#if prompt && wait.overdue}
        {#if admin}<p data-testid="waiting-prompt">{$_('withdrawals.waiting.checkAirwallex', {locale: $lang})}</p>
        {:else}<a class="flex min-h-[44px] items-center underline underline-offset-4" href="#support-heading" data-testid="waiting-prompt">{$_('withdrawals.waiting.contact', {locale: $lang})}</a>{/if}
    {/if}
</div>
