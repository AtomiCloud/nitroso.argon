<script lang="ts">
    /**
     * The withdraw screen (contract v2.0, single-source withdrawals): one row per card the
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
    import {onDestroy, tick} from "svelte";
    import {Button, buttonVariants} from "$lib/components/ui/button";
    //@ts-ignore
    import * as Dialog from "$lib/components/ui/dialog";
    //@ts-ignore
    import * as Alert from "$lib/components/ui/alert";
    import {Input} from "$lib/components/ui/input";
    import {api} from "../../../../../store";
    import {toast} from "svelte-sonner";
    import {invalidateAll} from "$app/navigation";
    import type {CreateSourceWithdrawalReq, WithdrawalQuoteRes, WithdrawalSourcesRes} from "$lib/api/core/data-contracts";
    import {AlertTriangle, CreditCard, LucideLoader, Smartphone} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatDate} from "$lib/i18n";
    import {confirmBlocker, createQuoteController, type CreateOutcome, type QuoteOutcome} from "./quote";
    import {checkPayNowDetails} from "./validation";
    import {describeProblem, isDefinitiveRejection, problemCode, problemI18nKey, type ProblemLike} from "./problem";
    import {MIN_WITHDRAWAL_AMOUNT} from "../minimum";
    import {callPieces} from "./call";
    import {createLock, newClientRequestId, runCreate, syncCreateLock} from "./create-lock";
    import {classifyCreateCall} from "./create-send";
    import {CARD_UNKNOWN_KEY} from "./badges";
    import {
        PAYNOW_SOURCE, STALE_SOURCE_CODES, buildSourceCreateReq, checkSourceAmount, defaultSource, parseSourceQuote,
        parseSources, quoteMatchesRequest, confirmAction, sourceRequestKey, sourceRows, type SourceRequest,
    } from "./sources";
    import UnresolvedCreate from "./UnresolvedCreate.svelte";
    import QuotePanel from "./QuotePanel.svelte";

    export let initial: WithdrawalSourcesRes;
    /** the signed-in user's id: their unresolved create is kept under it */
    export let owner: string;
    syncCreateLock(owner);

    let dialogOpen = false;
    let data: WithdrawalSourcesRes = initial;
    $: rows = sourceRows(data);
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
    $: amountCheck = row ? checkSourceAmount(amountText, row) : null;
    $: request = row && amountCheck && amountCheck.error == null ? ({source: row.key, amount: amountCheck.amount} satisfies SourceRequest) : null;
    $: requestKey = sourceRequestKey(request);
    $: hasAmountError = row != null && amountCheck?.error != null;

    function choose(key: string) {
        const r = rows.find(x => x.key === key);
        if (!r || r.disabled || !editable) return;
        if (selected === key) return;
        selected = key;
        // NEVER prefill the balance: the amount starts empty and nothing is quoted until the customer types
        // (or clicks "Withdraw all"), so what is sent is always something they entered
        amountText = "";
        amountTouched = false;
        rejected = null;
        void focusAmount();
    }

    async function focusAmount() {
        await tick();
        document.getElementById("src-amount")?.focus();
    }
    /** the one explicit way to fill the whole balance of the chosen row */
    function withdrawAll() {
        if (!row || !editable) return;
        amountText = (row.availableCents / 100).toFixed(2);
        amountTouched = true;
        rejected = null;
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
    $: confirmText = quote && quoteMatchesRequest(quote, request) ? confirmLabel(confirmAction(quote), $lang) : null;
    function confirmLabel(a: ReturnType<typeof confirmAction>, locale: typeof $lang): string {
        const amount = formatMoney(a.gross, locale);
        const net = formatMoney(a.net, locale);
        return a.rail === 'paynow'
            ? $_('withdrawals.pieces.confirmPayNow', {locale, values: {amount, net}})
            : $_('withdrawals.pieces.confirmCard', {locale, values: {amount, net, card: a.card || $_(CARD_UNKNOWN_KEY, {locale})}});
    }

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
            const kept = checkSourceAmount(amountText, still);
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
                dialogOpen = false;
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

    $: problemText = rejected ? describeProblem(rejected, (k, values) => $_(k, {locale: $lang, values}), $_('withdrawals.create.failed', {locale: $lang})) : null;
    // only a DEFINITIVE refusal (a contract 4xx with its exact status) proves nothing was withdrawn
    $: definitivelyRefused = rejected != null && isDefinitiveRejection(rejected) && problemCode(rejected) !== 'wallet_busy';
    $: failedText = sourcesFailed ? $_(problemI18nKey(sourcesFailed) ?? 'withdrawals.pieces.loadFailed', {locale: $lang}) : null;
    $: anyAvailable = rows.some(r => !r.disabled);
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
                    <p class="text-justify py-2">{$_('withdrawals.sources.intro', {locale: $lang})}</p>

                    {#if sourcesFailed}
                        <Alert.Root data-testid="sources-failed">
                            <AlertTriangle class="h-4 w-4"/>
                            <Alert.Title>{failedText}</Alert.Title>
                            <Alert.Description>
                                <Button variant="outline" size="sm" on:click={() => loadSources()}>{$_('actions.retry', {locale: $lang})}</Button>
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
                        <div class="flex items-center gap-2 text-sm text-muted-foreground">
                            <LucideLoader class="h-4 w-4 animate-spin"/>
                            {$_('withdrawals.pieces.loading', {locale: $lang})}
                        </div>
                    {/if}

                    {#if !listingReady}
                        <!-- nothing can be picked until a fresh, valid listing is in -->
                    {:else}
                        {#if !anyAvailable}
                            <p class="text-sm" data-testid="sources-none">{$_('withdrawals.pieces.none', {locale: $lang})}</p>
                        {/if}
                        <div class="flex flex-col gap-2" role="radiogroup" aria-label={$_('withdrawals.sources.pick', {locale: $lang})} data-testid="sources">
                            {#each rows as r (r.key)}
                                <button type="button" role="radio" aria-checked={selected === r.key} disabled={r.disabled || !editable}
                                        data-testid="source-{r.key}"
                                        class="rounded-lg border p-3 flex flex-col gap-1 text-left text-sm text-foreground {selected === r.key ? 'border-primary ring-1 ring-primary' : ''} {r.disabled ? 'opacity-60 cursor-not-allowed' : ''}"
                                        on:click={() => choose(r.key)}>
                                    <span class="flex items-center gap-2 font-medium">
                                        {#if r.kind === 'card'}
                                            <CreditCard class="h-4 w-4 shrink-0"/>
                                            {$_('withdrawals.sources.cardRow', {locale: $lang, values: {card: r.cardLabel || $_(CARD_UNKNOWN_KEY, {locale: $lang}), amount: formatMoney(r.available, $lang)}})}
                                        {:else}
                                            <Smartphone class="h-4 w-4 shrink-0"/>
                                            {$_('withdrawals.sources.payNowRow', {locale: $lang, values: {amount: formatMoney(r.available, $lang)}})}
                                        {/if}
                                    </span>
                                    {#if r.disabled}
                                        <span class="text-xs text-muted-foreground" data-testid="source-disabled-{r.key}">
                                            {$_(r.kind === 'card' ? 'withdrawals.sources.emptyCard' : 'withdrawals.sources.emptyPayNow', {locale: $lang})}
                                        </span>
                                    {:else if r.availableUntil}
                                        <span class="text-xs text-muted-foreground" data-testid="source-until-{r.key}">
                                            {$_('withdrawals.sources.cardUntil', {locale: $lang, values: {date: formatDate(r.availableUntil, $lang)}})}
                                        </span>
                                    {/if}
                                </button>
                            {/each}
                        </div>
                    {/if}

                    {#if listingReady && row}
                        <div class="flex flex-col gap-1" data-testid="amount-field">
                            <label for="src-amount" class="text-sm text-foreground">{$_('withdrawals.pieces.amountLabel', {locale: $lang})}</label>
                            <div class="flex items-center gap-2">
                                <span class="text-lg">S$</span>
                                <Input id="src-amount" inputmode="decimal" autocomplete="off" class="max-w-40"
                                       placeholder={$_('withdrawals.pieces.amountPlaceholder', {locale: $lang})}
                                       aria-invalid={hasAmountError} disabled={!editable}
                                       value={amountText}
                                       on:input={(e) => { amountText = e.currentTarget.value; amountTouched = true; }}/>
                                <span class="text-xs text-muted-foreground">
                                    {$_('withdrawals.pieces.upTo', {locale: $lang, values: {max: formatMoney(row.available, $lang)}})}
                                </span>
                            </div>
                            <Button variant="outline" size="sm" class="self-start" disabled={!editable} data-testid="withdraw-all" on:click={withdrawAll}>
                                {$_('withdrawals.pieces.withdrawAll', {locale: $lang, values: {amount: formatMoney(row.available, $lang)}})}
                            </Button>
                            {#if isWholeBalance}
                                <p class="text-xs text-foreground" data-testid="whole-balance-note">{$_('withdrawals.pieces.wholeBalance', {locale: $lang})}</p>
                            {/if}
                            {#if amountCheck?.error && (amountTouched || amountCheck.error === 'exceedsAvailable' || amountCheck.error === 'belowMinimum')}
                                <p class="text-xs text-destructive" role="alert" data-testid="amount-error">
                                    {#if amountCheck.error === 'belowMinimum'}
                                        {$_('withdrawals.pieces.amountError.belowMinimum', {locale: $lang, values: {minimum: formatMoney(MIN_WITHDRAWAL_AMOUNT, $lang), available: formatMoney(row.available, $lang)}})}
                                    {:else}
                                        {$_(amountCheck.error === 'exceedsAvailable' ? 'withdrawals.sources.exceedsAvailable' : `withdrawals.pieces.amountError.${amountCheck.error}`, {locale: $lang})}
                                    {/if}
                                </p>
                            {/if}
                            <p class="text-xs text-muted-foreground" data-testid="minimum-hint">
                                {$_('withdrawals.pieces.minimumHint', {locale: $lang, values: {minimum: formatMoney(MIN_WITHDRAWAL_AMOUNT, $lang)}})}
                            </p>
                        </div>
                    {/if}

                    {#if listingReady && needsDetails}
                        <div class="flex flex-col gap-3" data-testid="paynow-details">
                            <p class="text-sm font-medium text-foreground">{$_('withdrawals.pieces.details.title', {locale: $lang})}</p>
                            <div class="flex flex-col gap-1">
                                <label for="pn-name" class="text-sm text-foreground">{$_('withdrawals.sources.nameLabel', {locale: $lang})}</label>
                                <Input id="pn-name" autocomplete="name" maxlength={200} bind:value={payName} disabled={!editable}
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

                    {#if requestKey !== ''}
                        <QuotePanel state={$quoteState} picksKey={requestKey} {now} compact on:retry={() => ctl.refresh()}/>
                    {/if}

                    {#if awaitingReconfirm}
                        <Alert.Root data-testid="quote-changed">
                            <AlertTriangle class="h-4 w-4"/>
                            <Alert.Title>{$_('withdrawals.pieces.changed.title', {locale: $lang})}</Alert.Title>
                            <Alert.Description>
                                <p>{$_('withdrawals.sources.changed', {locale: $lang})}</p>
                                <label class="flex items-center gap-2 mt-2 text-foreground">
                                    <input type="checkbox" checked={reconfirmed} disabled={!editable || quote == null} data-testid="reconfirm"
                                           on:change={(e) => (ackedHash = e.currentTarget.checked ? ackKey : null)}/>
                                    {$_('withdrawals.pieces.changed.ack', {locale: $lang})}
                                </label>
                            </Alert.Description>
                        </Alert.Root>
                    {/if}

                    {#if problemText}
                        <div class="flex flex-col gap-1" role="alert">
                            {#if definitivelyRefused}
                                <p class="text-sm text-destructive font-medium" data-testid="create-failed-safe">{$_('withdrawals.sources.failedSafe', {locale: $lang})}</p>
                            {/if}
                            <p class="text-sm text-destructive" data-testid="create-problem">{problemText}</p>
                        </div>
                    {/if}
                    <UnresolvedCreate {owner} on:created={() => (dialogOpen = false)} on:refused={() => loadSources()}/>

                    <Button class="my-2" on:click={confirm} disabled={blocker != null && blocker !== 'quoteExpired'} data-testid="confirm">
                        {#if submitting}
                            <LucideLoader class="mr-2 h-4 w-4 animate-spin"/>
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
                </div>
            </Dialog.Description>
        </Dialog.Header>
    </Dialog.Content>
</Dialog.Root>
