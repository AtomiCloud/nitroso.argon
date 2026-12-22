<script lang="ts">
    /**
     * Admin Approve for a Pieces withdrawal. Same endpoint and the same safety
     * rules as the legacy dialog (393): the button needs provable evidence that
     * no payment has started, the response may be lost after money moves so any
     * outcome locks the withdrawal until a fresh GET has been read, and a legacy
     * "refund fragment" is replaced by per-leg evidence. It is also disabled
     * when any leg is unverified (use Re-sync).
     */
    import {createEventDispatcher} from "svelte";
    import {Button, buttonVariants} from "$lib/components/ui/button";
    //@ts-ignore
    import * as Dialog from "$lib/components/ui/dialog";
    import {Input} from "$lib/components/ui/input";
    import {api} from "../../../../../store";
    import {toast} from "svelte-sonner";
    import {invalidateAll} from "$app/navigation";
    import type {WithdrawalRes} from "$lib/api/core/data-contracts";
    import {LucideLoader} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang, formatMoney} from "$lib/i18n";
    import {ApprovalSafety, approvalStates, approvalStateFor} from "../approval";
    import {maskPayNow, normalizePayeeName, validatePayeeName} from "../payout";
    import {callPieces} from "./call";
    import {attemptLegOf, attemptUnresolved, legStarted, readApproveAttempt, writeApproveAttempt, type AttemptLeg} from "./approve-attempt";
    import {isLegLocked, legLockKey, legLocks} from "./leg-actions";
    import {CARD_UNKNOWN_KEY} from "./badges";
    import {withdrawalSource, expectedLegsFor, legBeneficiary, legsOf, legsSignature, executableLegs, isExecutableLeg, legView, piecesApprovalPolicy, piecesApproveAvailability, piecesApproveGate} from "./legs";
    import {describeProblem, type ProblemLike} from "./problem";
    import {approvePayAmount} from "./admin-panel";
    import LegSources from "./LegSources.svelte";
    import {approveTotals, readablePhone} from "./where-money";
    import {approvalNotice, noteAction, withdrawalAmbiguous, withdrawalInFlight} from "../live-status";
    import ApprovalNotice from "../ApprovalNotice.svelte";
    import ApproveFor from "../ApproveFor.svelte";

    export let withdrawal: WithdrawalRes;
    /** admin panel: the trigger is the full-width lead button of the Action card (same dialog, same rules) */
    export let wide = false;

    const dispatch = createEventDispatcher<{updated: WithdrawalRes}>();
    const id = withdrawal.principal.id;
    const safety = new ApprovalSafety<WithdrawalRes>(id, undefined, piecesApprovalPolicy);

    let dialogOpen = false;
    let submitting = false;
    // releasing an unresolved attempt (confirm → re-read): its button stays on screen, busy, until it is done
    let releasing = false;

    $: approvalState = approvalStateFor(id, $approvalStates);
    $: availability = piecesApproveAvailability(withdrawal, approvalState);
    // 'blocked' is a normal, explained state (the gate shows why); only an unread outcome needs a refresh
    $: needsStatusRefresh = approvalState === 'unknown' || approvalState === 'refreshing';
    // our own approve call failed / timed out and has not been read back: red until it is
    let localFailure = false;
    // zinc ACCEPTED the call and we are reading the result back: calm, the lock stays until the read is done
    let acceptedReading = false;
    // only the WORDS depend on this; the lock itself is still ApprovalSafety's
    // an earlier approve attempt whose legs do not show started in this snapshot: we do not know what it did, however
    // much ELSE is in flight (e.g. another leg that is being sent)
    const attemptIsUnsettled = (w: WithdrawalRes, _state: string): boolean => {
        const a = readApproveAttempt(id);
        return a !== null && attemptUnresolved(w, a, l => isExecutableLeg(l));
    };
    $: attemptUnsettled = attemptIsUnsettled(withdrawal, approvalState);
    $: if (approvalState === 'ready') { localFailure = false; acceptedReading = false; }
    $: notice = approvalNotice({
        state: approvalState,
        inFlight: withdrawalInFlight(withdrawal),
        ambiguous: withdrawalAmbiguous(withdrawal) || (!acceptedReading && attemptUnsettled),
        localFailure,
        accepted: acceptedReading,
    });
    $: remaining = withdrawal.principal.status.status !== 'Pending';
    // the admin panel names what this press pays (the same legs the dialog lists)
    $: payAmount = approvePayAmount(withdrawal);
    // v2.0: where this withdrawal goes, and the PayNow beneficiary as the customer entered it (read-only here:
    // corrections go through the PayNow details editor on the withdrawal while it is Pending)
    $: source = withdrawalSource(withdrawal);
    $: storedName = withdrawal.principal.payNowFullName ?? '';
    $: storedPhone = withdrawal.principal.payNowPhone ?? '';
    $: showStoredDetails = source?.kind === 'paynow' || payNowLeg;

    /**
     * ONE snapshot of what the admin reviews: the legs this press would pay, the beneficiary and the
     * exact request lists. The dialog shows it, the request carries it. If the withdrawal changes after
     * the dialog opened, nothing is sent (the signature no longer matches) and the review is redone.
     */
    interface Review {
        signature: string;
        views: ReturnType<typeof legView>[];
        executableIds: string[];
        /** what each submitted leg looked like (status, payout attempt, refund/payout present) */
        evidence: AttemptLeg[];
        redriveIds: Set<string>;
        expectedLegs: ReturnType<typeof expectedLegsFor>;
        /** the beneficiary shown for each PayNow leg (and sent with it) */
        beneficiaries: Map<string, { fullName: string; phone: string }>;
        payNow: boolean;
    }
    const takeReview = (w: WithdrawalRes): Review => {
        const exec = executableLegs(w);
        return {
            signature: legsSignature(w),
            views: exec.map(l => legView(l, {admin: true})),
            executableIds: exec.map(l => l.id),
            evidence: exec.map(attemptLegOf),
            // legs Airwallex has not confirmed: Approve re-sends them with the SAME payment reference (never a second payment)
            redriveIds: new Set(exec.filter(l => l.status === 'Processing').map(l => l.id)),
            expectedLegs: expectedLegsFor(w),
            beneficiaries: new Map(exec.flatMap(l => { const b = l.rail === 'PayNow' ? legBeneficiary(l) : null; return b ? [[l.id, b] as const] : []; })),
            payNow: exec.some(l => l.rail === 'PayNow' && !l.absorbedByFee),
        };
    };
    let review: Review = takeReview(withdrawal);
    $: if (!dialogOpen) review = takeReview(withdrawal);
    $: views = review.views;
    $: redriveIds = review.redriveIds;
    $: payNowLegs = views.filter(v => v.rail === 'PayNow' && !v.absorbedByFee);
    $: payNowLeg = review.payNow;
    $: totals = approveTotals(views);

    // a Switch / Mark paid in progress (or unresolved) on ANY leg changes what Approve would pay
    $: legBusy = legsOf(withdrawal).some(l => isLegLocked(legLockKey(id, l.id), $legLocks));
    $: canSubmit = !submitting && !legBusy && approvalState === 'ready' && safety.canSubmit(withdrawal);

    function onOpenChange(open: boolean) {
        if (!open) return;
        review = takeReview(withdrawal);
    }

    async function load(): Promise<unknown> {
        const res = await $api.vWithdrawalDetail2(id, "1.0", undefined, {cache: 'no-store'});
        if (!res.ok || !res.data?.principal) throw new Error('Withdrawal reload failed');
        return res.data;
    }

    // the durable evidence of an attempt lives in approve-attempt.ts and is enforced by the approval policy itself
    const hasOpenAttempt = (_w: WithdrawalRes, state: string): boolean =>
        (state === 'unknown' || state === 'blocked') && readApproveAttempt(id) !== null;
    $: attemptOpen = releasing || hasOpenAttempt(withdrawal, approvalState);

    async function refreshStatus(): Promise<WithdrawalRes | null> {
        const fresh = await safety.refresh(load);
        if (fresh) {
            localFailure = false;
            acceptedReading = false;
            withdrawal = fresh;
            dispatch('updated', fresh);
            void invalidateAll().catch(() => {});
        }
        return fresh;
    }

    // the manual fallback: re-reads the withdrawal and tells the admin how it went
    async function refreshNow() {
        noteAction();
        const fresh = await refreshStatus();
        noteAction();
        if (fresh) toast.info($_('withdrawals.approve.refreshed', {locale: $lang}));
        else toast.error($_('withdrawals.approve.refreshFailed', {locale: $lang}));
    }

    // the operator confirms the previous attempt did not go through: the only way to re-open Approve on an unchanged snapshot
    async function releaseAttempt() {
        if (releasing) return;
        if (!window.confirm($_('withdrawals.pieces.approve.releaseConfirm', {locale: $lang}))) return;
        releasing = true;
        noteAction();
        writeApproveAttempt(id, null);
        const fresh = await refreshStatus();
        releasing = false;
        noteAction();
        if (fresh) toast.info($_('withdrawals.pieces.approve.released', {locale: $lang}));
        else toast.error($_('withdrawals.approve.refreshFailed', {locale: $lang}));
    }

    async function approve() {
        if (submitting) return;
        if (!canSubmit) return;
        if (legsSignature(withdrawal) !== review.signature) {
            // the amounts or legs changed since the dialog was opened: nothing is sent
            toast.error($_('withdrawals.pieces.approve.changed', {locale: $lang}));
            dialogOpen = false;
            return;
        }
        if (!safety.begin(withdrawal)) return;
        writeApproveAttempt(id, {legs: review.evidence});
        submitting = true;
        noteAction();
        // the reviewed legs always travel with the request: zinc answers 409 legs_changed (nothing executed) on a mismatch
        const reviewedNow = review;
        // v1.12: no payeeName override for a Pieces approve (the name is fixed through the details first);
        // each PayNow leg travels with the beneficiary that was shown for it
        const body = {expectedLegs: reviewedNow.expectedLegs};
        const call = await callPieces(() => $api.vWithdrawalApproveCreate(id, "1.0", body), $_('withdrawals.approve.failed', {locale: $lang}));
        const accepted = call.kind === 'ok';
        const problem: ProblemLike | null = call.kind === 'problem' ? call.problem : null;
        if (problem) console.error(problem);
        // Lock first whatever the answer was: it may not describe what happened.
        safety.fail();
        acceptedReading = accepted;
        localFailure = !accepted;
        const fresh = await refreshStatus();
        noteAction();
        // a read-back that failed leaves us without evidence: no calm "sending" note then
        if (!fresh) {
            acceptedReading = false;
            localFailure = true;
        }
        submitting = false;
        if (accepted) {
            // trust only the fresh GET, and only for the reviewed legs (re-sent ones aside): each must show a start (status moved on, or a refund / payout now exists)
            const toStart = reviewedNow.evidence.filter(l => !reviewedNow.redriveIds.has(l.id));
            const started = fresh ? toStart.filter(l => legStarted(fresh, l)) : [];
            if (fresh && toStart.length > 0 && started.length === toStart.length) {
                toast.info($_('withdrawals.pieces.approve.started', {locale: $lang}));
                dialogOpen = false;
            } else if (fresh && started.length > 0) {
                toast.error($_('withdrawals.pieces.approve.partial', {locale: $lang}));
            } else {
                toast.error($_('withdrawals.approve.statusUnknown', {locale: $lang}));
            }
            return;
        }
        const p = problem as ProblemLike | null;
        toast.error(describeProblem(p, (k, values) => $_(k, {locale: $lang, values}), $_('withdrawals.approve.failed', {locale: $lang})));
    }
