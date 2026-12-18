<script lang="ts">
    /**
     * The pick-pieces withdraw screen (contract v1): choose how much of each
     * deposit to take out, see a live quote, confirm. Cards are refunded to the
     * card that paid; the rest goes by PayNow. Every figure shown comes from the
     * server's pieces/quote; this component only formats and gates.
     */
    import {onDestroy} from "svelte";
    import {Button, buttonVariants} from "$lib/components/ui/button";
    //@ts-ignore
    import * as Dialog from "$lib/components/ui/dialog";
    //@ts-ignore
    import * as Alert from "$lib/components/ui/alert";
    import {Input} from "$lib/components/ui/input";
    import {Badge} from "$lib/components/ui/badge";
    import {toResult} from "$lib/utility";
    import {api} from "../../../../../store";
    import {toast} from "svelte-sonner";
    import {invalidateAll} from "$app/navigation";
    import type {WithdrawalPiecesRes, WithdrawalQuoteRes} from "$lib/api/core/data-contracts";
    import {AlertTriangle, CreditCard, LucideLoader, Smartphone} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatDate, formatTime} from "$lib/i18n";
    import {pieceBadges} from "./badges";
    import {
        allSelected, buildPicks, clearAll, initialSelection, isWithdrawable, selectAll, withdrawableCents,
        type Selection,
    } from "./selection";
    import {
        buildCreateReq, classifyCreateError, confirmBlocker, createQuoteController, quoteView, type CreateOutcome,
        type QuoteOutcome,
    } from "./quote";
    import {checkPayNowDetails} from "./validation";
    import {parsePieces, parseQuote, problemI18nKey, type ProblemLike} from "./problem";
    import QuotePanel from "./QuotePanel.svelte";

    export let initial: WithdrawalPiecesRes;

    let dialogOpen = false;
    let data: WithdrawalPiecesRes = initial;
    let selection: Selection = initialSelection(data.pieces);
    let loadingPieces = false;
    let piecesFailed = false;

    // quote ---------------------------------------------------------------
    const ctl = createQuoteController({
        request: async (picks): Promise<QuoteOutcome> =>
            await toResult(() => $api.vWithdrawalQuoteCreate("1.0", {picks}), $_('withdrawals.pieces.quote.failed', {locale: $lang}))
                .match({
                    ok: (q): QuoteOutcome => {
                        const parsed = parseQuote(q);
                        return parsed
                            ? {kind: 'quote', quote: parsed}
                            : {kind: 'problem', problem: {detail: $_('withdrawals.pieces.quote.failed', {locale: $lang}), status: 0}};
                    },
                    err: (e): QuoteOutcome => ({kind: 'problem', problem: e as ProblemLike}),
                }),
    });
    const quoteState = ctl.state;
    onDestroy(() => ctl.destroy());

    // a quote is only valid for the exact picks it priced: re-quote on any change
    let lastKey = "";
    let adoptedKey: string | null = null;
    $: built = buildPicks(data.pieces, selection);
    $: hasPickErrors = Object.keys(built.errors).length > 0;
    $: syncQuote(dialogOpen, built.key, hasPickErrors, built.picks);
    function syncQuote(open: boolean, key: string, errors: boolean, picks: typeof built.picks) {
        const k = open && !errors ? key : "";
        if (k === lastKey) return;
        lastKey = k;
        if (k !== adoptedKey) awaitingReconfirm = false;
        ctl.update(k === "" ? [] : picks);
    }

    // PayNow details (only when the quote needs them) ----------------------
    let payName = "";
    let payPhone = "";
    let nameTouched = false;
    let phoneTouched = false;
    $: details = checkPayNowDetails(payName, payPhone);
    $: quote = $quoteState.status === "ready" ? $quoteState.quote : null;
    $: view = quote ? quoteView(quote) : null;
    $: needsDetails = quote?.needsPayNowDetails === true && $quoteState.picksKey === built.key;

    // confirm ----------------------------------------------------------------
    let submitting = false;
    let locked = false;
    let awaitingReconfirm = false;
    let reconfirmed = false;
    let rejected: ProblemLike | null = null;
    let now = new Date();
    let clock: ReturnType<typeof setInterval> | undefined;
    $: if (dialogOpen && clock === undefined) clock = setInterval(() => (now = new Date()), 15000);
    $: if (!dialogOpen && clock !== undefined) { clearInterval(clock); clock = undefined; }
    onDestroy(() => clock !== undefined && clearInterval(clock));

    $: blocker = confirmBlocker({
        picksKey: built.key, hasPickErrors, quote: $quoteState, detailsValid: !needsDetails || details.ok,
        submitting, locked, awaitingReconfirm, reconfirmed, now,
    });

    async function loadPieces() {
        loadingPieces = true;
        piecesFailed = false;
        await toResult(() => $api.vWithdrawalPiecesDetail("1.0", undefined, {cache: "no-store"}), $_('withdrawals.pieces.loadFailed', {locale: $lang}))
            .match({
                ok: (res) => {
                    const parsed = parsePieces(res);
                    if (!parsed) { piecesFailed = true; return; }
                    data = parsed;
                    selection = initialSelection(parsed.pieces);
                },
                err: (e) => { console.error(e); piecesFailed = true; },
            });
        loadingPieces = false;
    }

    function onOpenChange(open: boolean) {
        if (!open) return;
        submitting = false;
        locked = false;
        // never reuse the previous opening's picks or quote
        selection = initialSelection(data.pieces);
        awaitingReconfirm = false;
        reconfirmed = false;
        adoptedKey = null;
        rejected = null;
        payName = payPhone = "";
        nameTouched = phoneTouched = false;
        lastKey = "";
        void loadPieces();
    }

    async function confirm() {
        if (blocker === "quoteExpired") { ctl.refresh(); return; }
        if (blocker != null || $quoteState.status !== "ready") return;
        const q: WithdrawalQuoteRes = $quoteState.quote;
        const picks = built.picks;
        const req = buildCreateReq(picks, q, details.value);
        submitting = true;
        rejected = null;
        const outcome: CreateOutcome = await toResult(() => $api.vWithdrawalPiecesCreate("1.0", req), $_('withdrawals.create.failed', {locale: $lang}))
            .match({
                ok: (): CreateOutcome => ({kind: 'created'}),
                err: (e): CreateOutcome => classifyCreateError(e as ProblemLike),
            });
        submitting = false;
        switch (outcome.kind) {
            case 'created':
                toast.info($_('withdrawals.pieces.created', {locale: $lang, values: {amount: formatMoney(q.totalNet, $lang)}}));
                dialogOpen = false;
                invalidateAll();
                break;
            case 'quoteChanged':
                // never submit the new amounts on the user's behalf: show them and ask again
                adoptedKey = built.key;
                ctl.adopt(picks, outcome.quote);
                awaitingReconfirm = true;
                reconfirmed = false;
                break;
            case 'quoteChangedNoQuote':
                awaitingReconfirm = true;
                reconfirmed = false;
                adoptedKey = built.key;
                ctl.refresh();
                break;
            case 'rejected':
                rejected = outcome.problem;
                if (outcome.problem.status !== 409) void loadPieces();
                break;
            case 'ambiguous':
                // the request may have gone through: lock, then let the user check their list
                locked = true;
                rejected = outcome.problem;
                invalidateAll();
                break;
        }
    }

    const setChecked = (id: string, checked: boolean) => (selection = {...selection, [id]: {...selection[id], checked}});
    const setAmount = (id: string, amountText: string) => (selection = {...selection, [id]: {...selection[id], amountText}});
    $: everything = allSelected(data.pieces, selection);
    $: anyWithdrawable = data.pieces.some(isWithdrawable);
    $: problemText = rejected ? ((k) => (k ? $_(k, {locale: $lang}) : (rejected?.detail ?? $_('withdrawals.create.failed', {locale: $lang}))))(problemI18nKey(rejected)) : null;
