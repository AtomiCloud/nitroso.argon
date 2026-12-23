<script lang="ts">
    import {viewerTz} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    /**
     * The withdraw screen. With zinc #125 it is TWO choices: "Back to card" (zinc splits the amount over every card
     * payment, one refund per payment, each to its own payment; the breakdown is shown BEFORE confirm) and PayNow.
     * An older zinc without `allCards` gets the screen below unchanged.
     *
     * Contract v2.0, single-source withdrawals: one row per card the
     * customer paid with ("up to S$X back to this card") and one PayNow row. The customer picks
     * ONE row, enters an amount up to that row's available, sees the quote (fee and net) and
     * confirms. PayNow needs the legal name registered with PayNow and the PayNow mobile number.
     * zinc allocates the pieces inside the source; every figure shown comes from the server.
     *
     * Money safety (kept from the v1 screen): a quote hash is only sent with the exact source and
     * amount it priced, re-checked against the clock and the screen at click time; one create at a
     * time (the lock outlives the dialog); a create whose answer is unclear (5xx, network, empty or
     * unreadable body) is never treated as done or as an error to throw: the customer is told
     * nothing was withdrawn and can try again, which re-sends the SAME request (same
     * clientRequestId), so the server answers with the original withdrawal or makes it once.
     */
    import {createEventDispatcher, onDestroy, tick} from "svelte";
    import {Button} from "$lib/components/ui/button";
    import BottomSheet from "$lib/components/core/BottomSheet.svelte";
    import AmountKeypad from "../../Wallets/keypad/AmountKeypad.svelte";
    import {formatSgd} from "../../Wallets/keypad/amount";
    import {CHOICE_AMOUNT, LINE_AMOUNT, ROW_AMOUNT} from "../../Wallets/money-type";
    //@ts-ignore
    import * as Alert from "$lib/components/ui/alert";
    import {Input} from "$lib/components/ui/input";
    import {api} from "../../../../../store";
    import {toast} from "svelte-sonner";
    import {invalidateAll} from "$app/navigation";
    import type {CreateSourceWithdrawalReq, WithdrawalQuoteRes, WithdrawalSourcesRes} from "$lib/api/core/data-contracts";
    import {AlertTriangle, ChevronDown, CreditCard, Landmark, Lock, LucideLoader} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatEventDate} from "$lib/i18n";
    import {confirmBlocker, createQuoteController, type CreateOutcome, type QuoteOutcome} from "./quote";
    import {checkPayNowDetails} from "./validation";
    import {describeProblem, isDefinitiveRejection, isLegacyWithdrawalFallback, problemCode, problemI18nKey, type ProblemLike} from "./problem";
    import {resolveMinimum} from "../minimum";
    import {callPieces} from "./call";
    import {createLock, newClientRequestId, runCreate, syncCreateLock} from "./create-lock";
    import {classifyCreateCall} from "./create-send";
    import {CARD_UNKNOWN_KEY} from "./badges";
    import {
        ALL_CARDS_SOURCE, PAYNOW_SOURCE, STALE_SOURCE_CODES, hasAllCards, buildSourceCreateReq, checkSourceAmount, defaultSource, parseSourceQuote,
        parseSources, quoteMatchesRequest, confirmAction, sourceRequestKey, sourceRows, type SourceRequest,
    } from "./sources";
    import UnresolvedCreate from "./UnresolvedCreate.svelte";
    import QuotePanel from "./QuotePanel.svelte";
    import {boxMuted, boxTitle, quoteCard, refundCardTitle, sourceBoxes, splitLines, withdrawChips, type SourceBox, type Translate} from "./sheet";
    import {quoteView} from "./quote";

    export let initial: WithdrawalSourcesRes;
    /** the signed-in user's id: their unresolved create is kept under it */
    export let owner: string;
    syncCreateLock(owner);

    /** the sheet is open; bindable so the wallet header can open it */
    export let open = false;
    /** show the "Make a Withdrawal" button (the withdrawals page); the wallet home opens the sheet itself */
    export let showTrigger = true;
    let dialogOpen = false;
    // one opening = one fresh start (same reset as the old dialog's onOpenChange)
    $: if (open !== dialogOpen) {
        dialogOpen = open;
        onOpenChange(open);
    }
    function setOpen(v: boolean) {
        open = v;
    }
    let data: WithdrawalSourcesRes = initial;
    $: rows = sourceRows(data);
    // zinc #125: two choices (Back to card, PayNow) instead of one box per card
    $: twoChoices = hasAllCards(data);
    // the listing must be freshly loaded and valid before anything can be picked or sent
    let listingReady = false;
    let loadingSources = false;
    let sourcesFailed: ProblemLike | null = null;
    let loadGeneration = 0;

    // choice ---------------------------------------------------------------
    let selected: string | null = null;
    let amountText = "";
    let amountTouched = false;
    $: row = rows.find(r => r.key === selected && !r.disabled) ?? null;
    // zinc #115 sends the minimum with the listing; an older zinc falls back to 1.00
    $: minimum = resolveMinimum(data?.minWithdrawalAmount);
    $: amountCheck = row ? checkSourceAmount(amountText, row, minimum) : null;
    $: request = row && amountCheck && amountCheck.error == null ? ({source: row.key, amount: amountCheck.amount} satisfies SourceRequest) : null;
    $: requestKey = sourceRequestKey(request);
    $: hasAmountError = row != null && amountCheck?.error != null;

    // the sheet shows either the source boxes ("Withdraw from") or the amount for the chosen box
    let picking = false;
    $: boxes = sourceBoxes(rows, data);
    $: box = row ? boxes.find(b => b.key === row.key) ?? null : null;
    // a keypad press counts as touching the amount, as typing in the old input did
    let lastTyped = "";
    $: if (amountText !== lastTyped) {
        if (amountText !== "") amountTouched = true;
        lastTyped = amountText;
    }

    function choose(key: string) {
        const r = rows.find(x => x.key === key);
        if (!r || r.disabled || !editable) return;
        picking = false;
        void focusSummary();
        if (selected === key) return;
        selected = key;
        // NEVER prefill the balance: the amount starts empty and nothing is quoted until the customer types
        // (or clicks "Withdraw all"), so what is sent is always something they entered
        amountText = "";
        amountTouched = false;
        rejected = null;
    }

    // the focused button goes away when the view switches: move focus to its counterpart so Tab stays in the sheet
    async function focusSummary() {
        await tick();
        document.querySelector<HTMLElement>('[data-testid="source-summary"]')?.focus();
    }
    async function openPicker() {
        picking = true;
        await tick();
        document.querySelector<HTMLElement>(`[data-testid="source-${selected ?? ''}"]`)?.focus();
    }
    $: isWholeBalance = row != null && amountCheck != null && amountCheck.error == null && amountCheck.cents === row.availableCents;

    // quote ----------------------------------------------------------------
    const ctl = createQuoteController<SourceRequest>({
        keyOf: sourceRequestKey,
        request: async (req): Promise<QuoteOutcome> => {
            const failed = $_('withdrawals.pieces.quote.failed', {locale: $lang});
            const r = await callPieces(() => $api.vWithdrawalSourceQuoteCreate("1.0", {source: req.source, amount: req.amount}), failed);
            if (r.kind === 'problem') return {kind: 'problem', problem: r.problem};
            const parsed = parseSourceQuote(r.data, req);
            return parsed ? {kind: 'quote', quote: parsed} : {kind: 'problem', problem: {detail: failed, status: 0}};
        },
    });
    const quoteState = ctl.state;
    onDestroy(() => ctl.destroy());

    // a quote is only valid for the exact source + amount it priced: re-quote on any change
    let lastKey = "";
    let adoptedKey: string | null = null;
    $: syncQuote(dialogOpen && listingReady, requestKey, request);
    function syncQuote(open: boolean, key: string, req: SourceRequest | null) {
        const k = open ? key : "";
        if (k === lastKey) return;
        lastKey = k;
        if (k !== adoptedKey) awaitingReconfirm = false;
        ctl.update(k === "" ? null : req);
    }
    $: quote = $quoteState.status === "ready" && $quoteState.picksKey === requestKey ? $quoteState.quote : null;
    // the button states the QUOTE's rail and gross (what will be sent), only while it prices what is typed
    $: confirmText = quote && quoteMatchesRequest(quote, request) ? confirmLabel(confirmAction(quote), quote, $lang) : null;
    // ONE button stating the exact action: "Withdraw S$12.34 by PayNow" (the gross leaving the wallet) or
    // "Refund S$9.60 to Visa ending 0008" (what lands on the card). Both figures come from the quote.
    function confirmLabel(a: ReturnType<typeof confirmAction>, q: WithdrawalQuoteRes, locale: typeof $lang): string {
        if (a.rail === 'paynow') return $_('withdrawals.sheet.confirmPayNow', {locale, values: {amount: formatSgd(a.gross, locale)}});
        const src = q.source as {key?: string} | null | undefined;
        if (src?.key === ALL_CARDS_SOURCE) {
            // Back to card: one card named outright, several = "your cards" (the breakdown above says which)
            const lines = splitLines(q).filter(l => !l.absorbed);
            return lines.length === 1
                ? $_('withdrawals.sheet.confirmCard', {locale, values: {amount: formatSgd(a.net, locale), card: refundCardTitle(lines[0], tr(locale))}})
                : $_('withdrawals.sheet.confirmCards', {locale, values: {amount: formatSgd(a.net, locale)}});
        }
        const named = boxes.find(b => b.key === src?.key);
        return $_('withdrawals.sheet.confirmCard', {locale, values: {amount: formatSgd(a.net, locale), card: named ? boxName(named, locale) : cardName(quoteCard(q), locale)}});
    }
    function cardName(c: {brand: string; last4: string}, locale: typeof $lang): string {
        if (!c.last4) return c.brand || $_(CARD_UNKNOWN_KEY, {locale});
        return $_('withdrawals.sheet.cardName', {locale, values: {brand: c.brand || $_(CARD_UNKNOWN_KEY, {locale}), last4: c.last4}});
    }

    // box labels: the amount is the hero; "Visa via Google Pay" / "Visa ending 0008" / "PayNow" is the name; one muted line
    const tr = (locale: typeof $lang): Translate => (key, values) => $_(key, {locale, values});
    function boxName(b: SourceBox, locale: typeof $lang): string {
        return boxTitle(b, tr(locale));
    }
    function boxMutedLine(b: SourceBox, locale: typeof $lang, zone: string | null): string {
        return boxMuted(b, tr(locale), locale, zone);
    }
    // S$10 / 20 / 50 (off above what the box has) and Max = the whole box
    $: chips = row ? withdrawChips(row.availableCents).map(c => ({
        label: c.dollars === 'max' ? $_('withdrawals.sheet.max', {locale: $lang}) : formatSgd(c.dollars, $lang, {whole: true}),
        cents: c.cents,
        disabled: !c.enabled,
        testid: c.dollars === 'max' ? 'withdraw-all' : `withdraw-chip-${c.dollars}`,
    })) : [];
    // the short live quote under the amount: only while it prices exactly what is typed
    $: lineView = quote && quoteMatchesRequest(quote, request) ? quoteView(quote) : null;
    // Back to card: where each part goes, from the quote that prices exactly what is typed (shown before confirm)
    $: split = lineView && quote && row?.key === ALL_CARDS_SOURCE ? splitLines(quote) : [];

    // PayNow details: always asked on the PayNow row ---------------------------
    let payName = "";
    let payPhone = "";
    let nameTouched = false;
    let phoneTouched = false;
    $: needsDetails = row?.kind === 'paynow';
    $: details = checkPayNowDetails(payName, payPhone);

    // confirm ----------------------------------------------------------------
    $: submitting = $createLock === 'busy';
    $: locked = $createLock === 'unknown' || $createLock === 'resolving';
    $: editable = listingReady && !submitting && !locked;
    let awaitingReconfirm = false;
    // the acknowledgment belongs to ONE quote and the beneficiary shown with it
    let ackedHash: string | null = null;
    $: ackKey = quote ? `${quote.quoteHash}|${needsDetails ? `${details.value?.payNowFullName ?? ''}|${details.value?.payNowPhone ?? ''}` : ''}` : null;
    $: reconfirmed = ackKey != null && ackedHash === ackKey;
    let rejected: ProblemLike | null = null;
    let now = new Date();
    let clock: ReturnType<typeof setInterval> | undefined;
    $: if (dialogOpen && clock === undefined) clock = setInterval(() => (now = new Date()), 15000);
    $: if (!dialogOpen && clock !== undefined) { clearInterval(clock); clock = undefined; }
    onDestroy(() => clock !== undefined && clearInterval(clock));

    // one place decides: the button reads it reactively, and confirm() re-runs it with the real clock
    function computeBlocker(
        ready: boolean, key: string, amountError: boolean, qs: typeof $quoteState, detailsNeeded: boolean,
        detailsOk: boolean, busy: boolean, isLocked: boolean, awaiting: boolean, acked: boolean, at: Date,
        requestNow: SourceRequest | null,
    ) {
        const b = confirmBlocker({
            listingReady: ready, picksKey: key, hasPickErrors: amountError, quote: qs,
            detailsValid: !detailsNeeded || detailsOk, submitting: busy, locked: isLocked,
            awaitingReconfirm: awaiting, reconfirmed: acked, now: at,
        });
        // PayNow always needs the beneficiary, whatever the quote says
        if (b == null && detailsNeeded && !detailsOk) return 'detailsInvalid' as const;
        // what Confirm says and sends must be what was typed: the quote's gross has to equal the parsed amount
        if (b == null && !quoteMatchesRequest(qs.status === 'ready' ? qs.quote : null, requestNow)) return 'quoteStale' as const;
        return b;
    }
    $: blocker = computeBlocker(listingReady, requestKey, hasAmountError, $quoteState, needsDetails, details.ok, submitting, locked, awaitingReconfirm, reconfirmed, now, request);

    async function loadSources(opts: {keep?: boolean} = {}) {
        const generation = ++loadGeneration;
        loadingSources = true;
        listingReady = false;
        sourcesFailed = null;
        const failed = $_('withdrawals.pieces.loadFailed', {locale: $lang});
        const r = await callPieces(() => $api.vWithdrawalSourcesDetail("1.0", undefined, {cache: "no-store"}), failed);
        if (generation !== loadGeneration) return;
        loadingSources = false;
        const parsed = r.kind === 'ok' ? parseSources(r.data) : null;
        if (!parsed) {
            sourcesFailed = r.kind === 'problem' ? r.problem : {detail: failed, status: 0};
            if (r.kind === 'problem') console.error(r.problem);
            return;
        }
        data = parsed;
        const fresh = sourceRows(parsed);
        const still = fresh.find(x => x.key === selected && !x.disabled);
        if (opts.keep && still) {
            // the balance changed under the customer: keep the row and amount, re-quote, ask again
            const kept = checkSourceAmount(amountText, still, resolveMinimum(parsed.minWithdrawalAmount));
            amountTouched = true;
            adoptedKey = kept.error == null ? sourceRequestKey({source: still.key, amount: kept.amount}) : null;
            lastKey = "";
            awaitingReconfirm = adoptedKey != null;
            ackedHash = null;
        } else {
            // a fresh start (or the row went away): the amount is EMPTY, never the full balance
            selected = null;
            amountText = "";
            amountTouched = false;
            selected = defaultSource(fresh);
            // more than one box (blocked ones included, with their reason): ask where first
            picking = fresh.length > 1;
        }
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
        selected = null;
        amountText = "";
        picking = false;
        void loadSources();
    }

    async function confirm() {
        const at = new Date();
        const b = computeBlocker(listingReady, requestKey, hasAmountError, $quoteState, needsDetails, details.ok, submitting, locked, awaitingReconfirm, reconfirmed, at, request);
        if (b === "quoteExpired") { ctl.refresh(); return; }
        if (b != null || $quoteState.status !== "ready" || !request) return;
        const q: WithdrawalQuoteRes = $quoteState.quote;
        const submitted: SourceRequest = {...request};
        const submittedKey = requestKey;
        // one fresh idempotency key per customer-initiated create
        const req = buildSourceCreateReq(submitted, q, needsDetails ? details.value : null, newClientRequestId());
        if (!req) return;
        rejected = null;
        let outcome: Awaited<ReturnType<typeof runCreate>>;
        try {
            outcome = await runCreate(owner, {req, totalGross: q.totalGross}, r => sendCreate(r as CreateSourceWithdrawalReq, q.totalGross));
        } catch (e) {
            // never surface a thrown error: whatever happened, the lock and the retry below cover it
            console.error(e);
            outcome = {kind: 'ambiguous', problem: {status: 0}};
        }
        switch (outcome.kind) {
            case 'locked':
                break;
            case 'conflict':
                invalidateAll();
                break;
            case 'created':
                toast.info($_('withdrawals.pieces.created', {locale: $lang, values: {amount: formatMoney(q.totalNet, $lang)}}));
                setOpen(false);
                invalidateAll();
                break;
            case 'quoteChanged':
                // never submit the new amounts on the customer's behalf: show them and ask again
                if (requestKey === submittedKey) {
                    adoptedKey = submittedKey;
                    ctl.adopt(submitted, outcome.quote);
                    awaitingReconfirm = true;
                    ackedHash = null;
                }
                break;
            case 'quoteChangedNoQuote':
                if (requestKey === submittedKey) {
                    adoptedKey = submittedKey;
                    awaitingReconfirm = true;
                    ackedHash = null;
                    ctl.refresh();
                }
                break;
            case 'rejected':
                rejected = outcome.problem;
                // zinc #133: the handover to the classic form drops the typed amount: say nothing was withdrawn
                if (isLegacyWithdrawalFallback(outcome.problem)) toast.info($_('withdrawals.sources.failedSafe', {locale: $lang}));
                // the listing is out of date: reload it, keep the choice, require a new confirmation
                if (STALE_SOURCE_CODES.includes(problemCode(outcome.problem) ?? '')) void loadSources({keep: true});
                break;
            case 'ambiguous':
                // nothing is shown as created: the safe message + "try again" (same request) take over
                rejected = problemCode(outcome.problem) === 'wallet_busy' ? outcome.problem : null;
                invalidateAll();
                break;
        }
    }

    async function sendCreate(req: CreateSourceWithdrawalReq, totalGross: number): Promise<CreateOutcome> {
        const failed = $_('withdrawals.create.failed', {locale: $lang});
        const r = await callPieces(() => $api.vWithdrawalSourceCreate("1.0", req), failed);
        return classifyCreateCall(r, req, totalGross, (v) => parseSourceQuote(v, {source: req.source, amount: req.amount}), failed);
    }

    // zinc #133: the wallet's pieces cannot be built exactly: hand over to the classic form (same wallet)
    const dispatch = createEventDispatcher<{legacy: void}>();
    $: if (isLegacyWithdrawalFallback(sourcesFailed) || isLegacyWithdrawalFallback(rejected) || isLegacyWithdrawalFallback($quoteState.problem)) dispatch("legacy");
    $: problemText = rejected ? describeProblem(rejected, (k, values) => $_(k, {locale: $lang, values}), $_('withdrawals.create.failed', {locale: $lang})) : null;
    // only a DEFINITIVE refusal (a contract 4xx with its exact status) proves nothing was withdrawn
    $: definitivelyRefused = rejected != null && isDefinitiveRejection(rejected) && problemCode(rejected) !== 'wallet_busy';
    $: failedText = sourcesFailed ? $_(problemI18nKey(sourcesFailed) ?? 'withdrawals.pieces.loadFailed', {locale: $lang}) : null;
    $: anyAvailable = rows.some(r => !r.disabled);
