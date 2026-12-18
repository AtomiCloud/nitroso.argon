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
    import {isLegLocked, legLockKey, legLocks} from "./leg-actions";
    import {CARD_UNKNOWN_KEY} from "./badges";
    import {expectedLegsFor, expectedPayNowFor, legsOf, legsSignature, executableLegs, legView, piecesApprovalPolicy, piecesApproveAvailability, piecesApproveGate} from "./legs";
    import {hasProblemCode, problemI18nKey, type ProblemLike} from "./problem";

    export let withdrawal: WithdrawalRes;

    const dispatch = createEventDispatcher<{updated: WithdrawalRes}>();
    const id = withdrawal.principal.id;
    const safety = new ApprovalSafety<WithdrawalRes>(id, undefined, piecesApprovalPolicy);

    let dialogOpen = false;
    let submitting = false;

    $: approvalState = approvalStateFor(id, $approvalStates);
    $: availability = piecesApproveAvailability(withdrawal, approvalState);
    // 'blocked' is a normal, explained state (the gate shows why); only an unread outcome needs a refresh
    $: needsStatusRefresh = approvalState === 'unknown' || approvalState === 'refreshing';
    $: remaining = withdrawal.principal.status.status !== 'Pending';

    /**
     * ONE snapshot of what the admin reviews: the legs this press would pay, the beneficiary and the
     * exact request lists. The dialog shows it, the request carries it. If the withdrawal changes after
     * the dialog opened, nothing is sent (the signature no longer matches) and the review is redone.
     */
    interface Review {
        signature: string;
        views: ReturnType<typeof legView>[];
        executableIds: string[];
        redriveIds: Set<string>;
        expectedLegs: ReturnType<typeof expectedLegsFor>;
        beneficiary: ReturnType<typeof expectedPayNowFor>;
        payNow: boolean;
    }
    const takeReview = (w: WithdrawalRes): Review => {
        const exec = executableLegs(w);
        return {
            signature: legsSignature(w),
            views: exec.map(l => legView(l, {admin: true})),
            executableIds: exec.map(l => l.id),
            // legs Airwallex has not confirmed: Approve re-sends them with the SAME payment reference (never a second payment)
            redriveIds: new Set(exec.filter(l => l.status === 'Processing').map(l => l.id)),
            expectedLegs: expectedLegsFor(w),
            beneficiary: expectedPayNowFor(w),
            payNow: exec.some(l => l.rail === 'PayNow' && !l.absorbedByFee),
        };
    };
    let review: Review = takeReview(withdrawal);
    $: if (!dialogOpen) review = takeReview(withdrawal);
    $: views = review.views;
    $: redriveIds = review.redriveIds;
    $: payNowLegs = views.filter(v => v.rail === 'PayNow' && !v.absorbedByFee);
    $: payNowLeg = review.payNow;

    // the PayNow payee's legal name: prefilled from the withdrawal, confirmed by the admin
    let payeeName = "";
    let payeeTouched = false;
    let serverPayeeError = false;
    $: payeeError = payNowLeg ? validatePayeeName(payeeName) : null;
    // a Switch / Mark paid in progress (or unresolved) on ANY leg changes what Approve would pay
    $: legBusy = legsOf(withdrawal).some(l => isLegLocked(legLockKey(id, l.id), $legLocks));
    $: canSubmit = !submitting && !legBusy && approvalState === 'ready' && safety.canSubmit(withdrawal) && payeeError == null;

    function onOpenChange(open: boolean) {
        if (!open) return;
        review = takeReview(withdrawal);
        payeeName = withdrawal.principal.payNowFullName ?? withdrawal.principal.payeeName ?? "";
        payeeTouched = false;
        serverPayeeError = false;
    }

    async function load(): Promise<unknown> {
        const res = await $api.vWithdrawalDetail2(id, "1.0", undefined, {cache: 'no-store'});
        if (!res.ok || !res.data?.principal) throw new Error('Withdrawal reload failed');
        return res.data;
    }

    async function refreshStatus(): Promise<WithdrawalRes | null> {
        const fresh = await safety.refresh(load);
        if (fresh) {
            withdrawal = fresh;
            dispatch('updated', fresh);
            void invalidateAll().catch(() => {});
        }
        return fresh;
    }

    async function approve() {
        if (submitting) return;
        payeeTouched = true;
        serverPayeeError = false;
        if (!canSubmit) return;
        if (legsSignature(withdrawal) !== review.signature) {
            // the amounts or legs changed since the dialog was opened: nothing is sent
            toast.error($_('withdrawals.pieces.approve.changed', {locale: $lang}));
            dialogOpen = false;
            return;
        }
        if (!safety.begin(withdrawal)) return;
        submitting = true;
        // the reviewed legs always travel with the request: zinc answers 409 legs_changed (nothing executed) on a mismatch
        const reviewedNow = review;
        const body = {
            ...(reviewedNow.payNow ? {payeeName: normalizePayeeName(payeeName)} : {}),
            expectedLegs: reviewedNow.expectedLegs,
            ...(reviewedNow.beneficiary ? {expectedPayNow: reviewedNow.beneficiary} : {}),
        };
        const call = await callPieces(() => $api.vWithdrawalApproveCreate(id, "1.0", body), $_('withdrawals.approve.failed', {locale: $lang}));
        const accepted = call.kind === 'ok';
        const problem: ProblemLike | null = call.kind === 'problem' ? call.problem : null;
        if (problem) console.error(problem);
        // Lock first whatever the answer was: it may not describe what happened.
        safety.fail();
        const fresh = await refreshStatus();
        submitting = false;
        if (accepted) {
            // trust only the fresh GET, and only the legs that were reviewed: each (re-sent ones aside) must have left the executable set
            const stillExec = fresh ? new Set(executableLegs(fresh).map(l => l.id)) : null;
            const fresh1 = reviewedNow.executableIds.filter(x => !reviewedNow.redriveIds.has(x));
            if (stillExec && fresh1.length > 0 && fresh1.every(x => !stillExec.has(x))) {
                toast.info($_('withdrawals.pieces.approve.started', {locale: $lang}));
                dialogOpen = false;
            } else if (stillExec && fresh1.some(x => !stillExec.has(x))) {
                toast.error($_('withdrawals.pieces.approve.partial', {locale: $lang}));
            } else {
                toast.error($_('withdrawals.approve.statusUnknown', {locale: $lang}));
            }
            return;
        }
        const p = problem as ProblemLike | null;
        if (hasProblemCode(p, 'payee_name_invalid') || hasProblemCode(p, 'paynow_details_required')) {
            serverPayeeError = true;
            return;
        }
        const key = problemI18nKey(p);
        toast.error(key ? $_(key, {locale: $lang}) : (p?.detail ?? $_('withdrawals.approve.failed', {locale: $lang})));
    }
