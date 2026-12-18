<script lang="ts">
    /**
     * Admin tools for a leg Airwallex DEFINITIVELY failed: "Switch to PayNow"
     * (card legs) and "Mark paid" (receipt upload). Both only enable when
     * legActionGate allows, and both run under the same lost-response lock as
     * Approve: after any unclear outcome the leg stays locked until a fresh GET
     * of the withdrawal has been read.
     */
    import {createEventDispatcher} from "svelte";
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
    import {lang, formatMoney} from "$lib/i18n";
    import {approvalStates, approvalStateFor} from "../approval";
    import {isReturningToWallet, isSingleSource, legActionGate, legsOf, parsePiecesWithdrawal, reevaluatePiecesApproval, type LegAction} from "./legs";
    import {LegActionGuard, legLockKey, legLocks, isLegLocked, releaseLegLock, type LegCallOutcome} from "./leg-actions";
    import {isDefinitiveRejection, problemI18nKey, type ProblemLike} from "./problem";

    type CallResult = {ok: boolean; problem?: ProblemLike};

    export let withdrawal: WithdrawalRes;
    export let leg: WithdrawalLegRes;

    const dispatch = createEventDispatcher<{updated: WithdrawalRes}>();
    const guard = new LegActionGuard();
    const wid = withdrawal.principal.id;

    let switchOpen = false;
    let markOpen = false;
    let files: FileList | null = null;
    let busy = false;
    let unclear = false;

    $: state = approvalStateFor(wid, $approvalStates);
    // ONE lock per leg: Switch and Mark paid exclude each other
    $: locked = isLegLocked(legLockKey(wid, leg.id), $legLocks);
    $: switchGate = legActionGate(withdrawal, leg.id, 'switchToPayNow', state, locked);
    $: markGate = legActionGate(withdrawal, leg.id, 'markPaid', state, locked);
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
    const TARGET: Record<string, string> = {switchToPayNow: 'SwitchedToPayNow', markPaid: 'Completed'};
    const legSig = (action: string): string => `${action}|${leg.status}`;
    const reached = (before: string): boolean => {
        const now = legsOf(withdrawal).find(x => x.id === leg.id);
        return now != null && now.status === TARGET[before.split('|')[0]];
    };

    async function run(action: LegAction, call: () => Promise<CallResult>) {
        if (busy) return;
        // decide again at the moment of the click: the screen may be stale or the leg may have moved
        const gate = legActionGate(withdrawal, leg.id, action, state, false);
        if (!gate.allowed) {
            toast.error($_('withdrawals.pieces.leg.actionFailed', {locale: $lang}));
            return;
        }
        busy = true;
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
        if (result === 'done') {
            toast.info($_(action === 'markPaid' ? 'withdrawals.pieces.leg.markPaidDone' : 'withdrawals.pieces.leg.switchDone', {locale: $lang}));
            switchOpen = markOpen = false;
        } else if (result === 'rejected') {
            const key = problemI18nKey(shown);
            toast.error(key ? $_(key, {locale: $lang}) : ((shown as ProblemLike | null)?.detail ?? $_('withdrawals.pieces.leg.actionFailed', {locale: $lang})));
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
            asResult(callPieces(() => $api.vWithdrawalLegSwitchToPaynowCreate(wid, leg.id, "1.0"), $_('withdrawals.pieces.leg.actionFailed', {locale: $lang}))));

    const doMarkPaid = () => {
        const f = file;
        if (!f) return Promise.resolve();
        return run('markPaid', () =>
            asResult(callPieces(() => $api.vWithdrawalLegMarkPaidCreate(wid, leg.id, "1.0", {file: f}), $_('withdrawals.pieces.leg.actionFailed', {locale: $lang}))));
    };

    async function resolveUnclear() {
        // only an UNRESOLVED lock can be resolved from here, never one still running, and only if the leg visibly moved
        const ok = await guard.resolve(legLockKey(wid, leg.id), reload, reached);
        unclear = !ok;
    }

    // the admin confirms the first attempt did not go through (or was not made): the only way to lift an unchanged lock
    function releaseManually() {
        if (window.confirm($_('withdrawals.pieces.leg.releaseConfirm', {locale: $lang}))) releaseLegLock(legLockKey(wid, leg.id));
    }
</script>

{#if locked || failedHere || (leg.rail === 'Card' && leg.railChanged === true && leg.status !== 'ReturnedToWallet')}
    <div class="flex flex-col gap-2 pt-2 border-t" data-testid="leg-actions-{leg.id}">
        {#if failedHere}
            <p class="text-sm text-destructive">{$_(single ? 'withdrawals.sources.failedHintSingle' : 'withdrawals.pieces.leg.failedHint', {locale: $lang})}</p>
        {:else if leg.railChanged}
            <p class="text-sm text-destructive">{$_(single ? 'withdrawals.sources.railChangedHintSingle' : 'withdrawals.pieces.leg.railChangedHint', {locale: $lang})}</p>
        {/if}
        <div class="flex flex-wrap gap-2">
            {#if leg.rail === 'Card' && !single}
                <Dialog.Root bind:open={switchOpen}>
                    <Dialog.Trigger disabled={!switchGate.allowed || busy} class="{buttonVariants({ variant: 'outline' })}" data-testid="switch-trigger">
                        {$_('withdrawals.pieces.leg.switchToPayNow', {locale: $lang})}
                    </Dialog.Trigger>
                    <Dialog.Content>
                        <Dialog.Header>
                            <Dialog.Title>{$_('withdrawals.pieces.leg.switchToPayNow', {locale: $lang})}</Dialog.Title>
                            <Dialog.Description>
                                <div class="flex flex-col gap-4">
                                    <p class="text-justify py-2">{$_('withdrawals.pieces.leg.switchConfirm', {locale: $lang, values: {amount: formatMoney(leg.net, $lang)}})}</p>
                                    <Button on:click={doSwitch} disabled={!switchGate.allowed || busy}>
                                        {#if busy}<LucideLoader class="mr-2 h-4 w-4 animate-spin"/>{/if}
                                        {$_('withdrawals.pieces.leg.switchToPayNow', {locale: $lang})}
                                    </Button>
                                </div>
                            </Dialog.Description>
                        </Dialog.Header>
                    </Dialog.Content>
                </Dialog.Root>
            {/if}
            <Dialog.Root bind:open={markOpen}>
                <Dialog.Trigger disabled={!markGate.allowed || busy} class="{buttonVariants({ variant: 'outline' })}" data-testid="markpaid-trigger"
                                title={returning ? $_('withdrawals.sources.markPaidReturning', {locale: $lang}) : undefined}>
                    {$_('withdrawals.pieces.leg.markPaid', {locale: $lang})}
                </Dialog.Trigger>
                <Dialog.Content>
                    <Dialog.Header>
                        <Dialog.Title>{$_('withdrawals.pieces.leg.markPaid', {locale: $lang})}</Dialog.Title>
                        <Dialog.Description>
                            <div class="flex flex-col gap-4">
                                <p class="text-justify py-2">{$_('withdrawals.pieces.leg.markPaidConfirm', {locale: $lang, values: {amount: formatMoney(leg.net, $lang)}})}</p>
                                <input type="file" accept="image/*,application/pdf" bind:files class="text-sm"/>
                                <Button on:click={doMarkPaid} disabled={!markGate.allowed || busy || !file}>
                                    {#if busy}<LucideLoader class="mr-2 h-4 w-4 animate-spin"/>{/if}
                                    {$_('withdrawals.pieces.leg.markPaid', {locale: $lang})}
                                </Button>
                            </div>
                        </Dialog.Description>
                    </Dialog.Header>
                </Dialog.Content>
            </Dialog.Root>
        </div>
        {#if returning && failedHere}
            <p class="text-xs text-muted-foreground" data-testid="markpaid-returning">{$_('withdrawals.sources.markPaidReturning', {locale: $lang})}</p>
        {/if}
        {#if locked}
            <div class="flex flex-col gap-2 text-sm">
                <p role="status" class="text-destructive">{$_('withdrawals.pieces.leg.unclear', {locale: $lang})}</p>
                <Button variant="outline" size="sm" class="self-start" on:click={resolveUnclear}>{$_('withdrawals.payout.refresh', {locale: $lang})}</Button>
                <Button variant="outline" size="sm" class="self-start" on:click={releaseManually} data-testid="release-leg-lock">{$_('withdrawals.pieces.leg.release', {locale: $lang})}</Button>
            </div>
        {:else if unclear}
            <p role="status" class="text-sm text-destructive">{$_('withdrawals.pieces.leg.unclear', {locale: $lang})}</p>
        {/if}
    </div>
{/if}