</script>

{#if showTrigger}
    <Button class="w-full max-w-80" aria-haspopup="dialog" aria-expanded={dialogOpen} on:click={() => setOpen(true)}>
        {$_('withdrawals.create.trigger', {locale: $lang})}
    </Button>
{/if}

<BottomSheet open={dialogOpen}
             title={picking || !row ? $_('withdrawals.sheet.pickTitle', {locale: $lang}) : $_('withdrawals.sheet.title', {locale: $lang})}
             testid="withdraw-sheet"
             on:close={() => setOpen(false)}>
    {#if sourcesFailed}
        <Alert.Root data-testid="sources-failed">
            <AlertTriangle class="h-4 w-4"/>
            <Alert.Title>{failedText}</Alert.Title>
            <Alert.Description>
                <Button variant="outline" size="sm" class="min-h-11" on:click={() => loadSources()}>{$_('actions.retry', {locale: $lang})}</Button>
            </Alert.Description>
        </Alert.Root>
    {/if}
    {#if listingReady && !data.verified}
        <Alert.Root data-testid="unverified-note">
            <AlertTriangle class="h-4 w-4"/>
            <Alert.Description>{$_('withdrawals.pieces.unverifiedNote', {locale: $lang})}</Alert.Description>
        </Alert.Root>
    {/if}
    {#if loadingSources}
        <div class="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
            <LucideLoader class="h-4 w-4 animate-spin" aria-hidden="true"/>
            {$_('withdrawals.pieces.loading', {locale: $lang})}
        </div>
    {/if}

    {#if problemText}
        <div class="flex flex-col gap-1" role="alert">
            {#if definitivelyRefused}
                <p class="text-sm font-medium text-destructive" data-testid="create-failed-safe">{$_('withdrawals.sources.failedSafe', {locale: $lang})}</p>
            {/if}
            <p class="text-sm text-destructive" data-testid="create-problem">{problemText}</p>
        </div>
    {/if}
    <!-- shown on both views (boxes and amount): a lost or refused create must always be explained in the sheet -->
    <UnresolvedCreate {owner} on:created={() => setOpen(false)} on:refused={() => loadSources()}/>

    {#if !listingReady}
        <!-- nothing can be picked until a fresh, valid listing is in -->
    {:else if picking || !row}
        <!-- "Withdraw from": one box per card the customer paid with, then PayNow -->
        {#if !twoChoices}
            <p class="text-sm text-muted-foreground" data-testid="sources-explainer">{$_('withdrawals.sheet.boxesExplainer', {locale: $lang})}</p>
        {/if}
        {#if !anyAvailable}
            <p class="text-sm" data-testid="sources-none">{$_('withdrawals.pieces.none', {locale: $lang})}</p>
        {/if}
        <div class="flex flex-col {twoChoices ? 'gap-3' : 'gap-2'}" role="radiogroup" aria-label={$_('withdrawals.sources.pick', {locale: $lang})} data-testid="sources" data-choices={twoChoices ? 'two' : 'boxes'}>
            {#each boxes as b (b.key)}
                <button type="button" role="radio" aria-checked={selected === b.key} disabled={b.disabled || !editable}
                        data-testid="source-{b.key}"
                        class="flex {twoChoices ? 'min-h-24 p-4' : 'min-h-20 p-3'} w-full items-center gap-3 rounded-2xl border-[1.5px] text-left text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring {b.disabled
                            ? 'cursor-not-allowed border-dashed border-border bg-muted/40 text-muted-foreground'
                            : selected === b.key ? 'border-primary ring-1 ring-primary' : 'border-border hover:bg-muted/60'}"
                        on:click={() => choose(b.key)}>
                    <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl {b.disabled ? 'bg-muted' : b.kind === 'card' ? 'bg-blue-50 text-blue-900 dark:bg-blue-950 dark:text-blue-200' : 'bg-violet-50 text-violet-800 dark:bg-violet-950 dark:text-violet-200'}" aria-hidden="true">
                        {#if b.kind === 'card'}<CreditCard class="h-5 w-5"/>{:else}<Landmark class="h-5 w-5"/>{/if}
                    </span>
                    <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span class="{twoChoices ? CHOICE_AMOUNT : ROW_AMOUNT} {b.disabled ? 'text-muted-foreground' : ''}" data-testid="source-amount-{b.key}">{formatSgd(b.available, $lang)}</span>
                        <span class="text-sm font-semibold" data-testid="source-name-{b.key}">{boxName(b, $lang)}</span>
                        {#if b.disabled}
                            <span class="text-xs text-amber-700 dark:text-amber-400" data-testid="source-disabled-{b.key}">
                                {$_(b.kind === 'card' ? 'withdrawals.sources.emptyCard' : 'withdrawals.sources.emptyPayNow', {locale: $lang})}
                            </span>
                        {:else}
                            <span class="text-xs text-muted-foreground" data-testid="source-sub-{b.key}">{#if b.firstTopUpAt || b.availableUntil}<EventTime value={b.firstTopUpAt ?? b.availableUntil} reserve={boxMutedLine(b, $lang, null)}>{boxMutedLine(b, $lang, $viewerTz)}</EventTime>{:else}{boxMutedLine(b, $lang, $viewerTz)}{/if}</span>
                            {#if b.via}
                                <span class="text-xs text-muted-foreground" data-testid="source-wallet-note-{b.key}">{$_('withdrawals.sheet.walletRefundNote', {locale: $lang})}</span>
                            {/if}
                        {/if}
                    </span>
                    {#if b.disabled}
                        <Lock class="h-4 w-4 shrink-0" aria-hidden="true"/>
                    {:else}
                        <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 {selected === b.key ? 'border-primary' : 'border-muted-foreground/40'}" aria-hidden="true">
                            {#if selected === b.key}<span class="h-2.5 w-2.5 rounded-full bg-primary"></span>{/if}
                        </span>
                    {/if}
                </button>
            {/each}
        </div>
        {#if row}
            <Button class="h-12 w-full rounded-2xl text-base font-semibold" disabled={!editable} data-testid="source-continue" on:click={() => choose(row?.key ?? '')}>
                {$_('withdrawals.sheet.continue', {locale: $lang})}
            </Button>
        {/if}
    {:else}
        <!-- the chosen box, with "Change" back to the boxes -->
        <button type="button"
                class="flex min-h-16 w-full items-center gap-3 rounded-2xl border-[1.5px] border-border p-3 text-left text-foreground hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:hover:bg-transparent"
                data-testid="source-summary"
                disabled={!editable || rows.length < 2}
                aria-label={$_('withdrawals.sheet.changeLabel', {locale: $lang, values: {source: box ? boxName(box, $lang) : ''}})}
                on:click={openPicker}>
            <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl {row.kind === 'card' ? 'bg-blue-50 text-blue-900 dark:bg-blue-950 dark:text-blue-200' : 'bg-violet-50 text-violet-800 dark:bg-violet-950 dark:text-violet-200'}" aria-hidden="true">
                {#if row.kind === 'card'}<CreditCard class="h-5 w-5"/>{:else}<Landmark class="h-5 w-5"/>{/if}
            </span>
            <!-- the amount is the hero ("S$45.00 available"), the choice's name small under it, as on the choices -->
            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                <span class="flex flex-wrap items-baseline gap-x-1.5" data-testid="source-summary-available">
                    <span class={ROW_AMOUNT}>{box ? formatSgd(box.available, $lang) : ''}</span>
                    <span class="text-sm text-muted-foreground">{$_('withdrawals.sheet.available', {locale: $lang})}</span>
                </span>
                <span class="text-sm font-semibold">{box ? boxName(box, $lang) : ''}</span>
            </span>
            {#if rows.length > 1}
                <span class="flex shrink-0 items-center gap-1 text-sm font-semibold text-muted-foreground">
                    {$_('withdrawals.sheet.change', {locale: $lang})}
                    <ChevronDown class="h-4 w-4" aria-hidden="true"/>
                </span>
            {/if}
        </button>

        <div data-testid="amount-field">
            <AmountKeypad bind:value={amountText}
                          chips={chips}
                          active={dialogOpen && !picking}
                          disabled={!editable}
                          label={$_('withdrawals.pieces.amountLabel', {locale: $lang})}>
                <div slot="hint" class="flex min-h-5 flex-col items-center gap-1 text-center text-sm" aria-live="polite">
                    {#if amountCheck?.error && (amountTouched || amountCheck.error === 'exceedsAvailable' || amountCheck.error === 'belowMinimum')}
                        <p class="text-destructive" role="alert" data-testid="amount-error">
                            {#if amountCheck.error === 'belowMinimum'}
                                {$_('withdrawals.pieces.amountError.belowMinimum', {locale: $lang, values: {minimum: formatSgd(minimum, $lang), available: formatSgd(row.available, $lang)}})}
                            {:else if amountCheck.error === 'exceedsAvailable'}
                                {$_('withdrawals.sheet.exceeds', {locale: $lang, values: {max: formatSgd(row.available, $lang)}})}
                            {:else}
                                {$_(`withdrawals.pieces.amountError.${amountCheck.error}`, {locale: $lang})}
                            {/if}
                        </p>
                    {:else if requestKey !== '' && $quoteState.status === 'error'}
                        <p class="text-destructive" role="alert" data-testid="quote-line-error">
                            {describeProblem($quoteState.problem, (k, values) => $_(k, {locale: $lang, values}), $_('withdrawals.pieces.quote.failed', {locale: $lang}))}
                        </p>
                        <button type="button" class="min-h-11 px-2 text-sm font-semibold underline underline-offset-4" on:click={() => ctl.refresh()}>{$_('actions.retry', {locale: $lang})}</button>
                    {:else if lineView}
                        <p class="text-muted-foreground" data-testid="quote-line">
                            {$_('withdrawals.sheet.quoteLine', {locale: $lang, values: {fee: formatSgd(lineView.totalFee, $lang), net: formatSgd(lineView.totalNet, $lang)}})}
                        </p>
                    {:else if requestKey !== ''}
                        <p class="flex items-center gap-1.5 text-muted-foreground" data-testid="quote-line-loading">
                            <LucideLoader class="h-3.5 w-3.5 animate-spin" aria-hidden="true"/>
                            {$_('withdrawals.pieces.quote.loading', {locale: $lang})}
                        </p>
                    {/if}
                    <p class="text-xs text-muted-foreground" data-testid="minimum-hint">
                        {$_('withdrawals.pieces.minimumHint', {locale: $lang, values: {minimum: formatSgd(minimum, $lang)}})}
                    </p>
                    {#if isWholeBalance}
                        <p class="text-xs text-foreground" data-testid="whole-balance-note">{$_('withdrawals.pieces.wholeBalance', {locale: $lang})}</p>
                    {/if}
                </div>
            </AmountKeypad>
        </div>

        {#if needsDetails}
            <div class="flex flex-col gap-3 rounded-2xl border border-border p-3" data-testid="paynow-details">
                <div>
                    <p class="text-sm font-semibold text-foreground">{$_('withdrawals.pieces.details.title', {locale: $lang})}</p>
                    <p class="text-xs text-muted-foreground">{$_('withdrawals.sheet.payNowHint', {locale: $lang})}</p>
                </div>
                <div class="flex flex-col gap-1">
                    <label for="pn-name" class="text-sm font-medium text-foreground">{$_('withdrawals.sources.nameLabel', {locale: $lang})}</label>
                    <Input id="pn-name" class="h-11" autocomplete="name" maxlength={200} bind:value={payName} disabled={!editable}
                           on:blur={() => (nameTouched = true)} aria-invalid={nameTouched && details.errors.name != null}/>
                    <p class="text-xs text-muted-foreground">{$_('withdrawals.pieces.details.nameHint', {locale: $lang})}</p>
                    {#if nameTouched && details.errors.name}
                        <p class="text-xs text-destructive" role="alert">{$_(`withdrawals.approve.payeeError.${details.errors.name}`, {locale: $lang})}</p>
                    {/if}
                </div>
                <div class="flex flex-col gap-1">
                    <label for="pn-phone" class="text-sm font-medium text-foreground">{$_('withdrawals.pieces.details.phone', {locale: $lang})}</label>
                    <Input id="pn-phone" class="h-11" inputmode="tel" autocomplete="tel" placeholder="+65 8123 4567" bind:value={payPhone} disabled={!editable}
                           on:blur={() => (phoneTouched = true)} aria-invalid={phoneTouched && details.errors.phone != null}/>
                    {#if phoneTouched && details.errors.phone}
                        <p class="text-xs text-destructive" role="alert">{$_(`withdrawals.pieces.details.phoneError.${details.errors.phone}`, {locale: $lang})}</p>
                    {/if}
                </div>
            </div>
        {/if}

        {#if awaitingReconfirm}
            <Alert.Root data-testid="quote-changed">
                <AlertTriangle class="h-4 w-4"/>
                <Alert.Title>{$_('withdrawals.pieces.changed.title', {locale: $lang})}</Alert.Title>
                <Alert.Description>
                    <p>{$_('withdrawals.sources.changed', {locale: $lang})}</p>
                    <label class="mt-2 flex min-h-11 items-center gap-2 text-foreground">
                        <input type="checkbox" class="h-5 w-5" checked={reconfirmed} disabled={!editable || quote == null} data-testid="reconfirm"
                               on:change={(e) => (ackedHash = e.currentTarget.checked ? ackKey : null)}/>
                        {$_('withdrawals.pieces.changed.ack', {locale: $lang})}
                    </label>
                </Alert.Description>
            </Alert.Root>
        {/if}

        {#if split.length > 0 && lineView}
            <!-- Back to card: BEFORE confirm, exactly where each part goes (one refund per payment, each to its own card) -->
            <div class="flex flex-col gap-2 rounded-2xl border border-border p-3" data-testid="split">
                <p class="text-sm font-semibold text-foreground">{$_('withdrawals.sheet.splitTitle', {locale: $lang})}</p>
                <ul class="flex flex-col gap-2">
                    {#each split as l (l.lotId)}
                        <li class="flex flex-col" data-testid="split-line" data-absorbed={l.absorbed ? 'true' : undefined}>
                            <span class="flex flex-wrap items-baseline gap-x-2">
                                <span class="{LINE_AMOUNT} {l.absorbed ? 'text-muted-foreground' : 'text-foreground'}">{formatSgd(l.net, $lang)}</span>
                                <span class="text-muted-foreground" aria-hidden="true">→</span>
                                <span class="sr-only">{$_('withdrawals.sheet.splitTo', {locale: $lang})}</span>
                                <span class="text-sm font-medium text-foreground">{refundCardTitle(l, tr($lang))} · <span class="whitespace-nowrap"><EventTime value={l.topUpAt} reserve={formatEventDate(l.topUpAt, $lang, null)}>{formatEventDate(l.topUpAt, $lang, $viewerTz)}</EventTime></span></span>
                            </span>
                            {#if l.absorbed}
                                <span class="text-xs text-muted-foreground" data-testid="split-absorbed">{$_('withdrawals.sheet.splitAbsorbed', {locale: $lang, values: {gross: formatSgd(l.gross, $lang)}})}</span>
                            {:else if l.fee > 0}
                                <span class="text-xs text-muted-foreground" data-testid="split-fee">{$_('withdrawals.sheet.splitFee', {locale: $lang, values: {gross: formatSgd(l.gross, $lang), fee: formatSgd(l.fee, $lang)}})}</span>
                            {/if}
                        </li>
                    {/each}
                </ul>
            </div>
        {/if}

        <Button class="h-14 w-full rounded-2xl text-base font-semibold [@media(max-height:640px)]:h-12" on:click={confirm} disabled={blocker != null && blocker !== 'quoteExpired'} data-testid="confirm">
            {#if submitting}
                <LucideLoader class="mr-2 h-4 w-4 animate-spin" aria-hidden="true"/>
            {/if}
            {#if blocker === 'quoteExpired'}
                {$_('withdrawals.pieces.refreshQuote', {locale: $lang})}
            {:else if confirmText && awaitingReconfirm}
                {$_('withdrawals.pieces.confirmChangedWith', {locale: $lang, values: {action: confirmText}})}
            {:else if awaitingReconfirm}
                {$_('withdrawals.pieces.confirmChanged', {locale: $lang})}
            {:else if confirmText}
                {confirmText}
            {:else}
                {$_('withdrawals.pieces.confirm', {locale: $lang})}
            {/if}
        </Button>
        {#if row.kind === 'card'}
            <p class="text-center text-xs text-muted-foreground" data-testid="card-statement-note">{$_('withdrawals.sheet.cardStatement', {locale: $lang})}</p>
        {/if}

        <!-- the per-card list above already is the breakdown; the collapsible is only for the views without that list -->
        {#if requestKey !== '' && !(split.length > 0 && lineView)}
            <details class="group rounded-2xl border border-border text-sm" data-testid="quote-details">
                <summary class="flex min-h-11 cursor-pointer list-none items-center justify-between px-3 font-medium text-foreground">
                    {$_('withdrawals.sheet.breakdown', {locale: $lang})}
                    <ChevronDown class="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden="true"/>
                </summary>
                <div class="px-2 pb-2">
                    <QuotePanel state={$quoteState} picksKey={requestKey} {now} compact on:retry={() => ctl.refresh()}/>
                </div>
            </details>
        {/if}
    {/if}
</BottomSheet>
