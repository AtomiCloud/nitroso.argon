<script lang="ts">
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    // One audit-trail row, mobile-first (a card, never a table). Ids / amounts /
    // enum words only come from zinc; `reason` is the admin's own note.
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatEventDateTime} from "$lib/i18n";
    import {formatRelativeDate} from "$lib/utility";
    import {Badge} from "$lib/components/ui/badge";
    import type {AdminAuditEventRes} from "$lib/api/core/data-contracts";
    import ApproveSent from "./ApproveSent.svelte";
    import {actorOf, detailRows, moneyOf, shortId, typeLabelKey} from "./audit";

    export let event: AdminAuditEventRes;
    /** user id → username (null = looked up, no name); absent = not looked up yet */
    export let names: Record<string, string | null> = {};

    $: label = (() => {
        const key = typeLabelKey(event.type);
        return key ? $_(key, {locale: $lang}) : event.type;
    })();
    $: actor = actorOf(event);
    $: money = moneyOf(event);
    $: rows = detailRows(event.details);
    $: outcomeLabel = (() => {
        const key = `audit.outcome.${event.outcome}`;
        return $_(key, {locale: $lang, default: event.outcome});
    })();

    function name(id: string | null | undefined): string {
        if (!id) return "";
        const n = names[id];
        return n ? `@${n}` : shortId(id);
    }
</script>

<article class="rounded-lg border bg-card text-card-foreground p-4 flex flex-col gap-2 min-w-0" data-testid="audit-event">
    <div class="flex items-start justify-between gap-3 min-w-0">
        <div class="flex flex-col gap-1 min-w-0">
            <span class="font-medium leading-snug break-words">{label}</span>
            {#if event.outcome && event.outcome !== "applied"}
                <span class="self-start"><Badge variant="outline" class="max-w-full break-all">{outcomeLabel}</Badge></span>
            {/if}
        </div>
        {#if money.amount != null}
            <div class="flex flex-col items-end shrink-0 text-right">
                <span class="font-semibold tabular-nums {money.sign === '+' ? 'text-green-600 dark:text-green-400' : money.sign === '−' ? 'text-red-600 dark:text-red-400' : ''}">
                    {money.sign}{formatMoney(money.amount, $lang)}
                </span>
                {#if money.fee != null && money.fee !== 0}
                    <span class="text-xs text-muted-foreground tabular-nums">{$_("audit.fee", {locale: $lang, values: {amount: formatMoney(money.fee, $lang)}})}</span>
                {/if}
            </div>
        {/if}
    </div>

    <div class="text-sm text-muted-foreground flex flex-col">
        <span>{formatRelativeDate(event.occurredAt, $lang)}</span>
        <span class="text-xs"><EventTime value={event.occurredAt} reserve={reserveEventTime(formatEventDateTime(event.occurredAt, $lang, null, {timeStyle: "medium"}))}>{formatEventDateTime(event.occurredAt, $lang, $viewerTz, {timeStyle: "medium"})}</EventTime></span>
    </div>

    <div class="text-sm flex flex-wrap gap-x-2 gap-y-1 items-baseline min-w-0">
        <span class="text-muted-foreground">{$_("audit.by", {locale: $lang})}</span>
        {#if actor.kind === "system"}
            <span class="font-medium">{$_("audit.actor.system", {locale: $lang})}</span>
        {:else if actor.kind === "tin"}
            <span class="font-medium">{$_("audit.actor.tin", {locale: $lang})}</span>
        {:else}
            <a class="font-medium hover:underline break-all" href="/users/{actor.id}">{name(actor.id)}</a>
        {/if}
    </div>

    {#if event.userId || event.withdrawalId || event.walletId}
        <div class="flex flex-wrap gap-2 text-xs">
            {#if event.userId}
                <a class="rounded-full border px-2.5 py-1 hover:bg-muted break-all" href="/users/{event.userId}">
                    {$_("audit.target.user", {locale: $lang})}: {name(event.userId)}
                </a>
            {/if}
            {#if event.withdrawalId}
                <a class="rounded-full border px-2.5 py-1 hover:bg-muted" href="/withdrawals/{event.withdrawalId}">
                    {$_("audit.target.withdrawal", {locale: $lang})}: {shortId(event.withdrawalId)}
                </a>
            {/if}
            {#if event.walletId}
                <a class="rounded-full border px-2.5 py-1 hover:bg-muted" href="/wallets/{event.walletId}">
                    {$_("audit.target.wallet", {locale: $lang})}: {shortId(event.walletId)}
                </a>
            {/if}
        </div>
    {/if}

    {#if event.type === "withdrawal.approve"}
        <ApproveSent {event}/>
    {/if}

    {#if event.reason}
        <p class="text-sm rounded-md bg-muted px-3 py-2 break-words whitespace-pre-wrap">
            <span class="text-xs text-muted-foreground block">{$_("audit.reason", {locale: $lang})}</span>
            {event.reason}
        </p>
    {/if}

    <details class="text-sm">
        <summary class="cursor-pointer text-muted-foreground hover:text-foreground select-none py-1">{$_("audit.details", {locale: $lang})}</summary>
        <dl class="mt-2 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
            <dt class="text-muted-foreground">{$_("audit.raw.type", {locale: $lang})}</dt>
            <dd class="break-all font-mono">{event.type}</dd>
            <dt class="text-muted-foreground">{$_("audit.raw.actor", {locale: $lang})}</dt>
            <dd class="break-all font-mono">{event.actorKind} · {event.actorId}</dd>
            <dt class="text-muted-foreground">#</dt>
            <dd class="break-all font-mono">{event.seq}</dd>
            {#each [["withdrawalId", event.withdrawalId], ["walletId", event.walletId], ["userId", event.userId], ["legId", event.legId], ["ledgerTransactionId", event.ledgerTransactionId], ["subjectKind", event.subjectKind], ["subjectId", event.subjectId], ["beneficiaryHash", event.beneficiaryHash]] as [k, v]}
                {#if v}
                    <dt class="text-muted-foreground">{k}</dt>
                    <dd class="break-all font-mono">{v}</dd>
                {/if}
            {/each}
            {#each rows as [k, v]}
                <dt class="text-muted-foreground break-all">{k}</dt>
                <dd class="break-all font-mono">{v}</dd>
            {/each}
        </dl>
    </details>
</article>
