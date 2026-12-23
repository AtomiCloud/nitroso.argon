<script lang="ts">
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    /**
     * Admin: refunds and disputes on deposits that zinc did not make (zinc #109). An unresolved one freezes the
     * withdrawals of its wallet; resolving needs a note saying how it was handled and moves no money.
     */
    import {onMount} from "svelte";
    //@ts-ignore
    import * as Card from "$lib/components/ui/card";
    //@ts-ignore
    import * as Dialog from "$lib/components/ui/dialog";
    //@ts-ignore
    import * as Alert from "$lib/components/ui/alert";
    import {Badge} from "$lib/components/ui/badge";
    import {Button} from "$lib/components/ui/button";
    import {Textarea} from "$lib/components/ui/textarea";
    import {AlertTriangle, LucideLoader} from "lucide-svelte";
    import {toast} from "svelte-sonner";
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatEventDateTime} from "$lib/i18n";
    import {api} from "../../../../store";
    import {callPieces} from "../Withdrawals/pieces/call";
    import {describeProblem} from "../Withdrawals/pieces/problem";
    import type {FundingLossRes} from "$lib/api/core/data-contracts";
    import {RESOLVE_NOTE_MAX, canResolveLoss, isFreezing, kindKey, parseFundingLosses, sortLosses, validateResolveNote} from "./funding-losses";

    let losses: FundingLossRes[] = [];
    let loading = false;
    let failed = false;
    let unresolvedOnly = true;

    let resolving: FundingLossRes | null = null;
    let note = "";
    let submitting = false;
    $: noteError = validateResolveNote(note);
    $: frozenCount = losses.filter(isFreezing).length;

    async function load() {
        loading = true;
        failed = false;
        const r = await callPieces(() => $api.vAdminFundingLossesList("1.0", {unresolvedOnly, limit: 200}, {cache: "no-store"}), $_('fundingLosses.loadFailed', {locale: $lang}));
        const parsed = r.kind === 'ok' ? parseFundingLosses(r.data) : null;
        if (parsed) {
            losses = sortLosses(parsed);
        } else {
            // never show a half-read list as "nothing to resolve"
            failed = true;
            if (r.kind === 'problem') console.error(r.problem);
        }
        loading = false;
    }

    onMount(load);

    async function resolve() {
        const target = resolving;
        if (!target || submitting || noteError != null) return;
        submitting = true;
        const r = await callPieces(() => $api.vAdminFundingLossesResolveCreate(target.id, "1.0", {note: note.trim()}), $_('fundingLosses.resolveFailed', {locale: $lang}));
        submitting = false;
        if (r.kind === 'ok') {
            toast.info($_('fundingLosses.resolved', {locale: $lang}));
            resolving = null;
            note = "";
            await load();
        } else {
            console.error(r.problem);
            toast.error(describeProblem(r.problem, (k, values) => $_(k, {locale: $lang, values}), $_('fundingLosses.resolveFailed', {locale: $lang})));
        }
    }

    function open(l: FundingLossRes) {
        resolving = l;
        note = "";
    }
    let dialogOpen = false;
    $: dialogOpen = resolving != null;
    function onOpenChange(o: boolean) { if (!o) { resolving = null; note = ""; } }
</script>

