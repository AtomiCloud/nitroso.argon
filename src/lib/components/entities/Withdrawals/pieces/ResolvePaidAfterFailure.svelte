<script lang="ts">
    /**
     * A held PayNow part whose FAILED transfer Airwallex then PAID is parked for finance (the customer may be paid twice). An OWNER
     * closes it here: one fresh Airwallex read must prove the transfer PAID (zinc checks), then the part counts as paid by Airwallex.
     * Anyone else sees why it is parked and that an owner has to resolve it. Nothing is decided here: zinc answers every step.
     */
    import {createEventDispatcher} from "svelte";
    import {Button, buttonVariants} from "$lib/components/ui/button";
    //@ts-ignore
    import * as Dialog from "$lib/components/ui/dialog";
    import {AlertTriangle, LucideLoader} from "lucide-svelte";
    import {toast} from "svelte-sonner";
    import {_} from "svelte-i18n";
    import {page} from "$app/stores";
    import {invalidateAll} from "$app/navigation";
    import {isOwner} from "$lib/roles/roles";
    import {lang, formatMoney} from "$lib/i18n";
    import type {WithdrawalLegRes, WithdrawalRes} from "$lib/api/core/data-contracts";
    import {api} from "../../../../../store";
    import {callPieces} from "./call";
    import {describeProblem} from "./problem";
    import {parsePiecesWithdrawal} from "./legs";
    import {NOTE_MAX, RESOLVE_NOTE_MIN, isPaidAfterFailure, resolveNoteOk} from "./pay-by-hand";

    export let withdrawal: WithdrawalRes;
    export let leg: WithdrawalLegRes;
    /** the viewer is an owner; null = read it from the signed-in session */
    export let viewerIsOwner: boolean | null = null;

    const dispatch = createEventDispatcher<{updated: WithdrawalRes}>();
    const t = (key: string, values?: Record<string, string | number>) => $_(key, {locale: $lang, values});

    let open = false;
    let note = "";
    let busy = false;
    let problem = "";

    $: owner = viewerIsOwner ?? isOwner($page.data.session);
    $: noteOk = resolveNoteOk(note);
    // PAID after it had failed, or paid and then FAILED again: zinc decides which after a fresh read
    $: paidWord = isPaidAfterFailure(leg);

    async function submit() {
        if (busy || !noteOk) return;
        busy = true;
        problem = "";
        const wid = withdrawal.principal.id;
        const r = await callPieces(() => $api.vWithdrawalLegResolvePaidAfterFailureCreate(wid, leg.id, "1.0", {note: note.trim()}), t('withdrawals.payByHand.resolvePaid.failed'));
        if (r.kind === 'ok') {
            // what zinc returns decides what to say: a part that is now Completed was paid by Airwallex; one that is explicitly Failed was
            // given back to be paid by hand, so the customer has NOT been paid (never say "paid by Airwallex" then). A body that cannot be
            // read, or that has no such part, is NOT a confirmed outcome: say it is unknown and send the admin to check Airwallex first
            const after = parsePiecesWithdrawal(r.data)?.legs?.find(l => l.id === leg.id);
            toast.info(
                t(
                    after?.status === 'Completed'
                        ? 'withdrawals.payByHand.resolvePaid.done'
                        : after?.status === 'Failed'
                          ? 'withdrawals.payByHand.resolvePaid.doneFailed'
                          : 'withdrawals.payByHand.resolvePaid.failed',
                ),
            );
            open = false;
            note = "";
        } else {
            problem = describeProblem(r.problem, (k, values) => t(k, values), t('withdrawals.payByHand.resolvePaid.failed'));
        }
        // whatever happened, read the withdrawal again: the part may have moved meanwhile
        const res = await $api.vWithdrawalDetail2(wid, "1.0", undefined, {cache: 'no-store'}).catch(() => null);
        const fresh = res && res.ok ? parsePiecesWithdrawal(res.data) : null;
        if (fresh && fresh.principal.id === wid) {
            withdrawal = fresh;
            dispatch('updated', fresh);
            void invalidateAll().catch(() => {});
        }
        busy = false;
    }
</script>

<div class="flex flex-col gap-2 rounded-lg border border-destructive p-3 text-sm" data-testid="paid-after-failure-{leg.id}">
    <p class="flex items-start gap-2 font-medium text-destructive"><AlertTriangle class="mt-0.5 h-4 w-4 shrink-0"/>{t(paidWord ? 'withdrawals.payByHand.resolvePaid.parked' : 'withdrawals.payByHand.resolvePaid.parkedFailedAgain', {amount: formatMoney(leg.net, $lang)})}</p>
    {#if owner}
        <Dialog.Root bind:open>
            <Dialog.Trigger class="min-h-[44px] {buttonVariants({variant: 'outline'})}" data-testid="resolve-paid-trigger">{t(paidWord ? 'withdrawals.payByHand.resolvePaid.button' : 'withdrawals.payByHand.resolvePaid.buttonCheck')}</Dialog.Trigger>
            <Dialog.Content class="max-h-[90dvh] overflow-y-auto">
                <Dialog.Header>
                    <Dialog.Title>{t(paidWord ? 'withdrawals.payByHand.resolvePaid.title' : 'withdrawals.payByHand.resolvePaid.titleCheck')}</Dialog.Title>
                    <Dialog.Description>{t('withdrawals.payByHand.resolvePaid.intro', {amount: formatMoney(leg.net, $lang)})}</Dialog.Description>
                </Dialog.Header>
                <div class="flex flex-col gap-3">
                    <label class="flex flex-col gap-1 text-sm">
                        <span class="font-medium">{t('withdrawals.payByHand.resolvePaid.note', {min: RESOLVE_NOTE_MIN})}</span>
                        <textarea class="min-h-[44px] w-full rounded-md border bg-background px-3 py-2 text-sm" rows="3" maxlength={NOTE_MAX} bind:value={note} data-testid="resolve-paid-note"></textarea>
                    </label>
                    {#if problem}<p class="text-sm font-medium text-destructive" role="alert" data-testid="resolve-paid-problem">{problem}</p>{/if}
                    <Button class="min-h-[44px]" on:click={submit} disabled={busy || !noteOk} data-testid="resolve-paid-submit">
                        {#if busy}<LucideLoader class="mr-2 h-4 w-4 animate-spin"/>{/if}
                        {t(busy ? 'withdrawals.payByHand.submitting' : 'withdrawals.payByHand.resolvePaid.submit')}
                    </Button>
                </div>
            </Dialog.Content>
        </Dialog.Root>
    {:else}
        <p class="text-xs text-muted-foreground" data-testid="resolve-paid-owner-only">{t('withdrawals.payByHand.resolvePaid.ownerOnly')}</p>
    {/if}
</div>
