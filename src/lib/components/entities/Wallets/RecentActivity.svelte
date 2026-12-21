<script lang="ts">
    import {onMount, onDestroy} from 'svelte';
    import {_} from 'svelte-i18n';
    import {ArrowDownLeft, ArrowUpRight, ChevronRight} from 'lucide-svelte';
    import {lang, formatEventDateTime} from '$lib/i18n';
    import EventTime from '$lib/time/EventTime.svelte';
    import {viewerTz, reserveEventTime} from '$lib/time/viewer-store';
    import {api} from '../../../../store';
    import {activityAmount, loadRecentActivity, transactionsHref, RECENT_ACTIVITY_LIMIT, type ActivityRow} from './recent-activity';
    import {LINE_AMOUNT} from './money-type';

    export let userId: string | null | undefined;
    export let walletId: string;
    /** Reload after a transfer/withdrawal changes the wallet on this page. */
    export let refreshKey = '';
    let mounted = false;
    let scope = '';
    let rows: ActivityRow[] = [];
    let loading = true;
    let failed = false;
    let controller: AbortController | undefined;
    onMount(() => { mounted = true; });
    onDestroy(() => controller?.abort());
    $: if (mounted) void load(userId, walletId, refreshKey);

    async function load(owner: typeof userId, wallet: string, revision: string, retry = false) {
        const key = JSON.stringify([owner, wallet, revision]);
        if (!retry && key === scope) return;
        scope = key;
        controller?.abort();
        const request = new AbortController();
        controller = request;
        loading = true;
        failed = false;
        rows = [];
        try {
            if (!owner || !wallet) throw new Error('Wallet scope required');
            const result = await loadRecentActivity($api, owner, wallet, request.signal);
            if (!request.signal.aborted) rows = result;
        } catch {
            if (!request.signal.aborted) failed = true;
        } finally {
            if (!request.signal.aborted) loading = false;
        }
    }
</script>

<section class="min-w-0 overflow-hidden rounded-3xl border bg-card text-card-foreground shadow-sm"
         aria-label={$_('wallets.activity.title', {locale: $lang})} data-testid="recent-activity">
    <div class="flex min-h-20 items-center justify-between gap-3 px-5">
        <h2 class="text-lg font-semibold tracking-tight">{$_('wallets.activity.title', {locale: $lang})}</h2>
        {#if userId}
            <a class="inline-flex min-h-11 shrink-0 items-center gap-1 text-sm font-semibold underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-500"
               href={transactionsHref(userId)} data-testid="activity-see-all">
                {$_('wallets.activity.seeAll', {locale: $lang})}<ChevronRight class="h-4 w-4" aria-hidden="true"/>
            </a>
        {/if}
    </div>
    <div class="activity-body" aria-busy={loading}>
        {#if loading}
            <div role="status" aria-label={$_('wallets.activity.loading', {locale: $lang})} data-testid="activity-loading">
                {#each Array(RECENT_ACTIVITY_LIMIT) as _}
                    <div class="activity-row flex items-center gap-3 border-t px-5 motion-safe:animate-pulse" aria-hidden="true">
                        <div class="h-9 w-9 shrink-0 rounded-full bg-muted"></div>
                        <div class="flex-1 space-y-2"><div class="h-4 w-28 rounded bg-muted"></div><div class="h-3 w-40 max-w-full rounded bg-muted"></div></div>
                        <div class="h-5 w-16 rounded bg-muted"></div>
                    </div>
                {/each}
            </div>
        {:else if failed}
            <div class="activity-message" role="status" data-testid="activity-error">
                <p>{$_('wallets.activity.error', {locale: $lang})}</p>
                <button type="button" class="mt-3 min-h-11 rounded-xl border px-5 font-semibold text-foreground hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-500"
                        on:click={() => load(userId, walletId, refreshKey, true)}>{$_('wallets.activity.retry', {locale: $lang})}</button>
            </div>
        {:else if rows.length === 0}
            <p class="activity-message" role="status" data-testid="activity-empty">{$_('wallets.activity.empty', {locale: $lang})}</p>
        {:else}
            <ul>
                {#each rows as row (row.id)}
                    <li class="border-t">
                        <a href={row.href} class="activity-row block px-4 py-3 transition-colors hover:bg-muted/60 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-amber-500 sm:px-5" data-testid="activity-row">
                            <div class="flex items-center gap-2.5">
                                <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted" aria-hidden="true">
                                    {#if row.incoming}<ArrowDownLeft class="h-4 w-4 text-emerald-700 dark:text-emerald-400"/>{:else}<ArrowUpRight class="h-4 w-4"/>{/if}
                                </span>
                                <span class="min-w-0 flex-1 break-words text-sm font-medium">{$_(row.labelKey, {locale: $lang})}</span>
                                <span class="shrink-0 text-right {LINE_AMOUNT} {row.amountClass}" data-testid="activity-amount">{activityAmount(row, $lang)}</span>
                            </div>
                            <div class="mt-1 text-xs leading-5 text-muted-foreground sm:pl-[42px]">
                                <EventTime value={row.createdAt} reserve={reserveEventTime(formatEventDateTime(row.createdAt, $lang, null))}>{formatEventDateTime(row.createdAt, $lang, $viewerTz)}</EventTime>
                            </div>
                        </a>
                    </li>
                {/each}
            </ul>
        {/if}
    </div>
</section>

<style>
    /* Reserve the eight-row footprint while loading, including empty/error results. */
    .activity-body { min-height: calc(40rem + 8px); }
    .activity-row { min-height: 5rem; }
    .activity-message { display: flex; min-height: calc(40rem + 8px); flex-direction: column; align-items: center; justify-content: center; padding: 1.25rem; text-align: center; color: hsl(var(--muted-foreground)); }
</style>