<Card.Root data-testid="funding-losses">
    <Card.Header>
        <Card.Title>{$_('fundingLosses.title', {locale: $lang})}</Card.Title>
        <Card.Description>{$_('fundingLosses.description', {locale: $lang})}</Card.Description>
    </Card.Header>
    <Card.Content class="flex flex-col gap-4">
        <div class="flex flex-wrap items-center gap-3">
            <label class="flex items-center gap-2 text-sm">
                <input type="checkbox" bind:checked={unresolvedOnly} on:change={() => void load()} data-testid="unresolved-only"/>
                {$_('fundingLosses.unresolvedOnly', {locale: $lang})}
            </label>
            <Button variant="outline" size="sm" on:click={load} disabled={loading}>
                {#if loading}<LucideLoader class="mr-2 h-4 w-4 animate-spin"/>{/if}
                {$_('actions.retry', {locale: $lang})}
            </Button>
        </div>

        {#if failed}
            <Alert.Root variant="destructive" data-testid="funding-losses-failed">
                <AlertTriangle class="h-4 w-4"/>
                <Alert.Description>{$_('fundingLosses.loadFailed', {locale: $lang})}</Alert.Description>
            </Alert.Root>
        {:else if !loading && losses.length === 0}
            <p class="text-sm text-muted-foreground" data-testid="funding-losses-empty">{$_('fundingLosses.none', {locale: $lang})}</p>
        {/if}
        {#if frozenCount > 0}
            <Alert.Root variant="destructive" data-testid="funding-losses-frozen">
                <AlertTriangle class="h-4 w-4"/>
                <Alert.Description>{$_('fundingLosses.frozenCount', {locale: $lang, values: {count: frozenCount}})}</Alert.Description>
            </Alert.Root>
        {/if}

        <div class="flex flex-col gap-3">
            {#each losses as l (l.id)}
                <div class="rounded-lg border p-3 flex flex-col gap-2 text-sm" data-testid="funding-loss-{l.id}">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <div class="flex flex-wrap items-center gap-2">
                            <Badge variant="outline">{$_(kindKey(l.kind), {locale: $lang})}</Badge>
                            <span class="font-semibold tabular-nums">{formatMoney(l.amount, $lang, {currency: l.currency || 'SGD'})}</span>
                            <span class="text-muted-foreground">{l.status}</span>
                            {#if isFreezing(l)}
                                <Badge class="bg-rose-600">{$_('fundingLosses.freezing', {locale: $lang})}</Badge>
                            {:else if l.resolvedAt}
                                <Badge class="bg-green-600">{$_('fundingLosses.resolvedBadge', {locale: $lang})}</Badge>
                            {:else}
                                <Badge variant="outline">{$_('fundingLosses.notFreezing', {locale: $lang})}</Badge>
                            {/if}
                        </div>
                        {#if canResolveLoss(l)}
                            <Button size="sm" on:click={() => open(l)} data-testid="resolve-{l.id}">{$_('fundingLosses.resolve', {locale: $lang})}</Button>
                        {/if}
                    </div>
                    <div class="grid gap-1 text-xs text-muted-foreground break-all">
                        <div>{$_('fundingLosses.gatewayObject', {locale: $lang})}: <span class="font-mono">{l.gatewayObjectId}</span></div>
                        <div>{$_('fundingLosses.intent', {locale: $lang})}: <span class="font-mono">{l.paymentIntentId}</span></div>
                        {#if l.walletId}
                            <div>{$_('fundingLosses.wallet', {locale: $lang})}: <a class="text-primary hover:underline font-mono" href="/wallets/{l.walletId}">{l.walletId}</a></div>
                        {:else}
                            <div>{$_('fundingLosses.walletUnknown', {locale: $lang})}</div>
                        {/if}
                        <div>{$_('fundingLosses.lastEvent', {locale: $lang})}: {l.lastEventName} · <EventTime value={l.lastSeenAt} reserve={reserveEventTime(formatEventDateTime(l.lastSeenAt, $lang, null))}>{formatEventDateTime(l.lastSeenAt, $lang, $viewerTz)}</EventTime></div>
                        <div>{$_('fundingLosses.firstSeen', {locale: $lang})}: <EventTime value={l.firstSeenAt} reserve={reserveEventTime(formatEventDateTime(l.firstSeenAt, $lang, null))}>{formatEventDateTime(l.firstSeenAt, $lang, $viewerTz)}</EventTime></div>
                        {#if l.resolvedAt}
                            <div data-testid="resolution"><EventTime value={l.resolvedAt} reserve={reserveEventTime($_('fundingLosses.resolution', {locale: $lang, values: {by: l.resolvedBy ?? '-', at: formatEventDateTime(l.resolvedAt, $lang, null), note: l.resolutionNote ?? '-'}}))}>{$_('fundingLosses.resolution', {locale: $lang, values: {by: l.resolvedBy ?? '-', at: formatEventDateTime(l.resolvedAt, $lang, $viewerTz), note: l.resolutionNote ?? '-'}})}</EventTime></div>
                        {/if}
                    </div>
                </div>
            {/each}
        </div>
    </Card.Content>
</Card.Root>

<Dialog.Root bind:open={dialogOpen} {onOpenChange}>
    <Dialog.Content>
        <Dialog.Header>
            <Dialog.Title>{$_('fundingLosses.resolve', {locale: $lang})}</Dialog.Title>
            <Dialog.Description>
                <div class="flex flex-col gap-4">
                    <p class="text-justify py-2">{$_('fundingLosses.resolveConfirm', {locale: $lang})}</p>
                    <Textarea placeholder={$_('fundingLosses.noteLabel', {locale: $lang})} maxlength={RESOLVE_NOTE_MAX} bind:value={note} data-testid="resolve-note"/>
                    {#if note !== "" && noteError}
                        <p class="text-xs text-destructive" role="alert">{$_(`fundingLosses.noteError.${noteError}`, {locale: $lang})}</p>
                    {/if}
                    <Button on:click={resolve} disabled={submitting || noteError != null} data-testid="resolve-submit">
                        {#if submitting}<LucideLoader class="mr-2 h-4 w-4 animate-spin"/>{/if}
                        {$_('fundingLosses.resolve', {locale: $lang})}
                    </Button>
                </div>
            </Dialog.Description>
        </Dialog.Header>
    </Dialog.Content>
</Dialog.Root>
