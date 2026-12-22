<script lang="ts">
    import {Button, buttonVariants} from "$lib/components/ui/button";

    //@ts-ignore
    import * as Dialog from "$lib/components/ui/dialog";
    import {toResult} from "$lib/utility";
    import {describeProblem} from "$lib/components/entities/Withdrawals/pieces/problem";
    import {calcFee, loadFee} from "$lib/api/fee";
    import {Input} from "$lib/components/ui/input";
    import {api} from "../../../../store";
    import {toast} from "svelte-sonner";
    import {invalidateAll} from "$app/navigation";
    import type {FeeRes, WithdrawalPrincipalRes, WithdrawalRefundRes} from "$lib/api/core/data-contracts";
    import {LucideLoader} from "lucide-svelte";
    import {isCardRefund, withdrawalNet} from "./withdrawal";
    import {isPostSettlementFailure} from "./payout";
    import {ApprovalSafety, isPiecesFlow, approvalStates, approvalStateFor, canApproveWithdrawal, confirmedApprovalResponse} from "./approval";
    import {approvalNotice, noteAction, principalInFlight, withdrawalAmbiguous} from "./live-status";
    import ApprovalNotice from "./ApprovalNotice.svelte";
    import {createEventDispatcher} from "svelte";
    import ApproveFor from "./ApproveFor.svelte";
    import {isPayeeNameInvalid, isPayeeNameRequired, normalizePayeeName, validatePayeeName} from "./payout";
    import {readablePhone} from "./pieces/where-money";
    import {callPieces} from "./pieces/call";
    import {CARD_UNKNOWN_KEY} from "./pieces/badges";
    import {fragmentCardLabel, isNonCardFragment, nonCardFragments, parseCardRefundPreview, previewFailure, type PreviewFailure} from "./card-refund-preview";
    import type {CardRefundPreviewRes} from "$lib/api/core/data-contracts";
    import {cardCheck, cardLines, hasCardMoney, parseOwner, parsePool, type CardCheck, type CardLine} from "./paynow-card-check";
    import {formatSgd} from "../Wallets/keypad/amount";
    import {viewerTz} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatEventDate} from "$lib/i18n";

    export let withdrawal: WithdrawalPrincipalRes;
    export let refunds: WithdrawalRefundRes[] = [];
    /** the customer's username, shown under the dialog title (who is being paid) */
    export let customer: string | null | undefined = null;

    let dialogOpen = false;

    let submitting = false;
    const safety = new ApprovalSafety(withdrawal.id);
    const dispatch = createEventDispatcher<{updated: WithdrawalPrincipalRes}>();
    $: approvalState = approvalStateFor(withdrawal.id, $approvalStates);
    $: needsStatusRefresh = approvalState !== 'submitting' && (approvalState !== 'ready' || !canApproveWithdrawal(withdrawal));
    // our own approve call failed or came back unconfirmed and has not been read back since: red until it is
    let localFailure = false;
    // only the WORDS depend on this: a normal in-flight payout is calm, anything unclear stays red
    $: notice = approvalNotice({
        state: approvalState,
        inFlight: principalInFlight(withdrawal),
        ambiguous: withdrawalAmbiguous({principal: withdrawal}),
        localFailure,
        // ready but not provably safe is still a locked Approve: it must say so and offer the refresh
        canApprove: canApproveWithdrawal(withdrawal),
    });
    $: if (approvalState === 'ready') localFailure = false;

    async function refreshStatus() {
        const reload = safety.refresh(async () => {
            const res = await $api.vWithdrawalDetail2(withdrawal.id, "1.0", undefined, {cache: 'no-store'});
            if (!res.ok || !res.data?.principal) throw new Error('Withdrawal reload failed');
            return res.data.principal;
        });
        const fresh = await reload;
        if (fresh) {
            localFailure = false;
            withdrawal = fresh;
            dispatch('updated', fresh);
        }
        if (fresh) void invalidateAll().catch(() => {});
        return fresh;
    }

    // the manual fallback: re-reads the withdrawal and tells the admin how it went
    async function refreshNow() {
        noteAction();
        const fresh = await refreshStatus();
        noteAction();
        if (fresh) toast.info($_('withdrawals.approve.refreshed', { locale: $lang }));
        else toast.error($_('withdrawals.approve.refreshFailed', { locale: $lang }));
    }

    // PayNow only: the payee's legal name, prefilled from a name already
    // stored on the withdrawal. The admin must confirm it before any money
    // moves, so the field is required and the server re-validates it.
    $: payNow = !isCardRefund(withdrawal.record);
    let payeeName = "";
    let payeeTouched = false;
    let serverPayeeError: 'required' | 'invalid' | null = null;
    // every open starts from the name stored on THIS withdrawal, so a reused
    // component instance can never carry one withdrawal's payee to another
    function onOpenChange(open: boolean) {
        // Ignore fee responses belonging to an earlier dialog opening.
        feeGeneration++;
        if (!open) return;
        payeeName = withdrawal.payeeName ?? "";
        payeeTouched = false;
        serverPayeeError = null;
        // zinc recomputes the fee on every approval: refetch on each open
        feeInfo = null;
        feeLoadFailed = false;
        feeRequested = false;
        // the card refund list is read again on every open (read-only, on demand, one withdrawal)
        previewGeneration++;
        previewRequested = false;
        preview = null;
        previewFailed = null;
        // the PayNow card check is read again on every open too
        checkGeneration++;
        checkRequested = false;
        check = null;
        checkCards = [];
        checkState = 'idle';
    }
    $: payeeError = payNow ? validatePayeeName(payeeName) : null;

    // Old-style back to card, Pending only: the exact cards Approve would refund, from the same planner Approve uses.
    // Shown instead of "chosen at approval" when zinc has the route; any failure keeps the plain wording.
    let preview: CardRefundPreviewRes | null = null;
    let previewRequested = false;
    let previewFailed: PreviewFailure | null = null;
    let previewGeneration = 0;
    $: if (dialogOpen && !payNow && !previewRequested && withdrawal.status.status === 'Pending') {
        previewRequested = true;
        void loadPreview();
    }
    async function loadPreview() {
        const generation = previewGeneration;
        const call = await callPieces(() => $api.vAdminWithdrawalCardRefundPreview(withdrawal.id, "1.0", {cache: 'no-store'}), $_('withdrawals.approve.previewUnavailable', { locale: $lang }));
        if (generation !== previewGeneration) return;
        if (call.kind === 'ok') {
            preview = parseCardRefundPreview(call.data);
            previewFailed = preview ? null : {kind: 'missing'};
        } else {
            preview = null;
            previewFailed = previewFailure(call.problem);
        }
    }
    const t = (key: string, values?: Record<string, string | number>) => $_(key, { locale: $lang, values });

    // Old-style PayNow, Pending only: could part of this payout have gone back to the customer's card(s)? Card money leaving
    // by PayNow is the stolen-card cash-out pattern, so the admin sees it before approving. Read-only, on open; it NEVER
    // blocks Approve. Old zinc or any failed read: no warning, just a small grey "card check unavailable".
    type CheckState = 'idle' | 'loading' | 'ready' | 'unavailable';
    let checkState: CheckState = 'idle';
    let check: CardCheck | null = null;
    let checkCards: CardLine[] = [];
    let checkRequested = false;
    let checkGeneration = 0;
    $: if (dialogOpen && payNow && !checkRequested && withdrawal.status.status === 'Pending' && !isPiecesFlow(withdrawal)) {
        checkRequested = true;
        void loadCardCheck();
    }
    async function loadCardCheck() {
        const generation = checkGeneration;
        checkState = 'loading';
        const stale = () => generation !== checkGeneration;
        const failed = () => {
            if (stale()) return;
            check = null;
            checkCards = [];
            checkState = 'unavailable';
        };
        const none = '';
        // the list page rows hold no customer or wallet: one read of the withdrawal gives both
        const owner = await callPieces(() => $api.vWithdrawalDetail2(withdrawal.id, "1.0", undefined, {cache: 'no-store'}), none);
        if (stale()) return;
        const who = owner.kind === 'ok' ? parseOwner(owner.data) : null;
        if (!who) return failed();
        const poolCall = await callPieces(() => $api.vWithdrawalRefundableDetail(who.userId, "1.0", {cache: 'no-store'}), none);
        if (stale()) return;
        const pool = poolCall.kind === 'ok' ? parsePool(poolCall.data) : null;
        const result = pool ? cardCheck(withdrawal.record.amount, who.wallet, pool) : null;
        if (!result) return failed();
        // the warning shows as soon as the numbers are known: the card list below it is a nicety that can be slow or fail
        check = result;
        checkCards = [];
        checkState = 'ready';
        if (!hasCardMoney(result)) return;
        const src = await callPieces(() => $api.vWithdrawalSourcesDetail("1.0", {userId: who.userId}, {cache: 'no-store'}), none);
        if (stale()) return;
        if (src.kind === 'ok') checkCards = cardLines(src.data, t, $_(CARD_UNKNOWN_KEY, { locale: $lang }));
    }

    // The fee the user is charged: always the LIVE rate, because zinc
    // recalculates the fee on every fresh approval (a snapshot from an earlier
    // failed attempt may be stale). The net payout (amount - fee) is what
    // actually leaves Airwallex, so approval is blocked while it is unknown
    // or not positive rather than showing a guess.
    let feeInfo: FeeRes | null = null;
    let feeRequested = false;
    let feeLoadFailed = false;
    let feeGeneration = 0;
    // card refunds load it too: the admin sees the net before pressing Approve (a failed load never blocks a card refund)
    $: if (dialogOpen && !feeRequested) {
        feeRequested = true;
        loadFeeInfo();
    }
    async function loadFeeInfo() {
        const generation = ++feeGeneration;
        feeLoadFailed = false;
        const loaded = await loadFee($api, "Withdrawal", $_('withdrawals.completeManual.feeLoadFailed', { locale: $lang }));
        if (generation !== feeGeneration) return;
        feeInfo = loaded;
        feeLoadFailed = loaded == null;
    }
    $: amount = withdrawal.record.amount;
    $: fee = feeInfo != null ? calcFee(feeInfo, amount) : null;
    $: net = withdrawalNet(amount, fee);
    $: blocked = isPostSettlementFailure(withdrawal);
    // zinc says a planned refund sits on a payment that is not a card payment (PayNow top-up): Approve cannot refund it to a card
    $: payNowBlocked = !payNow && nonCardFragments(preview).length > 0;
    // ...and nothing is approved before zinc has answered (a plan, or a failure that falls back to today's wording)
    $: previewPending = !payNow && withdrawal.status.status === 'Pending' && preview == null && previewFailed == null;
    $: canSubmit = !submitting && !blocked && !payNowBlocked && !previewPending && approvalState === 'ready' && safety.canSubmit(withdrawal) && (!payNow || (payeeError == null && net != null && net > 0));

    // Triggers the Airwallex payout for the net amount (amount − fee) NOW: a
    // PayNow transfer (sent immediately; carries the confirmed payee name), or
    // — for CardRefund withdrawals — refunds fragmented oldest-first across
    // the funding card payments. The withdrawal moves to "Processing" and
    // completes once Airwallex confirms.
    async function approveWithdrawal() {
        // guard against a double click before the disabled state re-renders
        if (submitting) return;
        payeeTouched = true;
        serverPayeeError = null;
        if (!canSubmit) return;
        if (!safety.begin(withdrawal)) return;
        submitting = true;
        noteAction();
        const body = payNow ? { payeeName: normalizePayeeName(payeeName) } : undefined;
        await toResult(() => $api.vWithdrawalApproveCreate(withdrawal.id, "1.0", body
        ), $_('withdrawals.approve.failed', { locale: $lang })).match({
            ok: async (res) => {
                // Even a 2xx with missing/stale Pending data needs a new GET.
                const confirmed = confirmedApprovalResponse(res, withdrawal.id);
                if (!confirmed) {
                    safety.fail();
                    localFailure = true;
                    await refreshStatus();
                    return;
                }
                safety.finish();
                dispatch('updated', confirmed);
                // a 2xx can still be a payout zinc already parked (the gateway
                // refused it): never announce success for that
                const lastError = res?.payout?.lastError?.trim();
                if (payNow && res.status.status === 'RequireManualIntervention') {
                    toast.error(lastError ?? $_('withdrawals.approve.failed', { locale: $lang }));
                    dialogOpen = false;
                    invalidateAll();
                    return;
                }
                // PayNow and CardRefund share the trigger button but produce
                // very different honesty: PayNow is a one-shot transfer;
                // CardRefund is INITIATED here — funds only land when
                // Airwallex settles every fragment, which can take days.
                const successKey = isCardRefund(withdrawal.record)
                    ? 'withdrawals.approve.successCard'
                    : 'withdrawals.approve.success';
                toast.info($_(successKey, { locale: $lang, values: { amount: formatMoney(payNow && net != null ? net : (withdrawal.record?.amount ?? 0), $lang) } }));
                dialogOpen = false;
                invalidateAll();
            },
            err: async (e) => {
                // Lock before doing anything else, including validation errors:
                // the response may not describe the request that moved money.
                safety.fail();
                localFailure = true;
                console.error(e);
                if (isPayeeNameRequired(e) || isPayeeNameInvalid(e)) {
                    // show it inline, next to the field, and keep the dialog open
                    serverPayeeError = isPayeeNameRequired(e) ? 'required' : 'invalid';
                    await refreshStatus();
                    return;
                }
                // any other failure may have changed the withdrawal on the
                // server (e.g. parked, or an updated payout error): refresh
                // 409 insufficient_refundable_pool: the pool shrank (e.g. a
                // funding payment aged out of the window) between request and
                // approval — surface the concrete numbers instead of the raw
                // detail string
                const pool = e.data as unknown as { required?: number; available?: number } | undefined;
                if (e.type?.includes("insufficient_refundable_pool") && pool?.required != null && pool?.available != null) {
                    toast.error($_('withdrawals.approve.poolShrank', {
                        locale: $lang,
                        values: {
                            required: formatMoney(pool.required, $lang),
                            available: formatMoney(pool.available, $lang),
                        },
                    }));
                } else {
                    toast.error(describeProblem(e, (k, v) => $_(k, { locale: $lang, values: v }), $_('withdrawals.approve.failed', { locale: $lang })));
                }
                await refreshStatus();
            }
        })
        submitting = false;
        noteAction();
    }