</script>

<div class="flex flex-col gap-2 w-full {wide ? '' : 'lg:max-w-56'}" data-testid="approve-pieces">
    <Dialog.Root bind:open={dialogOpen} {onOpenChange}>
        <Dialog.Trigger disabled={!availability.allowed} class="w-full {wide ? 'min-h-[48px] text-base' : ''} {buttonVariants({ variant: 'default' })}" data-testid="approve-trigger">
            {#if wide && !remaining && payAmount != null}{$_('withdrawals.pieces.approve.triggerPay', {locale: $lang, values: {amount: formatMoney(payAmount, $lang)}})}{:else}{$_(remaining ? 'withdrawals.pieces.approve.payRemaining' : 'withdrawals.approve.trigger', {locale: $lang})}{/if}
        </Dialog.Trigger>
        <Dialog.Content class="max-h-full overflow-y-auto">
            {#if needsStatusRefresh && notice}
                <ApprovalNotice {notice} {withdrawal} refreshing={approvalState === 'refreshing'} on:refresh={refreshNow}>
                    {#if attemptOpen}
                        <Button variant="outline" size="sm" on:click={releaseAttempt} disabled={releasing} data-testid="release-approve">
                            {#if releasing}<LucideLoader class="mr-1 h-3 w-3 animate-spin"/>{/if}
                            {$_(releasing ? 'actions.releasing' : 'withdrawals.pieces.approve.release', {locale: $lang})}
                        </Button>
                    {/if}
                </ApprovalNotice>
            {/if}
            <Dialog.Header>
                <Dialog.Title>{$_(remaining ? 'withdrawals.pieces.approve.payRemaining' : 'withdrawals.approve.title', {locale: $lang})}</Dialog.Title>
                <ApproveFor username={withdrawal.user?.username} amount={withdrawal.principal.record.amount}/>
                <Dialog.Description>
                    <div class="flex flex-col gap-4">
                        <p class="text-justify py-2">{$_(remaining ? 'withdrawals.pieces.approve.instructionsRemaining' : 'withdrawals.pieces.approve.instructions', {locale: $lang})}</p>
                        {#if source}
                            <p class="text-sm font-medium text-foreground" data-testid="approve-source">
                                {#if source.kind === 'card'}
                                    {$_('withdrawals.sources.sourceCard', {locale: $lang, values: {card: source.cardLabel || $_(CARD_UNKNOWN_KEY, {locale: $lang})}})}
                                {:else}
                                    {$_('withdrawals.sources.sourcePayNow', {locale: $lang})}
                                {/if}
                            </p>
                        {/if}
                        {#if showStoredDetails}
                            <div class="flex flex-col gap-2" data-testid="approve-paynow-details">
                                <div class="flex flex-col gap-1">
                                    <label for="approve-pn-name-{id}" class="text-sm text-foreground">{$_('withdrawals.sources.nameLabel', {locale: $lang})}</label>
                                    <Input id="approve-pn-name-{id}" readonly value={storedName} data-testid="approve-paynow-name"/>
                                </div>
                                <div class="flex flex-col gap-1">
                                    <label for="approve-pn-phone-{id}" class="text-sm text-foreground">{$_('withdrawals.pieces.details.phone', {locale: $lang})}</label>
                                    <Input id="approve-pn-phone-{id}" readonly value={storedPhone} data-testid="approve-paynow-phone"/>
                                </div>
                                <p class="text-xs text-muted-foreground">{$_('withdrawals.sources.detailsReadOnly', {locale: $lang})}</p>
                            </div>
                        {/if}
                        <ul class="flex flex-col gap-3 text-sm" data-testid="approve-legs">
                            {#each views as v (v.id)}
                                <li class="flex flex-col gap-1 rounded-lg border p-3" data-testid="approve-leg">
                                    <div class="flex justify-between gap-2">
                                        <span class="min-w-0 break-words font-medium text-foreground">
                                            {#if v.rail === 'Card'}
                                                {$_('withdrawals.pieces.leg.cardTitle', {locale: $lang, values: {card: v.cardLabel || $_(CARD_UNKNOWN_KEY, {locale: $lang})}})}
                                            {:else}
                                                {$_('withdrawals.pieces.leg.payNowTitle', {locale: $lang})} · {review.beneficiaries.get(v.id)?.fullName ?? ''} {readablePhone(review.beneficiaries.get(v.id)?.phone)}
                                            {/if}
                                        </span>
                                        <span class="shrink-0 font-semibold tabular-nums">
                                            {#if v.absorbedByFee}{$_('withdrawals.pieces.quote.absorbed', {locale: $lang})}{:else}{formatMoney(v.net, $lang)}{/if}
                                        </span>
                                    </div>
                                    <div class="text-xs text-muted-foreground tabular-nums" data-testid="approve-leg-money">
                                        {$_('withdrawals.pieces.leg.gross', {locale: $lang})} {formatMoney(v.gross, $lang)} · {$_('withdrawals.pieces.quote.fee', {locale: $lang})} −{formatMoney(v.fee, $lang)} · {$_('withdrawals.pieces.leg.net', {locale: $lang})} {formatMoney(v.net, $lang)}
                                    </div>
                                    <LegSources slices={v.slices} testid="approve-leg-sources"/>
                                    {#if redriveIds.has(v.id)}
                                        <span class="text-xs text-muted-foreground" data-testid="redrive-note">{$_('withdrawals.pieces.approve.redriveNote', {locale: $lang})}</span>
                                    {/if}
                                </li>
                            {/each}
                        </ul>
                        <dl class="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm tabular-nums" data-testid="approve-totals">
                            <dt class="text-muted-foreground">{$_('withdrawals.admin.requested', {locale: $lang})}</dt>
                            <dd class="text-right">{formatMoney(totals.gross, $lang)}</dd>
                            <dt class="text-muted-foreground">{$_('withdrawals.pieces.quote.fee', {locale: $lang})}</dt>
                            <dd class="text-right">−{formatMoney(totals.fee, $lang)}</dd>
                            <dt class="font-semibold">{$_('withdrawals.admin.sendsTotal', {locale: $lang})}</dt>
                            <dd class="text-right font-bold">{formatMoney(totals.net, $lang)}</dd>
                        </dl>
                        {#if payNowLeg}
                            {#each payNowLegs as l (l.id)}
                                <p class="text-destructive font-medium text-sm" data-testid="sends-now">
                                    {$_('withdrawals.pieces.approve.sendsTo', {locale: $lang, values: {net: formatMoney(l.net, $lang), name: review.beneficiaries.get(l.id)?.fullName ?? '', phone: readablePhone(review.beneficiaries.get(l.id)?.phone)}})}
                                </p>
                            {/each}
                        {/if}
                        {#if legBusy}
                            <p class="text-sm text-destructive" data-testid="approve-leg-busy">{$_('withdrawals.pieces.approve.legBusy', {locale: $lang})}</p>
                        {/if}
                        <Button on:click={approve} disabled={!canSubmit} data-testid="approve-confirm">
                            {#if submitting}<LucideLoader class="mr-2 h-4 w-4 animate-spin"/>{/if}
                            {$_(submitting ? 'actions.approving' : 'actions.approve', {locale: $lang})}
                        </Button>
                    </div>
                </Dialog.Description>
            </Dialog.Header>
        </Dialog.Content>
    </Dialog.Root>
    {#if !availability.allowed && availability.reason !== 'locked'}
        <p class="text-xs text-muted-foreground" data-testid="approve-blocked-reason">
            {$_(`withdrawals.pieces.approveBlocked.${availability.reason}`, {locale: $lang})}
        </p>
    {/if}
    {#if needsStatusRefresh && notice && !dialogOpen}
        <!-- in the admin panel the note leads the Action card, above the (locked) button -->
        <div class={wide ? 'order-first' : ''}>
            <ApprovalNotice {notice} {withdrawal} refreshing={approvalState === 'refreshing'} on:refresh={refreshNow}>
                {#if attemptOpen}
                    <Button variant="outline" size="sm" on:click={releaseAttempt} disabled={releasing} data-testid="release-approve">
                        {#if releasing}<LucideLoader class="mr-1 h-3 w-3 animate-spin"/>{/if}
                        {$_(releasing ? 'actions.releasing' : 'withdrawals.pieces.approve.release', {locale: $lang})}
                    </Button>
                {/if}
            </ApprovalNotice>
        </div>
    {/if}
</div>
