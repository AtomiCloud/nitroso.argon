<script lang="ts">
    /**
     * The admin list card's body: who asked (username, user id with a copy button, user and wallet links), the money
     * (amount, fee, net), how old it is, the flow, every leg / refund, and the warnings (card window, PayNow money that
     * could have gone to a card). It only shows what the withdrawal read returned; nothing is decided here.
     */
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    import {Badge} from "$lib/components/ui/badge";
    import {Button} from "$lib/components/ui/button";
    import {Copy, LucideLoader} from "lucide-svelte";
    import {toast} from "svelte-sonner";
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatSgd, formatEventDate, formatEventDateTime} from "$lib/i18n";
    import type {WithdrawalPrincipalRes} from "$lib/api/core/data-contracts";
    import {isPiecesFlow} from "./approval";
    import {hasCardMoney} from "./paynow-card-check";
    import {nonCardFragments} from "./card-refund-preview";
    import {listDeadline, listLines, listMoney, relativeAge} from "./list-card";
    import type {DetailEntry, ListDetail} from "./list-detail";
    import ListLegLine from "./ListLegLine.svelte";
    import LegacyCardPayNowWarning from "./LegacyCardPayNowWarning.svelte";
    import {shortId} from "../../../../routes/audit/audit";

    export let w: WithdrawalPrincipalRes;
    export let entry: DetailEntry<ListDetail> | undefined;
    /** the minute clock of the page, so "3 h ago" moves */
    export let now: Date;
    export let onRetry: () => void = () => {};

    $: data = entry?.data ?? null;
    $: detail = data?.withdrawal ?? null;
    $: money = detail ? listMoney(detail) : {amount: w.record.amount, fee: null, net: null};
    $: lines = detail ? listLines(detail, data?.preview ?? null) : [];
    $: deadline = detail ? listDeadline(detail, data?.preview ?? null, now) : null;
    $: flaggedFragments = nonCardFragments(data?.preview ?? null);
    $: age = relativeAge(w.createAt, now);
    $: pieces = isPiecesFlow(w);
    $: user = detail?.user ?? null;
    $: username = (user?.username ?? '').trim();

    async function copy(text: string) {
        try {
            await navigator.clipboard.writeText(text);
            toast.info($_('withdrawals.listCard.copied', {locale: $lang}));
        } catch (e) {
            console.error(e);
        }
    }
    const AGO_KEY = {justNow: 'withdrawals.listCard.ago.justNow', minutes: 'withdrawals.listCard.ago.minutes', hours: 'withdrawals.listCard.ago.hours', days: 'withdrawals.listCard.ago.days'} as const;
</script>