</script>

<Dialog.Root bind:open={dialogOpen} {onOpenChange}>
    <Dialog.Trigger class="w-full max-w-80 {buttonVariants({ variant: 'default' })}">
        {$_('withdrawals.create.trigger', {locale: $lang})}
    </Dialog.Trigger>
    <Dialog.Content class="max-h-full overflow-y-auto sm:max-w-2xl">
        <Dialog.Header>
            <Dialog.Title>{$_('withdrawals.pieces.title', {locale: $lang})}</Dialog.Title>
            <Dialog.Description>
                <div class="flex flex-col gap-4">
                    <p class="text-justify py-2">{$_('withdrawals.pieces.intro', {locale: $lang})}</p>

                    {#if piecesFailed}
                        <Alert.Root>
                            <AlertTriangle class="h-4 w-4"/>
                            <Alert.Title>{$_('withdrawals.pieces.loadFailed', {locale: $lang})}</Alert.Title>
                            <Alert.Description>
                                <Button variant="outline" size="sm" on:click={loadPieces}>{$_('actions.retry', {locale: $lang})}</Button>
                            </Alert.Description>
                        </Alert.Root>
                    {/if}
                    {#if !data.verified}
                        <Alert.Root data-testid="unverified-note">
                            <AlertTriangle class="h-4 w-4"/>
                            <Alert.Description>{$_('withdrawals.pieces.unverifiedNote', {locale: $lang})}</Alert.Description>
                        </Alert.Root>
                    {/if}

                    {#if loadingPieces}
                        <div class="flex items-center gap-2 text-sm text-muted-foreground">
                            <LucideLoader class="h-4 w-4 animate-spin"/>
                            {$_('withdrawals.pieces.loading', {locale: $lang})}
                        </div>
                    {/if}

                    {#if data.pieces.length === 0}
                        <p class="text-sm">{$_('withdrawals.pieces.none', {locale: $lang})}</p>
                    {:else}
                        <div class="flex items-center justify-between gap-2">
                            <label class="flex items-center gap-2 text-sm text-foreground">
                                <input type="checkbox" checked={everything} disabled={!anyWithdrawable}
                                       data-testid="select-all"
                                       on:change={(e) => (selection = e.currentTarget.checked ? selectAll(data.pieces, selection) : clearAll(selection))}/>
                                {$_('withdrawals.pieces.selectAll', {locale: $lang})}
                            </label>
                            <span class="text-sm text-muted-foreground">
                                {$_('withdrawals.pieces.balance', {locale: $lang, values: {amount: formatMoney(data.totals.available, $lang)}})}
                            </span>
                        </div>
                        <ul class="flex flex-col gap-2" data-testid="pieces">
                            {#each data.pieces as p (p.id)}
                                {@const ok = isWithdrawable(p)}
                                {@const err = built.errors[p.id]}
                                {@const badges = pieceBadges(p)}
                                <li class="rounded-lg border p-3 flex flex-col gap-2 {ok ? '' : 'opacity-60'}" data-testid="piece-{p.id}">
                                    <div class="flex flex-wrap items-start justify-between gap-2">
                                        <label class="flex items-center gap-2 font-medium text-foreground">
                                            <input type="checkbox" disabled={!ok} checked={selection[p.id]?.checked === true}
                                                   on:change={(e) => setChecked(p.id, e.currentTarget.checked)}/>
                                            {formatMoney(p.available, $lang)}
                                            <span class="text-xs font-normal text-muted-foreground">
                                                {$_('withdrawals.pieces.depositedOn', {locale: $lang, values: {date: formatDate(p.createdAt, $lang)}})}
                                            </span>
                                        </label>
                                        <div class="flex flex-col gap-1 items-end">
                                            {#each badges as b}
                                                <Badge variant="outline" class="max-w-full whitespace-normal text-left">
                                                    {#if b.kind === 'card'}
                                                        <CreditCard class="h-3 w-3 mr-1 shrink-0"/>
                                                        {$_(b.key, {locale: $lang, values: b.values})}
                                                    {:else if b.kind === 'payNow'}
                                                        <Smartphone class="h-3 w-3 mr-1 shrink-0"/>
                                                        {$_(b.key, {locale: $lang, values: {reason: $_(b.reasonKey, {locale: $lang})}})}
                                                    {:else}
                                                        {$_(b.key, {locale: $lang})}
                                                    {/if}
                                                    {#if badges.length > 1}
                                                        <span class="ml-1 text-muted-foreground">({formatMoney(b.amount, $lang)})</span>
                                                    {/if}
                                                </Badge>
                                            {/each}
                                        </div>
                                    </div>
                                    {#if p.cardAmount > 0 && p.cardRailUntil}
                                        <p class="text-xs text-muted-foreground">
                                            {$_('withdrawals.pieces.cardUntil', {locale: $lang, values: {date: formatDate(p.cardRailUntil, $lang)}})}
                                        </p>
                                    {/if}
                                    {#if ok && selection[p.id]?.checked}
                                        <div class="flex items-center gap-2">
                                            <span class="text-lg">S$</span>
                                            <Input inputmode="decimal" autocomplete="off" class="max-w-40"
                                                   aria-label={$_('withdrawals.pieces.amountLabel', {locale: $lang})}
                                                   aria-invalid={err != null}
                                                   value={selection[p.id]?.amountText}
                                                   on:input={(e) => setAmount(p.id, e.currentTarget.value)}/>
                                            <span class="text-xs text-muted-foreground">
                                                {$_('withdrawals.pieces.upTo', {locale: $lang, values: {max: formatMoney(withdrawableCents(p) / 100, $lang)}})}
                                            </span>
                                        </div>
                                        {#if err}
                                            <p class="text-xs text-destructive" role="alert">{$_(`withdrawals.pieces.amountError.${err}`, {locale: $lang})}</p>
                                        {/if}
                                    {/if}
                                </li>
                            {/each}
                        </ul>
                    {/if}

                    {#if built.key !== ''}
                        <QuotePanel state={$quoteState} picksKey={built.key} {now}
                                    on:retry={() => ctl.refresh()}/>
                    {/if}

                    {#if awaitingReconfirm}
                        <Alert.Root data-testid="quote-changed">
                            <AlertTriangle class="h-4 w-4"/>
                            <Alert.Title>{$_('withdrawals.pieces.changed.title', {locale: $lang})}</Alert.Title>
                            <Alert.Description>
                                <p>{$_('withdrawals.pieces.changed.body', {locale: $lang})}</p>
                                <label class="flex items-center gap-2 mt-2 text-foreground">
                                    <input type="checkbox" bind:checked={reconfirmed} data-testid="reconfirm"/>
                                    {$_('withdrawals.pieces.changed.ack', {locale: $lang})}
                                </label>
                            </Alert.Description>
                        </Alert.Root>
                    {/if}

                    {#if needsDetails}
                        <div class="flex flex-col gap-3" data-testid="paynow-details">
                            <p class="text-sm font-medium text-foreground">{$_('withdrawals.pieces.details.title', {locale: $lang})}</p>
                            <div class="flex flex-col gap-1">
                                <label for="pn-name" class="text-sm text-foreground">{$_('withdrawals.pieces.details.name', {locale: $lang})}</label>
                                <Input id="pn-name" autocomplete="off" maxlength={200} bind:value={payName}
                                       on:blur={() => (nameTouched = true)} aria-invalid={nameTouched && details.errors.name != null}/>
                                <p class="text-xs text-muted-foreground">{$_('withdrawals.pieces.details.nameHint', {locale: $lang})}</p>
                                {#if nameTouched && details.errors.name}
                                    <p class="text-xs text-destructive" role="alert">{$_(`withdrawals.approve.payeeError.${details.errors.name}`, {locale: $lang})}</p>
                                {/if}
                            </div>
                            <div class="flex flex-col gap-1">
                                <label for="pn-phone" class="text-sm text-foreground">{$_('withdrawals.pieces.details.phone', {locale: $lang})}</label>
                                <Input id="pn-phone" inputmode="tel" autocomplete="tel" bind:value={payPhone}
                                       on:blur={() => (phoneTouched = true)} aria-invalid={phoneTouched && details.errors.phone != null}/>
                                {#if phoneTouched && details.errors.phone}
                                    <p class="text-xs text-destructive" role="alert">{$_(`withdrawals.pieces.details.phoneError.${details.errors.phone}`, {locale: $lang})}</p>
                                {/if}
                            </div>
                        </div>
                    {/if}

                    {#if problemText}
                        <p class="text-sm text-destructive" role="alert" data-testid="create-problem">{problemText}</p>
                    {/if}
                    {#if locked}
                        <p class="text-sm text-destructive" role="alert" data-testid="create-locked">{$_('withdrawals.pieces.ambiguous', {locale: $lang})}</p>
                    {/if}

                    <Button class="my-2" on:click={confirm} disabled={blocker != null && blocker !== 'quoteExpired'}
                            data-testid="confirm">
                        {#if submitting}
                            <LucideLoader class="mr-2 h-4 w-4 animate-spin"/>
                        {/if}
                        {#if blocker === 'quoteExpired'}
                            {$_('withdrawals.pieces.refreshQuote', {locale: $lang})}
                        {:else if awaitingReconfirm}
                            {$_('withdrawals.pieces.confirmChanged', {locale: $lang})}
                        {:else}
                            {$_('withdrawals.pieces.confirm', {locale: $lang})}
                        {/if}
                    </Button>
                </div>
            </Dialog.Description>
        </Dialog.Header>
    </Dialog.Content>
</Dialog.Root>
