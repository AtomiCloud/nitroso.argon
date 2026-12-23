<script lang="ts">
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    /**
     * Admin tools for a leg Airwallex DEFINITIVELY failed: "Switch to PayNow"
     * (card legs) and "Mark paid" (receipt upload). Both only enable when
     * legActionGate allows, and both run under the same lost-response lock as
     * Approve: after any unclear outcome the leg stays locked until a fresh GET
     * of the withdrawal has been read.
     */
    import {createEventDispatcher, tick} from "svelte";
    import {Button, buttonVariants} from "$lib/components/ui/button";
    //@ts-ignore
    import * as Dialog from "$lib/components/ui/dialog";
    import {callPieces} from "./call";
    import {api} from "../../../../../store";
    import {toast} from "svelte-sonner";
    import {invalidateAll} from "$app/navigation";
    import type {WithdrawalLegRes, WithdrawalRes} from "$lib/api/core/data-contracts";
    import {LucideLoader} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatEventDateTime} from "$lib/i18n";
    import {approvalStates, approvalStateFor} from "../approval";
    import {isReturningToWallet, isSingleSource, isCardCashOutLeg, legActionGate, legsOf, manualLegActionGate, parsePiecesWithdrawal, reevaluatePiecesApproval, type LegAction} from "./legs";
    import {Textarea} from "$lib/components/ui/textarea";
    import {LegActionGuard, legLockKey, legLocks, isLegLocked, releaseLegLock, type LegCallOutcome} from "./leg-actions";
    import {describeProblem, isDefinitiveRejection, type ProblemLike} from "./problem";
    import {noteAction} from "../live-status";
    import {page} from "$app/stores";
    import {isOwner} from "$lib/roles/roles";
    import {AlertTriangle} from "lucide-svelte";
    import {CASH_OUT_NOTE_MIN, unknownRefundOverride} from "./pay-by-hand";
    import {Input} from "$lib/components/ui/input";

    type CallResult = {ok: boolean; problem?: ProblemLike};

    export let withdrawal: WithdrawalRes;
    export let leg: WithdrawalLegRes;
    /** the viewer is an owner; null = read it from the signed-in session */
    export let viewerIsOwner: boolean | null = null;

    const dispatch = createEventDispatcher<{updated: WithdrawalRes}>();
    const guard = new LegActionGuard();
    const wid = withdrawal.principal.id;

    let switchOpen = false;
    let markOpen = false;
    let claimOpen = false;
    let lateOpen = false;
    let claimNote = "";
    let lateNote = "";
    // zinc round 3: the owner's override of an UNKNOWN refund: the request key retyped exactly
    let lateKey = "";
    // zinc caps both notes at 500 characters and requires one
    const NOTE_MAX = 500;
    let files: FileList | null = null;
    let markVia: 'paynow' | 'bank' = 'paynow';
    let markAck = false;
    let markNote = "";
    let switchNote = "";
    let busy = false;
    // which action is running, so only ITS button shows the optimistic label
    let busyAction: LegAction | null = null;
    let unclear = false;
    let resolving = false;

    $: state = approvalStateFor(wid, $approvalStates);
    // ONE lock per leg: Switch and Mark paid exclude each other
    $: locked = isLegLocked(legLockKey(wid, leg.id), $legLocks);
    $: viewerOwner = viewerIsOwner ?? isOwner($page.data.session);
    // switching card money to PayNow is owner only, with a typed reason (zinc: 403 / card_cash_out_note_required)
    $: switchGate = legActionGate(withdrawal, leg.id, 'switchToPayNow', state, locked, viewerOwner);
    $: switchNoteOk = switchNote.trim().length >= CASH_OUT_NOTE_MIN && switchNote.trim().length <= NOTE_MAX;
    $: markGate = legActionGate(withdrawal, leg.id, 'markPaid', state, locked, viewerOwner);
    // a CARD part marked paid is card money paid out as cash: owner only, the red warning, the tick and a typed reason
    // (a PayNow part funded by card money counts too, e.g. one a card part was switched onto)
    $: isCardLeg = isCardCashOutLeg(leg);
    $: markCardOk = !isCardLeg || (markAck && markNote.trim().length >= CASH_OUT_NOTE_MIN);
    // claiming only exists to pay a failed card part as cash: owner only
    $: claimGate = manualLegActionGate(withdrawal, leg.id, 'claimManual', state, locked, viewerOwner);
    $: releaseGate = manualLegActionGate(withdrawal, leg.id, 'releaseManual', state, locked);
    $: lateGate = manualLegActionGate(withdrawal, leg.id, 'resolveLate', state, locked);
    $: claimNoteOk = claimNote.trim().length > 0 && claimNote.trim().length <= NOTE_MAX;
    $: lateNoteOk = lateNote.trim().length > 0 && lateNote.trim().length <= NOTE_MAX;
    // a retained refund that Airwallex lists nowhere: only an owner may resolve past it (typed key + reason of 10+)
    $: unknownRefund = unknownRefundOverride(leg, viewerOwner, lateNote, lateKey);
    $: file = files?.[0] ?? null;
    // v2.0: a single-source withdrawal never switches a card leg to PayNow (a failed card refund goes back to the wallet)
    $: single = isSingleSource(withdrawal);
    // a leg whose money went back to the wallet has nothing left to resolve here
    $: failedHere = leg.definitivelyFailed && leg.status !== 'ReturnedToWallet';
    // Z8: the money is on its way back to the wallet (Airwallex has not confirmed the failure yet): Mark paid is locked
    $: returning = isReturningToWallet(withdrawal);

    async function reload(): Promise<boolean> {
        const res = await $api.vWithdrawalDetail2(wid, "1.0", undefined, {cache: 'no-store'});
        if (!res.ok) return false;
        const fresh = parsePiecesWithdrawal(res.data);
        if (!fresh || fresh.principal.id !== wid) return false;
        withdrawal = fresh;
        dispatch('updated', fresh);
        // the repair may have made Approve safe (or unsafe) again: re-judge it from this fresh read
        void reevaluatePiecesApproval(wid, async () => fresh);
        void invalidateAll().catch(() => {});
        return true;
    }

    /** what makes a leg visibly different after an action: status, failure flag and whether a refund/payout exists */
    // The marker keeps the ACTION; only the transition that action causes counts as its outcome
    // (Switch -> SwitchedToPayNow, Mark paid -> Completed), not any incidental change of the leg
    const TARGET: Record<string, (l: WithdrawalLegRes) => boolean> = {
        switchToPayNow: l => l.status === 'SwitchedToPayNow',
        markPaid: l => l.status === 'Completed',
        // zinc #106: the claim is durable on the leg; a release hands it back (the return may run at once)
        claimManual: l => l.manualClaimed === true,
        releaseManual: l => l.manualClaimed !== true,
        resolveLate: l => l.lateSettlementOpen !== true,
    };
    const legSig = (action: string): string => `${action}|${leg.status}`;
    const reached = (before: string): boolean => {
        const now = legsOf(withdrawal).find(x => x.id === leg.id);
        return now != null && (TARGET[before.split('|')[0]]?.(now) ?? false);
    };

    const DONE_KEY: Record<LegAction, string> = {
        switchToPayNow: 'withdrawals.pieces.leg.switchDone',
        markPaid: 'withdrawals.pieces.leg.markPaidDone',
        claimManual: 'withdrawals.pieces.leg.claimDone',
        releaseManual: 'withdrawals.pieces.leg.releaseClaimDone',
        resolveLate: 'withdrawals.pieces.leg.resolveLateDone',
    };

    async function run(action: LegAction, call: () => Promise<CallResult>) {
        if (busy) return;
        // decide again at the moment of the click: the screen may be stale or the leg may have moved
        const gate = action === 'claimManual' || action === 'releaseManual' || action === 'resolveLate'
            ? manualLegActionGate(withdrawal, leg.id, action, state, false, viewerOwner)
            : legActionGate(withdrawal, leg.id, action, state, false, viewerOwner);
        if (!gate.allowed) {
            toast.error($_('withdrawals.pieces.leg.actionFailed', {locale: $lang}));
            return;
        }
        busy = true;
        noteAction();
        busyAction = action;
        unclear = false;
        let shown: ProblemLike | null = null;
        const result = await guard.run(
            legLockKey(wid, leg.id),
            async (): Promise<LegCallOutcome> => {
                const r = await call();
                if (r.ok) return {kind: 'ok'};
                shown = r.problem ?? null;
                return isDefinitiveRejection(r.problem) ? {kind: 'rejected'} : {kind: 'ambiguous'};
            },
            reload,
            legSig(action),
            reached,
        );
        busy = false;
        noteAction();
        busyAction = null;
        if (result === 'done') {
            toast.info($_(DONE_KEY[action], {locale: $lang}));
            switchOpen = markOpen = claimOpen = lateOpen = false;
            claimNote = lateNote = lateKey = "";
        } else if (result === 'rejected') {
            toast.error(describeProblem(shown as ProblemLike | null, (k, values) => $_(k, {locale: $lang, values}), $_('withdrawals.pieces.leg.actionFailed', {locale: $lang})));
        } else {
            unclear = true;
        }
    }

    const asResult = async <T,>(p: Promise<import("./call").PiecesCall<T>>): Promise<CallResult> => {
        const r = await p;
        return r.kind === 'ok' ? {ok: true} : {ok: false, problem: r.problem};
    };

    const doSwitch = () =>
        run('switchToPayNow', () =>
            asResult(callPieces(() => $api.vWithdrawalLegSwitchToPaynowCreate(wid, leg.id, "1.0", {note: switchNote.trim()}), $_('withdrawals.pieces.leg.actionFailed', {locale: $lang}))));

    const doMarkPaid = () => {
        const f = file;
        if (!f) return Promise.resolve();
        return run('markPaid', () =>
            asResult(callPieces(() => $api.vWithdrawalLegMarkPaidCreate(wid, leg.id, "1.0",
                isCardLeg ? {file: f, paidVia: markVia, acknowledgeCardCashOut: markAck, note: markNote.trim()} : {file: f}),
                $_('withdrawals.pieces.leg.actionFailed', {locale: $lang}))));
    };

    const doClaim = () => {
        const note = claimNote.trim();
        if (!claimNoteOk) return Promise.resolve();
        return run('claimManual', () =>
            asResult(callPieces(() => $api.vWithdrawalLegClaimManualCreate(wid, leg.id, "1.0", {note}), $_('withdrawals.pieces.leg.actionFailed', {locale: $lang}))));
    };

    const doRelease = () => {
        if (!window.confirm($_('withdrawals.pieces.leg.releaseClaimConfirm', {locale: $lang}))) return Promise.resolve();
        return run('releaseManual', () =>
            asResult(callPieces(() => $api.vWithdrawalLegReleaseManualCreate(wid, leg.id, "1.0"), $_('withdrawals.pieces.leg.actionFailed', {locale: $lang}))));
    };

    const doResolveLate = () => {
        const note = lateNote.trim();
        if (!lateNoteOk) return Promise.resolve();
        // an unknown refund: nothing is sent until the owner has retyped the exact key and written what they checked
        if (unknownRefund.unknown && !unknownRefund.ready) return Promise.resolve();
        const body = unknownRefund.unknown ? {note, overrideRequestKey: unknownRefund.key} : {note};
        return run('resolveLate', () =>
            asResult(callPieces(() => $api.vWithdrawalLegResolveLateSettlementCreate(wid, leg.id, "1.0", body), $_('withdrawals.pieces.leg.actionFailed', {locale: $lang}))));
    };

    async function resolveUnclear() {
        // only an UNRESOLVED lock can be resolved from here, never one still running, and only if the leg visibly moved
        if (resolving) return;
        resolving = true;
        const ok = await guard.resolve(legLockKey(wid, leg.id), reload, reached);
        unclear = !ok;
        resolving = false;
        if (ok) toast.info($_('withdrawals.approve.refreshed', {locale: $lang}));
        else toast.error($_('withdrawals.approve.refreshFailed', {locale: $lang}));
    }

    // the admin confirms the first attempt did not go through (or was not made): the only way to lift an unchanged lock
    let releasingLock = false;
    async function releaseManually() {
        if (releasingLock) return;
        if (!window.confirm($_('withdrawals.pieces.leg.releaseConfirm', {locale: $lang}))) return;
        releasingLock = true;
        noteAction();
        // let the spinner paint before the lock (and this whole panel) goes away
        await tick();
        releaseLegLock(legLockKey(wid, leg.id));
        releasingLock = false;
        noteAction();
        toast.info($_('withdrawals.pieces.leg.lockReleased', {locale: $lang}));
    }