<div class="flex flex-col gap-3" data-testid="list-summary" data-state={entry?.state ?? 'idle'}>
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        <span data-testid="list-age">
            {#if age}{$_(AGO_KEY[age.unit], {locale: $lang, values: {count: 'value' in age ? age.value : 0}})}{/if}
        </span>
        <EventTime value={w.createAt} reserve={reserveEventTime(formatEventDateTime(w.createAt, $lang, null))}>{formatEventDateTime(w.createAt, $lang, $viewerTz)}</EventTime>
        <Badge variant="outline" data-testid="list-flow" data-flow={pieces ? 'pieces' : 'classic'}>{$_(pieces ? 'withdrawals.listCard.flowPieces' : 'withdrawals.listCard.flowClassic', {locale: $lang})}</Badge>
    </div>

    <!-- who: username, user id + copy, links -->
    <div class="flex flex-col gap-1 text-sm" data-testid="list-user">
        {#if !detail}
            {#if entry?.state === 'error'}
                <div class="flex flex-wrap items-center gap-2 text-destructive" role="alert" data-testid="list-error">
                    <span>{$_('withdrawals.listCard.loadFailed', {locale: $lang})}</span>
                    <Button variant="outline" size="sm" class="min-h-9" on:click={onRetry} data-testid="list-retry">{$_('withdrawals.listCard.retry', {locale: $lang})}</Button>
                </div>
            {:else}
                <div class="flex flex-col gap-2" role="status" aria-label={$_('withdrawals.listCard.loading', {locale: $lang})} data-testid="list-skeleton">
                    <div class="h-5 w-48 max-w-full animate-pulse rounded bg-muted"></div>
                    <div class="h-4 w-64 max-w-full animate-pulse rounded bg-muted"></div>
                    <div class="h-14 w-full animate-pulse rounded-xl bg-muted"></div>
                </div>
            {/if}
        {:else}
            <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                <a href="/users/{user?.id}" class="font-semibold hover:underline" data-testid="list-username">{username ? `@${username}` : shortId(user?.id ?? '')}</a>
                <a href="/wallets/{detail.wallet.id}" class="text-xs text-muted-foreground underline underline-offset-4" data-testid="list-wallet">{$_('withdrawals.listCard.wallet', {locale: $lang})}</a>
                {#if entry?.state === 'loading'}<LucideLoader class="h-3 w-3 animate-spin text-muted-foreground" aria-hidden="true"/>{/if}
                {#if entry?.state === 'error'}
                    <Button variant="link" size="sm" class="h-auto p-0 text-destructive" on:click={onRetry} data-testid="list-retry">{$_('withdrawals.listCard.loadFailed', {locale: $lang})} · {$_('withdrawals.listCard.retry', {locale: $lang})}</Button>
                {/if}
            </div>
            <div class="flex items-center gap-1 text-xs text-muted-foreground">
                <span class="shrink-0">{$_('withdrawals.listCard.userId', {locale: $lang})}</span>
                <span class="break-all font-mono" data-testid="list-user-id">{user?.id}</span>
                <button type="button" class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md hover:bg-muted" aria-label={$_('withdrawals.listCard.copyUserId', {locale: $lang})} on:click={() => copy(user?.id ?? '')} data-testid="list-copy-user">
                    <Copy class="h-3.5 w-3.5"/>
                </button>
            </div>
        {/if}
    </div>

    <!-- money -->
    <dl class="grid grid-cols-3 gap-2 text-sm tabular-nums" data-testid="list-money">
        <div class="min-w-0"><dt class="text-xs text-muted-foreground">{$_('withdrawals.listCard.amount', {locale: $lang})}</dt><dd>{formatMoney(money.amount, $lang)}</dd></div>
        <div class="min-w-0"><dt class="text-xs text-muted-foreground">{$_('withdrawals.listCard.fee', {locale: $lang})}</dt><dd>{money.fee == null ? '—' : formatMoney(money.fee, $lang)}</dd></div>
        <div class="min-w-0 font-semibold"><dt class="text-xs font-normal text-muted-foreground">{$_('withdrawals.listCard.net', {locale: $lang})}</dt><dd>{money.net == null ? '—' : formatMoney(money.net, $lang)}</dd></div>
    </dl>
    {#if money.fee == null && !pieces}
        <p class="-mt-2 text-xs text-muted-foreground">{$_('withdrawals.listCard.feeAtApproval', {locale: $lang})}</p>
    {/if}

    <!-- warnings -->
    {#if deadline}
        <div class="rounded-lg border px-3 py-2 text-sm font-medium {deadline.urgent ? 'border-destructive text-destructive' : 'text-foreground'}" role={deadline.urgent ? 'alert' : undefined} data-testid="list-deadline" data-urgent={deadline.urgent}>
            {$_(deadline.closed ? 'withdrawals.listCard.windowClosed' : 'withdrawals.listCard.windowCloses', {locale: $lang, values: {date: formatEventDate(deadline.at, $lang, $viewerTz), days: Math.max(0, deadline.daysLeft)}})}
        </div>
    {/if}
    {#if hasCardMoney(data?.check ?? null) && data?.check}
        <div class="rounded-lg border border-destructive p-3 text-sm" role="alert" data-testid="list-paynow-card-warning">
            <p class="font-medium text-destructive">{$_('withdrawals.approve.cardCheck.warning', {locale: $lang, values: {amount: formatSgd(data.check.cardShare, $lang)}})}</p>
            <p class="text-xs text-muted-foreground">{$_(data.check.windowDays > 0 ? 'withdrawals.approve.cardCheck.numbers' : 'withdrawals.approve.cardCheck.numbersNoWindow', {locale: $lang, values: {card: formatSgd(data.check.pool, $lang), other: formatSgd(data.check.nonCard, $lang), days: data.check.windowDays}})}</p>
        </div>
    {/if}
    {#if flaggedFragments.length > 0}
        <LegacyCardPayNowWarning withdrawalId={w.id} preloaded={flaggedFragments}/>
    {/if}

    <!-- every leg -->
    {#if detail}
        <div class="flex flex-col gap-2">
            <div class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{$_('withdrawals.listCard.legs', {locale: $lang})}</div>
            {#if lines.length === 0}
                <p class="text-sm text-muted-foreground">{$_('withdrawals.listCard.noLegs', {locale: $lang})}</p>
            {:else}
                <ul class="flex flex-col gap-2" data-testid="list-legs">
                    {#each lines as line (line.id)}
                        <ListLegLine {line} {now}/>
                    {/each}
                </ul>
            {/if}
        </div>
    {/if}
</div>