</script>

<div class="flex flex-col gap-2 w-full lg:max-w-56" data-testid="approve-pieces">
    <Dialog.Root bind:open={dialogOpen} {onOpenChange}>
        <Dialog.Trigger disabled={!availability.allowed} class="w-full {buttonVariants({ variant: 'default' })}">
            {$_(remaining ? 'withdrawals.pieces.approve.payRemaining' : 'withdrawals.approve.trigger', {locale: $lang})}
        </Dialog.Trigger>
        <Dialog.Content class="max-h-full overflow-y-auto">
            {#if needsStatusRefresh}
                <p role="status" class="text-destructive">{$_('withdrawals.approve.statusUnknown', {locale: $lang})}</p>
                <Button variant="outline" on:click={refreshStatus} disabled={approvalState === 'refreshing'}>
                    {$_('withdrawals.payout.refresh', {locale: $lang})}
                </Button>
            {/if}
            <Dialog.Header>
                <Dialog.Title>{$_(remaining ? 'withdrawals.pieces.approve.payRemaining' : 'withdrawals.approve.title', {locale: $lang})}</Dialog.Title>
                <Dialog.Description>
                    <div class="flex flex-col gap-4">
                        <p class="text-justify py-2">{$_(remaining ? 'withdrawals.pieces.approve.instructionsRemaining' : 'withdrawals.pieces.approve.instructions', {locale: $lang})}</p>
                        <ul class="flex flex-col gap-1 text-sm" data-testid="approve-legs">
                            {#each views as v (v.id)}
                                <li class="flex justify-between gap-2">
                                    <span>
                                        {#if v.rail === 'Card'}
                                            {$_('withdrawals.pieces.leg.cardTitle', {locale: $lang, values: {card: v.cardLabel || $_(CARD_UNKNOWN_KEY, {locale: $lang})}})}
                                        {:else}
                                            {$_('withdrawals.pieces.leg.payNowTitle', {locale: $lang})} · {maskPayNow(withdrawal.principal.payNowPhone)}
                                        {/if}
                                    </span>
                                    {#if redriveIds.has(v.id)}
                                        <span class="text-xs text-muted-foreground" data-testid="redrive-note">{$_('withdrawals.pieces.approve.redriveNote', {locale: $lang})}</span>
                                    {/if}
                                    <span class="tabular-nums">
                                        {#if v.absorbedByFee}{$_('withdrawals.pieces.quote.absorbed', {locale: $lang})}{:else}{formatMoney(v.net, $lang)}{/if}
                                    </span>
                                </li>
                            {/each}
                        </ul>
                        {#if payNowLeg}
                            <div class="flex flex-col gap-1">
                                <label for="pp-payee-{id}" class="text-sm font-medium text-foreground">{$_('withdrawals.approve.payeeLabel', {locale: $lang})}</label>
                                <Input id="pp-payee-{id}" type="text" autocomplete="off" maxlength={200} bind:value={payeeName}
                                       on:blur={() => payeeTouched = true} on:input={() => serverPayeeError = false}
                                       aria-invalid={(payeeTouched && payeeError != null) || serverPayeeError}/>
                                <p class="text-xs text-muted-foreground">{$_('withdrawals.approve.payeeHint', {locale: $lang})}</p>
                                {#if serverPayeeError}
                                    <p class="text-xs text-destructive" role="alert">{$_('withdrawals.approve.payeeInvalid', {locale: $lang})}</p>
                                {:else if payeeTouched && payeeError}
                                    <p class="text-xs text-destructive" role="alert">{$_(`withdrawals.approve.payeeError.${payeeError}`, {locale: $lang})}</p>
                                {/if}
                            </div>
                            {#each payNowLegs as l (l.id)}
                                <p class="text-destructive font-medium text-sm" data-testid="sends-now">
                                    {$_('withdrawals.approve.sendsNow', {locale: $lang, values: {net: formatMoney(l.net, $lang), payNowNumber: maskPayNow(withdrawal.principal.payNowPhone)}})}
                                </p>
                            {/each}
                        {/if}
                        {#if legBusy}
                            <p class="text-sm text-destructive" data-testid="approve-leg-busy">{$_('withdrawals.pieces.approve.legBusy', {locale: $lang})}</p>
                        {/if}
                        <Button on:click={approve} disabled={!canSubmit} data-testid="approve-confirm">
                            {#if submitting}<LucideLoader class="mr-2 h-4 w-4 animate-spin"/>{/if}
                            {$_('actions.approve', {locale: $lang})}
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
    {#if needsStatusRefresh && !dialogOpen}
        <div class="flex flex-col gap-2 text-sm">
            <p role="status" class="text-destructive">{$_('withdrawals.approve.statusUnknown', {locale: $lang})}</p>
            <Button variant="outline" on:click={refreshStatus} disabled={approvalState === 'refreshing'}>
                {$_('withdrawals.payout.refresh', {locale: $lang})}
            </Button>
        </div>
    {/if}
</div>
