<script lang="ts">
    /**
     * The pick-pieces withdraw screen (contract v1.6): choose how much of each
     * deposit to take out, see a live quote, confirm. Cards are refunded to the
     * card that paid; the rest goes by PayNow. Every figure shown comes from the
     * server's pieces/quote; this component only formats and gates.
     *
     * Money safety: a quote hash is only sent with the exact picks it priced and
     * is re-checked against the clock and the screen at click time; one create
     * at a time (lock outlives the dialog); a lost response locks creating until
     * the customer has checked their withdrawals list.
     */
    import {onDestroy} from "svelte";
    import {Button, buttonVariants} from "$lib/components/ui/button";
    //@ts-ignore
    import * as Dialog from "$lib/components/ui/dialog";
    //@ts-ignore
    import * as Alert from "$lib/components/ui/alert";
    import {Input} from "$lib/components/ui/input";
    import {Badge} from "$lib/components/ui/badge";
    import {api} from "../../../../../store";
    import {toast} from "svelte-sonner";
    import {invalidateAll} from "$app/navigation";
    import type {CreatePiecesWithdrawalReq, WithdrawalPickReq, WithdrawalPiecesRes, WithdrawalQuoteRes} from "$lib/api/core/data-contracts";
    import {AlertTriangle, CreditCard, LucideLoader, Smartphone} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatDate} from "$lib/i18n";
    import {pieceBadges} from "./badges";
    import {
        allSelected, buildPicks, clearAll, initialSelection, isWithdrawable, reconcileSelection, selectAll,
        withdrawableCents, type Selection,
    } from "./selection";
    import {
        buildCreateReq, classifyCreateError, confirmBlocker, createQuoteController, type CreateOutcome,
        type QuoteOutcome,
    } from "./quote";
    import {checkPayNowDetails} from "./validation";
    import {parseCreated, parsePieces, parseQuote, problemCode, problemI18nKey, type ProblemLike} from "./problem";
    import {callPieces} from "./call";
    import {createLock, newClientRequestId, retryUnresolvedCreate, runCreate} from "./create-lock";
    import {CARD_UNKNOWN_KEY} from "./badges";
    import QuotePanel from "./QuotePanel.svelte";

    export let initial: WithdrawalPiecesRes;

    let dialogOpen = false;
    let data: WithdrawalPiecesRes = initial;
    let selection: Selection = initialSelection(data.pieces);
    // the listing must be freshly loaded and valid before anything can be picked or sent
    let listingReady = false;
    let loadingPieces = false;
    let piecesFailed: ProblemLike | null = null;
    let loadGeneration = 0;
    // a balance-changed reload that failed is retried with the SAME picks kept
    let retryKeep = false;
    let retrySelection: Selection | null = null;

    // quote ---------------------------------------------------------------
    const ctl = createQuoteController({
        request: async (picks): Promise<QuoteOutcome> => {
            const r = await callPieces(() => $api.vWithdrawalQuoteCreate("1.0", {picks}), $_('withdrawals.pieces.quote.failed', {locale: $lang}));
            if (r.kind === 'problem') return {kind: 'problem', problem: r.problem};
            const parsed = parseQuote(r.data, picks);
            return parsed
                ? {kind: 'quote', quote: parsed}
                : {kind: 'problem', problem: {detail: $_('withdrawals.pieces.quote.failed', {locale: $lang}), status: 0}};
        },
    });
    const quoteState = ctl.state;
    onDestroy(() => ctl.destroy());

    // a quote is only valid for the exact picks it priced: re-quote on any change
    let lastKey = "";
    let adoptedKey: string | null = null;
    $: built = buildPicks(data.pieces, selection);
    $: hasPickErrors = Object.keys(built.errors).length > 0;
    $: syncQuote(dialogOpen && listingReady, built.key, hasPickErrors, built.picks);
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
    $: needsDetails = quote?.needsPayNowDetails === true && $quoteState.picksKey === built.key;

    // confirm ----------------------------------------------------------------
    // the create lock lives outside this dialog: closing/reopening never resets it
    $: submitting = $createLock === 'busy';
    $: locked = $createLock === 'unknown' || $createLock === 'resolving';
    let awaitingReconfirm = false;
    // the acknowledgment belongs to ONE quote: a new quote (refresh, new picks) needs a new tick
    let ackedHash: string | null = null;
    // ...and to the beneficiary shown with it: editing the name or number needs a new tick
    $: ackKey = quote ? `${quote.quoteHash}|${details.value?.payNowFullName ?? ''}|${details.value?.payNowPhone ?? ''}` : null;
    $: reconfirmed = ackKey != null && ackedHash === ackKey;
    let noticeKind: 'quote' | 'selection' = 'quote';
    let rejected: ProblemLike | null = null;
    let now = new Date();
    let clock: ReturnType<typeof setInterval> | undefined;
    $: if (dialogOpen && clock === undefined) clock = setInterval(() => (now = new Date()), 15000);
    $: if (!dialogOpen && clock !== undefined) { clearInterval(clock); clock = undefined; }
    onDestroy(() => clock !== undefined && clearInterval(clock));

    // one place decides: the button reads it reactively, and confirm() re-runs it with the real clock
    function computeBlocker(
        ready: boolean, key: string, pickErrors: boolean, qs: typeof $quoteState, detailsNeeded: boolean,
        detailsOk: boolean, busy: boolean, isLocked: boolean, awaiting: boolean, acked: boolean, at: Date,
    ) {
        return confirmBlocker({
            listingReady: ready, picksKey: key, hasPickErrors: pickErrors, quote: qs,
            detailsValid: !detailsNeeded || detailsOk, submitting: busy, locked: isLocked,
            awaitingReconfirm: awaiting, reconfirmed: acked, now: at,
        });
    }
    $: blocker = computeBlocker(listingReady, built.key, hasPickErrors, $quoteState, needsDetails, details.ok, submitting, locked, awaitingReconfirm, reconfirmed, now);

    async function loadPieces(opts: {keepPicks?: boolean} = {}) {
        const generation = ++loadGeneration;
        const previous = opts.keepPicks && retrySelection ? retrySelection : selection;
        if (opts.keepPicks) retrySelection = previous;
        loadingPieces = true;
        listingReady = false;
        piecesFailed = null;
        const r = await callPieces(() => $api.vWithdrawalPiecesDetail("1.0", undefined, {cache: "no-store"}), $_('withdrawals.pieces.loadFailed', {locale: $lang}));
        if (generation !== loadGeneration) return;
        loadingPieces = false;
        if (r.kind === 'problem') {
            console.error(r.problem);
            piecesFailed = r.problem;
            retryKeep = opts.keepPicks === true;
            return;
        }
        const parsed = parsePieces(r.data);
        if (!parsed) {
            piecesFailed = {detail: $_('withdrawals.pieces.loadFailed', {locale: $lang}), status: 0};
            retryKeep = opts.keepPicks === true;
            return;
        }
        data = parsed;
        if (opts.keepPicks) {
            // the balance changed under the customer: keep what is still valid, clamp the rest, ask again
            selection = reconcileSelection(previous, parsed.pieces);
            adoptedKey = buildPicks(parsed.pieces, selection).key;
            noticeKind = 'selection';
            awaitingReconfirm = true;
            ackedHash = null;
        } else {
            selection = initialSelection(parsed.pieces);
        }
        retryKeep = false;
        retrySelection = null;
        listingReady = true;
    }

    function onOpenChange(open: boolean) {
        if (!open) return;
        // the create lock is deliberately NOT touched here
        awaitingReconfirm = false;
        ackedHash = null;
        adoptedKey = null;
        rejected = null;
        payName = payPhone = "";
        nameTouched = phoneTouched = false;
        lastKey = "";
        selection = initialSelection(data.pieces);
        void loadPieces();
    }

    async function confirm() {
        // decide again with the real clock and what is on screen right now
        const at = new Date();
        const b = computeBlocker(listingReady, built.key, hasPickErrors, $quoteState, needsDetails, details.ok, submitting, locked, awaitingReconfirm, reconfirmed, at);
        if (b === "quoteExpired") { ctl.refresh(); return; }
        if (b != null || $quoteState.status !== "ready") return;
        const q: WithdrawalQuoteRes = $quoteState.quote;
        const picks = built.picks;
        const submittedKey = built.key;
        // one fresh idempotency key per user-initiated create: a lost answer is retried with the SAME key and body
        const req = buildCreateReq(picks, q, details.value, newClientRequestId());
        rejected = null;
        const outcome = await runCreate({req, totalGross: q.totalGross}, r => sendCreate(r, q.totalGross, picks));
        switch (outcome.kind) {
            case 'locked':
                break;
            case 'created':
                toast.info($_('withdrawals.pieces.created', {locale: $lang, values: {amount: formatMoney(q.totalNet, $lang)}}));
                dialogOpen = false;
                invalidateAll();
                break;
            case 'quoteChanged':
                // never submit the new amounts on the customer's behalf: show them and ask again.
                // Only if the screen still shows the picks that were submitted.
                if (built.key === submittedKey) {
                    adoptedKey = submittedKey;
                    ctl.adopt(picks, outcome.quote);
                    noticeKind = 'quote';
                    awaitingReconfirm = true;
                    ackedHash = null;
                }
                break;
            case 'quoteChangedNoQuote':
                if (built.key === submittedKey) {
                    adoptedKey = submittedKey;
                    noticeKind = 'quote';
                    awaitingReconfirm = true;
                    ackedHash = null;
                    ctl.refresh();
                }
                break;
            case 'rejected':
                if (['amount_exceeds_available', 'piece_not_withdrawable', 'piece_not_found'].includes(problemCode(outcome.problem) ?? '')) {
                    // the balance changed under the customer: reload, keep valid picks, require re-confirm
                    void loadPieces({keepPicks: true});
                } else {
                    rejected = outcome.problem;
                }
                break;
            case 'ambiguous':
                // the request may have gone through: locked until the customer checks their list
                rejected = outcome.problem;
                invalidateAll();
                break;
        }
    }

    // send one create and classify the answer. 200 (an idempotent replay) and 201 are both "created", but only
    // for a body that really is THIS withdrawal (same quote, same total); anything else is a lost answer.
    async function sendCreate(req: CreatePiecesWithdrawalReq, totalGross: number, picks: readonly WithdrawalPickReq[]): Promise<CreateOutcome> {
        const r = await callPieces(() => $api.vWithdrawalPiecesCreate("1.0", req), $_('withdrawals.create.failed', {locale: $lang}));
        if (r.kind === 'problem') return classifyCreateError(r.problem, picks);
        const ok = (r.status === 200 || r.status === 201) && parseCreated(r.data, {quoteHash: req.quoteHash, totalGross, status: undefined});
        return ok ? {kind: 'created'} : {kind: 'ambiguous', problem: {status: 0, detail: $_('withdrawals.create.failed', {locale: $lang})}};
    }

    // a lost answer: send the very same request again; the server returns the original withdrawal or handles it once
    async function retryLost() {
        const out = await retryUnresolvedCreate((req, p) => sendCreate(req, p.totalGross, req.picks));
        if (out.kind === 'created') {
            toast.info($_('withdrawals.pieces.reconcile.created', {locale: $lang}));
            dialogOpen = false;
            invalidateAll();
        } else if (out.kind === 'ambiguous') {
            toast.error($_('withdrawals.pieces.reconcile.failed', {locale: $lang}));
        } else if (out.kind !== 'locked' && out.kind !== 'nothing') {
            // refused for real (nothing was reserved): start again from a fresh listing
            toast.info($_('withdrawals.pieces.reconcile.none', {locale: $lang}));
            void loadPieces();
        }
    }

    const setChecked = (id: string, checked: boolean) => (selection = {...selection, [id]: {...selection[id], checked}});
    const setAmount = (id: string, amountText: string) => (selection = {...selection, [id]: {...selection[id], amountText}});
    $: everything = allSelected(data.pieces, selection);
    $: anyWithdrawable = data.pieces.some(isWithdrawable);
    $: editable = listingReady && !submitting && !locked;
    $: problemText = rejected ? ((k) => (k ? $_(k, {locale: $lang}) : (rejected?.detail ?? $_('withdrawals.create.failed', {locale: $lang}))))(problemI18nKey(rejected)) : null;
    $: failedText = piecesFailed ? ((k) => $_(k ?? 'withdrawals.pieces.loadFailed', {locale: $lang}))(problemI18nKey(piecesFailed)) : null;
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
                        <Alert.Root data-testid="pieces-failed">
                            <AlertTriangle class="h-4 w-4"/>
                            <Alert.Title>{failedText}</Alert.Title>
                            <Alert.Description>
                                <Button variant="outline" size="sm" on:click={() => loadPieces({keepPicks: retryKeep})}>{$_('actions.retry', {locale: $lang})}</Button>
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

                    {#if !listingReady}
                        <!-- nothing can be picked until a fresh, valid listing is in -->
                    {:else if data.pieces.length === 0}
                        <p class="text-sm">{$_('withdrawals.pieces.none', {locale: $lang})}</p>
                    {:else}
                        <div class="flex items-center justify-between gap-2">
                            <label class="flex items-center gap-2 text-sm text-foreground">
                                <input type="checkbox" checked={everything} disabled={!anyWithdrawable || !editable}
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
                                            <input type="checkbox" disabled={!ok || !editable} checked={selection[p.id]?.checked === true}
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
                                                        {$_(b.key, {locale: $lang, values: {card: b.values.card || $_(CARD_UNKNOWN_KEY, {locale: $lang})}})}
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
                                                   aria-invalid={err != null} disabled={!editable}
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
                                <p>{$_(noticeKind === 'selection' ? 'withdrawals.pieces.changed.selection' : 'withdrawals.pieces.changed.body', {locale: $lang})}</p>
                                <label class="flex items-center gap-2 mt-2 text-foreground">
                                    <input type="checkbox" checked={reconfirmed} disabled={!editable || quote == null} data-testid="reconfirm"
                                           on:change={(e) => (ackedHash = e.currentTarget.checked ? ackKey : null)}/>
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
                                <Input id="pn-name" autocomplete="off" maxlength={200} bind:value={payName} disabled={!editable}
                                       on:blur={() => (nameTouched = true)} aria-invalid={nameTouched && details.errors.name != null}/>
                                <p class="text-xs text-muted-foreground">{$_('withdrawals.pieces.details.nameHint', {locale: $lang})}</p>
                                {#if nameTouched && details.errors.name}
                                    <p class="text-xs text-destructive" role="alert">{$_(`withdrawals.approve.payeeError.${details.errors.name}`, {locale: $lang})}</p>
                                {/if}
                            </div>
                            <div class="flex flex-col gap-1">
                                <label for="pn-phone" class="text-sm text-foreground">{$_('withdrawals.pieces.details.phone', {locale: $lang})}</label>
                                <Input id="pn-phone" inputmode="tel" autocomplete="tel" bind:value={payPhone} disabled={!editable}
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
                        <div class="flex flex-col gap-2" data-testid="create-locked">
                            <p class="text-sm text-destructive" role="alert">{$_('withdrawals.pieces.ambiguous', {locale: $lang})}</p>
                            <div class="flex flex-wrap gap-2">
                                <Button variant="outline" size="sm" href="/withdrawals" data-testid="view-list">{$_('withdrawals.pieces.viewList', {locale: $lang})}</Button>
                                <Button variant="outline" size="sm" on:click={retryLost} disabled={$createLock === 'resolving'} data-testid="retry-lost">{$_('withdrawals.pieces.retryLost', {locale: $lang})}</Button>
                            </div>
                        </div>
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