</script>

{#if locked || failedHere || leg.lateSettlementOpen === true || (leg.rail === 'Card' && leg.railChanged === true && leg.status !== 'ReturnedToWallet')}
    <div class="flex flex-col gap-2 pt-2 border-t" data-testid="leg-actions-{leg.id}">
        {#if leg.lateSettlementOpen === true}
            <p class="text-sm text-destructive" data-testid="late-settlement-hint">{$_(leg.rail === 'PayNow' ? 'withdrawals.payByHand.latePayNowHint' : 'withdrawals.pieces.leg.lateSettlementHint', {locale: $lang})}</p>
        {:else if failedHere}
            <p class="text-sm text-destructive">{$_(single ? 'withdrawals.sources.failedHintSingle' : 'withdrawals.pieces.leg.failedHint', {locale: $lang})}</p>
        {:else if leg.railChanged}
            <p class="text-sm text-destructive">{$_(single ? 'withdrawals.sources.railChangedHintSingle' : 'withdrawals.pieces.leg.railChangedHint', {locale: $lang})}</p>
        {/if}
        <div class="flex flex-wrap gap-2">
            {#if leg.rail === 'Card' && !single}
                <Dialog.Root bind:open={switchOpen}>
                    <Dialog.Trigger disabled={!switchGate.allowed || busy} class="min-h-[44px] {buttonVariants({ variant: 'outline' })}" data-testid="switch-trigger">
                        {$_('withdrawals.pieces.leg.switchToPayNow', {locale: $lang})}
                    </Dialog.Trigger>
                    <Dialog.Content>
                        <Dialog.Header>
                            <Dialog.Title>{$_('withdrawals.pieces.leg.switchToPayNow', {locale: $lang})}</Dialog.Title>
                            <Dialog.Description>
                                <div class="flex flex-col gap-4">
                                    <p class="text-justify py-2">{$_('withdrawals.pieces.leg.switchConfirm', {locale: $lang, values: {amount: formatMoney(leg.net, $lang)}})}</p>
                                    <label class="flex flex-col gap-1 text-sm"><span class="font-medium">{$_('withdrawals.payByHand.switchNote', {locale: $lang, values: {min: CASH_OUT_NOTE_MIN}})}</span>
                                        <textarea class="min-h-[44px] w-full rounded-md border bg-background px-3 py-2 text-sm" rows="2" maxlength={NOTE_MAX} bind:value={switchNote} data-testid="switch-note"></textarea></label>
                                    <Button on:click={doSwitch} disabled={!switchGate.allowed || busy || !switchNoteOk} data-testid="switch-submit">
                                        {#if busy}<LucideLoader class="mr-2 h-4 w-4 animate-spin"/>{/if}
                                        {$_(busyAction === 'switchToPayNow' ? 'actions.switching' : 'withdrawals.pieces.leg.switchToPayNow', {locale: $lang})}
                                    </Button>
                                </div>
                            </Dialog.Description>
                        </Dialog.Header>
                    </Dialog.Content>
                </Dialog.Root>
                {#if switchGate.reason === 'ownerOnly'}
                    <p class="w-full text-xs text-muted-foreground" data-testid="switch-owner-only">{$_('withdrawals.payByHand.ownerOnlyNote', {locale: $lang})}</p>
                {/if}
            {/if}
            {#if leg.lateSettlementOpen !== true}
            {#if claimGate.allowed || (single && leg.rail === 'Card' && failedHere && leg.manualClaimed !== true)}
                <Dialog.Root bind:open={claimOpen}>
                    <Dialog.Trigger disabled={!claimGate.allowed || busy} class="min-h-[44px] {buttonVariants({ variant: 'default' })}" data-testid="claim-trigger">
                        {$_('withdrawals.pieces.leg.claimManual', {locale: $lang})}
                    </Dialog.Trigger>
                    <Dialog.Content>
                        <Dialog.Header>
                            <Dialog.Title>{$_('withdrawals.pieces.leg.claimManual', {locale: $lang})}</Dialog.Title>
                            <Dialog.Description>
                                <div class="flex flex-col gap-4">
                                    <p class="text-justify py-2">{$_('withdrawals.pieces.leg.claimConfirm', {locale: $lang, values: {amount: formatMoney(leg.net, $lang)}})}</p>
                                    <Textarea placeholder={$_('withdrawals.pieces.leg.claimNote', {locale: $lang})} maxlength={NOTE_MAX} bind:value={claimNote} data-testid="claim-note"/>
                                    <Button on:click={doClaim} disabled={!claimGate.allowed || busy || !claimNoteOk} data-testid="claim-submit">
                                        {#if busy}<LucideLoader class="mr-2 h-4 w-4 animate-spin"/>{/if}
                                        {$_(busyAction === 'claimManual' ? 'actions.claiming' : 'withdrawals.pieces.leg.claimManual', {locale: $lang})}
                                    </Button>
                                </div>
                            </Dialog.Description>
                        </Dialog.Header>
                    </Dialog.Content>
                </Dialog.Root>
            {/if}
            {#if claimGate.reason === 'ownerOnly'}
                <p class="w-full text-xs text-muted-foreground" data-testid="claim-owner-only">{$_('withdrawals.payByHand.ownerOnlyNote', {locale: $lang})}</p>
            {/if}
            {#if releaseGate.allowed}
                <Button variant="outline" class="min-h-[44px]" on:click={doRelease} disabled={busy} data-testid="release-claim">
                    {#if busyAction === 'releaseManual'}<LucideLoader class="mr-2 h-4 w-4 animate-spin"/>{/if}
                    {$_(busyAction === 'releaseManual' ? 'actions.releasing' : 'withdrawals.pieces.leg.releaseClaim', {locale: $lang})}
                </Button>
            {/if}
            {#if leg.handHeld !== true}
            <Dialog.Root bind:open={markOpen}>
                <Dialog.Trigger disabled={!markGate.allowed || busy} class="min-h-[44px] {buttonVariants({ variant: 'outline' })}" data-testid="markpaid-trigger"
                                title={returning ? $_('withdrawals.sources.markPaidReturning', {locale: $lang}) : undefined}>
                    {$_('withdrawals.pieces.leg.markPaid', {locale: $lang})}
                </Dialog.Trigger>
                <Dialog.Content>
                    <Dialog.Header>
                        <Dialog.Title>{$_('withdrawals.pieces.leg.markPaid', {locale: $lang})}</Dialog.Title>
                        <Dialog.Description>
                            <div class="flex flex-col gap-4">
                                <p class="text-justify py-2">{$_('withdrawals.pieces.leg.markPaidConfirm', {locale: $lang, values: {amount: formatMoney(leg.net, $lang)}})}</p>
                                {#if isCardLeg}
                                    <div class="flex flex-col gap-2 rounded-lg border border-destructive p-3 text-sm" role="alert" data-testid="markpaid-cashout-warning">
                                        <p class="flex items-start gap-2 font-medium text-destructive"><AlertTriangle class="mt-0.5 h-4 w-4 shrink-0"/>{$_('withdrawals.payByHand.cashOutWarning', {locale: $lang, values: {amount: formatMoney(leg.net, $lang)}})}</p>
                                        <label class="flex min-h-[44px] items-center gap-2"><input type="radio" bind:group={markVia} value="paynow"/>{$_('withdrawals.payByHand.via.paynow', {locale: $lang})}</label>
                                        <label class="flex min-h-[44px] items-center gap-2"><input type="radio" bind:group={markVia} value="bank"/>{$_('withdrawals.payByHand.via.bank', {locale: $lang})}</label>
                                        <label class="flex min-h-[44px] items-start gap-2"><input type="checkbox" class="mt-1 h-4 w-4" bind:checked={markAck} data-testid="markpaid-ack"/><span>{$_('withdrawals.payByHand.cashOutAck', {locale: $lang})}</span></label>
                                        <label class="flex flex-col gap-1"><span class="font-medium">{$_('withdrawals.payByHand.noteRequired', {locale: $lang, values: {min: CASH_OUT_NOTE_MIN}})}</span>
                                            <textarea class="min-h-[44px] w-full rounded-md border bg-background px-3 py-2 text-sm" rows="2" maxlength={NOTE_MAX} bind:value={markNote} data-testid="markpaid-note"></textarea></label>
                                    </div>
                                {/if}
                                <input type="file" accept="image/*,application/pdf" bind:files class="text-sm"/>
                                <Button on:click={doMarkPaid} disabled={!markGate.allowed || busy || !file || !markCardOk} data-testid="markpaid-submit">
                                    {#if busy}<LucideLoader class="mr-2 h-4 w-4 animate-spin"/>{/if}
                                    {$_(busyAction === 'markPaid' ? 'actions.markingPaid' : 'withdrawals.pieces.leg.markPaid', {locale: $lang})}
                                </Button>
                            </div>
                        </Dialog.Description>
                    </Dialog.Header>
                </Dialog.Content>
            </Dialog.Root>
            {#if markGate.reason === 'ownerOnly'}
                <p class="w-full text-xs text-muted-foreground" data-testid="markpaid-owner-only">{$_('withdrawals.payByHand.ownerOnlyNote', {locale: $lang})}</p>
            {/if}
            {/if}
            {/if}
            {#if lateGate.allowed || leg.lateSettlementOpen === true}
                <Dialog.Root bind:open={lateOpen}>
                    <Dialog.Trigger disabled={!lateGate.allowed || busy} class="min-h-[44px] {buttonVariants({ variant: 'default' })}" data-testid="resolve-late-trigger">
                        {$_('withdrawals.pieces.leg.resolveLate', {locale: $lang})}
                    </Dialog.Trigger>
                    <Dialog.Content>
                        <Dialog.Header>
                            <Dialog.Title>{$_('withdrawals.pieces.leg.resolveLate', {locale: $lang})}</Dialog.Title>
                            <Dialog.Description>
                                <div class="flex flex-col gap-4">
                                    <p class="text-justify py-2">{$_(leg.rail === 'PayNow' ? 'withdrawals.payByHand.latePayNowConfirm' : 'withdrawals.pieces.leg.resolveLateConfirm', {locale: $lang, values: {amount: formatMoney(leg.net, $lang)}})}</p>
                                    {#if unknownRefund.unknown}
                                        <p class="text-sm text-muted-foreground" data-testid="unknown-refund-hint">{$_('withdrawals.pieces.leg.unknownRefundHint', {locale: $lang})}</p>
                                        {#if unknownRefund.ownerOnly}
                                            <p class="text-sm text-destructive" data-testid="unknown-refund-owner-only">{$_('withdrawals.pieces.leg.unknownRefundOwnerOnly', {locale: $lang})}</p>
                                        {:else}
                                            <p class="text-sm font-semibold text-destructive" data-testid="unknown-refund-warning">{$_('withdrawals.pieces.leg.unknownRefundWarning', {locale: $lang})}</p>
                                            <p class="text-sm" data-testid="unknown-refund-key"><span class="text-muted-foreground">{$_('withdrawals.pieces.leg.unknownRefundKeyLabel', {locale: $lang})}:</span> <code class="break-all">{unknownRefund.key}</code></p>
                                            <Input placeholder={$_('withdrawals.pieces.leg.unknownRefundTypeKey', {locale: $lang})} bind:value={lateKey} autocomplete="off" data-testid="unknown-refund-typed-key"/>
                                        {/if}
                                    {/if}
                                    <Textarea placeholder={$_('withdrawals.pieces.leg.resolveLateNote', {locale: $lang})} maxlength={NOTE_MAX} bind:value={lateNote} data-testid="resolve-late-note"/>
                                    <Button on:click={doResolveLate} disabled={!lateGate.allowed || busy || !lateNoteOk || (unknownRefund.unknown && !unknownRefund.ready)} data-testid="resolve-late-submit">
                                        {#if busy}<LucideLoader class="mr-2 h-4 w-4 animate-spin"/>{/if}
                                        {$_(busyAction === 'resolveLate' ? 'actions.resolving' : 'withdrawals.pieces.leg.resolveLate', {locale: $lang})}
                                    </Button>
                                </div>
                            </Dialog.Description>
                        </Dialog.Header>
                    </Dialog.Content>
                </Dialog.Root>
            {/if}
        </div>
        {#if markGate.reason === 'claimRequired' && failedHere && leg.lateSettlementOpen !== true}
            <p class="text-xs text-muted-foreground" data-testid="claim-required">{$_('withdrawals.pieces.leg.claimRequired', {locale: $lang})}</p>
        {/if}
        {#if leg.manualClaimed === true}
            <p class="text-xs text-muted-foreground" data-testid="claimed-by"><EventTime value={leg.manualClaimedAt} reserve={reserveEventTime($_('withdrawals.pieces.leg.claimedBy', {locale: $lang, values: {by: leg.manualClaimedBy ?? '-', at: leg.manualClaimedAt ? formatEventDateTime(leg.manualClaimedAt, $lang, null) : '-', note: leg.manualClaimNote ?? '-'}}))}>{$_('withdrawals.pieces.leg.claimedBy', {locale: $lang, values: {by: leg.manualClaimedBy ?? '-', at: leg.manualClaimedAt ? formatEventDateTime(leg.manualClaimedAt, $lang, $viewerTz) : '-', note: leg.manualClaimNote ?? '-'}})}</EventTime></p>
        {/if}
        {#if returning && failedHere}
            <p class="text-xs text-muted-foreground" data-testid="markpaid-returning">{$_('withdrawals.sources.markPaidReturning', {locale: $lang})}</p>
        {/if}
        {#if locked}
            <div class="flex flex-col gap-2 text-sm">
                <p role="status" class="text-destructive">{$_('withdrawals.pieces.leg.unclear', {locale: $lang})}</p>
                <Button variant="link" size="sm" class="h-auto min-h-[44px] self-start p-0" on:click={resolveUnclear} disabled={resolving} data-testid="leg-refresh">
                    {#if resolving}<LucideLoader class="mr-1 h-3 w-3 animate-spin"/>{/if}
                    {$_(resolving ? 'actions.refreshing' : 'actions.refreshNow', {locale: $lang})}
                </Button>
                <Button variant="outline" size="sm" class="min-h-[44px] self-start" on:click={releaseManually} disabled={releasingLock} data-testid="release-leg-lock">
                    {#if releasingLock}<LucideLoader class="mr-1 h-3 w-3 animate-spin"/>{/if}
                    {$_(releasingLock ? 'actions.releasing' : 'withdrawals.pieces.leg.release', {locale: $lang})}
                </Button>
            </div>
        {:else if unclear}
            <p role="status" class="text-sm text-destructive">{$_('withdrawals.pieces.leg.unclear', {locale: $lang})}</p>
        {/if}
    </div>
{/if}
