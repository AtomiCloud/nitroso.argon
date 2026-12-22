<script context="module" lang="ts">
    // one lookup per admin id for the whole page (a failed one keeps the short id)
    const names = new Map<string, Promise<string | null>>();
</script>

<script lang="ts">
    /**
     * "Paid by hand via PayNow · by @admin · 22 Dec, 3:04 pm": the badge an admin sees on a part somebody paid outside Airwallex,
     * on the withdrawal page and on the list card. The name is looked up best-effort; without it the short id stays.
     */
    import {onMount} from "svelte";
    import {_} from "svelte-i18n";
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    import {lang, formatEventDateTime} from "$lib/i18n";
    import {api} from "../../../../../store";
    import {shortId} from "../../../../../routes/audit/audit";
    import {viaLabelKey} from "./pay-by-hand";

    export let via: string | null;
    export let by: string | null = null;
    export let at: string | null = null;
    export let testid = 'hand-paid';

    let name: string | null = null;
    onMount(async () => {
        if (!by) return;
        const id = by;
        if (!names.has(id))
            names.set(
                id,
                Promise.resolve($api.vUserDetail2(id, "1"))
                    .then((r: {data?: {principal?: {username?: string | null}}}) => r?.data?.principal?.username ?? null)
                    .catch(() => null),
            );
        name = (await names.get(id)) ?? null;
    });
    $: viaKey = viaLabelKey(via);
    $: who = by ? (name ? `@${name}` : shortId(by)) : null;
</script>

{#if via}
    <p class="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs" data-testid={testid}>
        <span class="rounded-full bg-violet-100 px-2 py-0.5 font-semibold text-violet-800 dark:bg-violet-900/40 dark:text-violet-200" data-testid="{testid}-badge">{$_('withdrawals.payByHand.badge', {locale: $lang})}</span>
        {#if viaKey}<span>{$_(viaKey, {locale: $lang})}</span>{/if}
        {#if who}<span class="text-muted-foreground" data-testid="{testid}-by">· {$_('withdrawals.payByHand.by', {locale: $lang, values: {who}})}</span>{/if}
        {#if at}<span class="text-muted-foreground">· <EventTime value={at} reserve={reserveEventTime(formatEventDateTime(at, $lang, null))}>{formatEventDateTime(at, $lang, $viewerTz)}</EventTime></span>{/if}
    </p>
{/if}