</script>
<Dialog.Root bind:open={dialogOpen} {onOpenChange}>
    <Dialog.Trigger disabled={approvalState !== 'ready' || !safety.canSubmit(withdrawal)} class="w-full lg:max-w-56  {buttonVariants({ variant: 'default' })}">
        {$_(payNow ? 'withdrawals.approve.triggerPayNow' : 'withdrawals.approve.trigger', { locale: $lang })}
    </Dialog.Trigger>
    <Dialog.Content>
        {#if needsStatusRefresh && notice}
            <ApprovalNotice {notice} prompt={false} withdrawal={{principal: withdrawal, refunds}} refreshing={approvalState === 'refreshing'} on:refresh={refreshNow}/>
        {/if}
        <Dialog.Header>
            <Dialog.Title>{$_('withdrawals.approve.title', { locale: $lang })}</Dialog.Title>
            <ApproveFor username={customer} amount={withdrawal.record.amount}/>
            <Dialog.Description>
                <div class="flex flex-col gap-4">
                    <p class="text-justify py-2">
                        {#if isCardRefund(withdrawal.record)}
                            {$_('withdrawals.approve.instructionsCard', { locale: $lang, values: { amount: formatMoney(withdrawal.record.amount, $lang) } })}
                        {:else}
                            {$_('withdrawals.approve.instructions', { locale: $lang, values: { amount: formatMoney(withdrawal.record.amount, $lang), payNowNumber: readablePhone(withdrawal.record.payNowNumber) } })}
                        {/if}
                    </p>
                    {#if !payNow && preview}
                        <div class="flex flex-col gap-2 text-sm" data-testid="approve-card-preview">
                            <div class="font-medium text-foreground">{$_('withdrawals.approve.willRefund', { locale: $lang })}</div>
                            <ul class="flex flex-col gap-2">
                                {#each preview.fragments as f (f.paymentId)}
                                    <li class="flex flex-col gap-0.5 rounded-lg border p-3 {isNonCardFragment(f) ? 'border-destructive' : ''}" data-testid="approve-card-fragment">
                                        <div class="flex justify-between gap-2">
                                            <span class="min-w-0 break-words font-medium text-foreground">{fragmentCardLabel(f, t) || $_(CARD_UNKNOWN_KEY, { locale: $lang })}</span>
                                            <span class="shrink-0 font-semibold tabular-nums">{formatMoney(f.amount, $lang)}</span>
                                        </div>
                                        <div class="text-xs text-muted-foreground">
                                            {$_('withdrawals.admin.topUp', { locale: $lang })}
                                            <EventTime value={f.topUpAt} reserve={formatEventDate(f.topUpAt, $lang, null)}>{formatEventDate(f.topUpAt, $lang, $viewerTz)}</EventTime>
                                            {#if f.paymentRef} · {$_('withdrawals.admin.paymentRef', { locale: $lang, values: { ref: f.paymentRef } })}{/if}
                                        </div>
                                        {#if isNonCardFragment(f)}
                                            <div class="text-xs font-medium text-destructive" role="alert" data-testid="approve-card-fragment-not-card">{$_('withdrawals.approve.notCardPayment', { locale: $lang })}</div>
                                        {/if}
                                    </li>
                                {/each}
                            </ul>
                            <dl class="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 tabular-nums" data-testid="approve-card-preview-totals">
                                <dt class="text-muted-foreground">{$_('withdrawals.admin.requested', { locale: $lang })}</dt>
                                <dd class="text-right">{formatMoney(preview.gross, $lang)}</dd>
                                {#if preview.fee !== 0}
                                    <dt class="text-muted-foreground">{$_('withdrawals.pieces.quote.fee', { locale: $lang })}</dt>
                                    <dd class="text-right">−{formatMoney(preview.fee, $lang)}</dd>
                                {/if}
                                <dt class="font-semibold">{$_('withdrawals.admin.sendsTotal', { locale: $lang })}</dt>
                                <dd class="text-right font-bold">{formatMoney(preview.net, $lang)}</dd>
                            </dl>
                            {#if payNowBlocked}
                                <p class="text-sm font-medium text-destructive" role="alert" data-testid="approve-card-paynow-blocked">{$_('withdrawals.approve.payNowBlocked', { locale: $lang })}</p>
                            {/if}
                            <p class="text-xs text-muted-foreground">{$_('withdrawals.approve.previewNote', { locale: $lang })}</p>
                        </div>
                    {:else if !payNow}
                        <div class="flex flex-col gap-1 text-sm" data-testid="approve-card-money">
                            <div>{$_('withdrawals.approve.amountLine', { locale: $lang, values: { amount: formatMoney(amount, $lang) } })}</div>
                            {#if fee != null && net != null}
                                {#if fee !== 0}
                                    <div>{$_('withdrawals.approve.feeLine', { locale: $lang, values: { fee: formatMoney(fee, $lang) } })}</div>
                                {/if}
                                <div class="font-bold">{$_('withdrawals.approve.netLine', { locale: $lang, values: { net: formatMoney(net, $lang) } })}</div>
                            {:else if !feeLoadFailed}
                                <div class="flex items-center gap-2 text-muted-foreground">
                                    <LucideLoader class="h-4 w-4 animate-spin"/>
                                    {$_('withdrawals.completeManual.feeLoading', { locale: $lang })}
                                </div>
                            {/if}
                            {#if previewFailed?.kind === 'pool'}
                                <p class="text-destructive" role="alert" data-testid="approve-card-pool">{$_('withdrawals.approve.poolShrank', { locale: $lang, values: { required: formatMoney(previewFailed.required, $lang), available: formatMoney(previewFailed.available, $lang) } })}</p>
                            {:else if previewFailed?.kind === 'other'}
                                <p class="text-destructive" data-testid="approve-card-preview-error">{describeProblem(previewFailed.problem, t, $_('withdrawals.approve.previewUnavailable', { locale: $lang }))}</p>
                            {/if}
                            <p class="text-muted-foreground" data-testid="approve-card-decided">{$_('withdrawals.approve.cardDecided', { locale: $lang })}</p>
                        </div>
                    {/if}
                    {#if payNow}
                        <div class="flex flex-col gap-1 text-sm">
                            <div>{$_('withdrawals.approve.amountLine', { locale: $lang, values: { amount: formatMoney(amount, $lang) } })}</div>
                            {#if fee != null && net != null && net <= 0}
                                <div class="text-destructive">{$_('withdrawals.approve.netNotPositive', { locale: $lang })}</div>
                            {:else if fee != null && net != null}
                                {#if fee !== 0}
                                    <div>{$_('withdrawals.approve.feeLine', { locale: $lang, values: { fee: formatMoney(fee, $lang) } })}</div>
                                {/if}
                                <div class="font-bold">{$_('withdrawals.approve.netLine', { locale: $lang, values: { net: formatMoney(net, $lang) } })}</div>
                                <div>{$_('withdrawals.approve.payNowLine', { locale: $lang, values: { payNowNumber: readablePhone(withdrawal.record.payNowNumber) } })}</div>
                            {:else if feeLoadFailed}
                                <div class="text-destructive">{$_('withdrawals.completeManual.feeUnavailable', { locale: $lang })}</div>
                                <Button variant="outline" size="sm" class="self-start" on:click={loadFeeInfo}>
                                    {$_('actions.retry', { locale: $lang })}
                                </Button>
                            {:else}
                                <div class="flex items-center gap-2 text-muted-foreground">
                                    <LucideLoader class="h-4 w-4 animate-spin"/>
                                    {$_('withdrawals.completeManual.feeLoading', { locale: $lang })}
                                </div>
                            {/if}
                        </div>
                        {#if checkState === 'loading'}
                            <p class="text-xs text-muted-foreground" data-testid="approve-paynow-card-check-loading">{$_('withdrawals.approve.cardCheck.loading', { locale: $lang })}</p>
                        {:else if checkState === 'unavailable'}
                            <p class="text-xs text-muted-foreground" data-testid="approve-paynow-card-check-unavailable">{$_('withdrawals.approve.cardCheck.unavailable', { locale: $lang })}</p>
                        {:else if hasCardMoney(check)}
                            <div class="flex flex-col gap-2 rounded-lg border border-destructive p-3 text-sm" role="alert" data-testid="approve-paynow-card-warning">
                                <p class="font-medium text-destructive">{$_('withdrawals.approve.cardCheck.warning', { locale: $lang, values: { amount: formatSgd(check.cardShare, $lang) } })}</p>
                                {#if checkCards.length > 0}
                                    <ul class="flex flex-col gap-1" data-testid="approve-paynow-card-list">
                                        {#each checkCards as c}
                                            <li class="flex justify-between gap-2">
                                                <span class="min-w-0 break-words font-medium text-foreground">{c.label}</span>
                                                <span class="shrink-0 tabular-nums">{formatSgd(c.available, $lang)}</span>
                                            </li>
                                        {/each}
                                    </ul>
                                {/if}
                                <p class="text-xs text-muted-foreground" data-testid="approve-paynow-card-numbers">{$_(check.windowDays > 0 ? 'withdrawals.approve.cardCheck.numbers' : 'withdrawals.approve.cardCheck.numbersNoWindow', { locale: $lang, values: { card: formatSgd(check.pool, $lang), other: formatSgd(check.nonCard, $lang), days: check.windowDays } })}</p>
                            </div>
                        {/if}
                        <div class="flex flex-col gap-1">
                            <label for="payee-name-{withdrawal.id}" class="text-sm font-medium text-foreground">
                                {$_('withdrawals.approve.payeeLabel', { locale: $lang })}
                            </label>
                            <Input id="payee-name-{withdrawal.id}" type="text" autocomplete="off" maxlength={200}
                                   bind:value={payeeName} on:blur={() => payeeTouched = true}
                                   on:input={() => serverPayeeError = null}
                                   placeholder={$_('withdrawals.approve.payeePlaceholder', { locale: $lang })}
                                   aria-invalid={(payeeTouched && payeeError != null) || serverPayeeError != null}/>
                            <p class="text-xs text-muted-foreground">{$_('withdrawals.approve.payeeHint', { locale: $lang })}</p>
                            {#if serverPayeeError}
                                <p class="text-xs text-destructive" role="alert">{$_(serverPayeeError === 'required' ? 'withdrawals.approve.payeeRequired' : 'withdrawals.approve.payeeInvalid', { locale: $lang })}</p>
                            {:else if payeeTouched && payeeError}
                                <p class="text-xs text-destructive" role="alert">{$_(`withdrawals.approve.payeeError.${payeeError}`, { locale: $lang })}</p>
                            {/if}
                        </div>
                        {#if net != null}
                            <p class="text-destructive font-medium text-sm">
                                {$_('withdrawals.approve.sendsNow', { locale: $lang, values: { net: formatMoney(net, $lang), payNowNumber: readablePhone(withdrawal.record.payNowNumber) } })}
                            </p>
                        {/if}
                    {/if}
                    <Button on:click={approveWithdrawal} disabled={!canSubmit}>
                        {#if submitting}
                            <LucideLoader class="mr-2 h-4 w-4 animate-spin" />
                        {/if}
                        {$_(submitting ? 'actions.approving' : 'actions.approve', { locale: $lang })}
                    </Button>
                </div>
            </Dialog.Description>
        </Dialog.Header>
    </Dialog.Content>
</Dialog.Root>
{#if !dialogOpen && needsStatusRefresh && notice}
    <ApprovalNotice {notice} prompt={false} withdrawal={{principal: withdrawal, refunds}} refreshing={approvalState === 'refreshing'} on:refresh={refreshNow}/>
{/if}
