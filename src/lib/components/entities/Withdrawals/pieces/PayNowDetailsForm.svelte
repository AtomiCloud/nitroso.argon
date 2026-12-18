<script lang="ts">
    /**
     * Customer form for a Pieces withdrawal parked with manualReason
     * paynow_details_required (a card refund failed and was switched to PayNow
     * before any PayNow name/phone existed): PUT /Withdrawal/{id}/paynow-details.
     */
    import {createEventDispatcher} from "svelte";
    import {Button} from "$lib/components/ui/button";
    import {Input} from "$lib/components/ui/input";
    import {callPieces} from "./call";
    import {api} from "../../../../../store";
    import {toast} from "svelte-sonner";
    import {invalidateAll} from "$app/navigation";
    import type {WithdrawalRes} from "$lib/api/core/data-contracts";
    import {LucideLoader} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    import {checkPayNowDetails} from "./validation";
    import {parseCreated, problemI18nKey, type ProblemLike} from "./problem";

    export let withdrawalId: string;
    /** the details already on the withdrawal (editing while Pending); empty for a first entry */
    export let initialName = "";
    export let initialPhone = "";

    const dispatch = createEventDispatcher<{updated: WithdrawalRes}>();
    let name = initialName;
    let phone = initialPhone;
    let touched = false;
    let submitting = false;
    let problem: ProblemLike | null = null;
    // An answer that was lost may mean the first save DID commit: until it is settled only the SAME values can be sent again
    let unresolved: { payNowFullName: string; payNowPhone: string } | null = null;

    $: check = checkPayNowDetails(name, phone);
    $: problemKey = problemI18nKey(problem);

    async function submit() {
        touched = true;
        problem = null;
        if (submitting) return;
        const value = unresolved ?? check.value;
        if (!value || (!unresolved && !check.ok)) return;
        submitting = true;
        const r = await callPieces(() => $api.vWithdrawalPaynowDetailsUpdate(withdrawalId, "1.0", value), $_('withdrawals.pieces.details.failed', {locale: $lang}));
        if (r.kind === 'ok' && parseCreated(r.data, {id: withdrawalId, payNow: {fullName: value.payNowFullName, phone: value.payNowPhone}})) {
            unresolved = null;
            toast.info($_('withdrawals.pieces.details.saved', {locale: $lang}));
            dispatch('updated', r.data);
            invalidateAll();
        } else {
            // an unreadable 2xx is not proof it was saved: show the true state
            problem = r.kind === 'problem' ? r.problem : {detail: $_('withdrawals.pieces.details.failed', {locale: $lang}), status: 0};
            // only a definitive 4xx proves the save did not happen; anything else leaves it unresolved
            unresolved = r.kind === 'problem' && r.problem.status !== undefined && r.problem.status >= 400 && r.problem.status < 500 ? null : value;
            console.error(problem);
            if (r.kind === 'ok') invalidateAll();
        }
        submitting = false;
    }
</script>

<form class="flex flex-col gap-3" on:submit|preventDefault={submit} data-testid="paynow-details-form">
    <p class="text-sm text-foreground">{$_('withdrawals.pieces.details.needed', {locale: $lang})}</p>
    <div class="flex flex-col gap-1">
        <label for="pd-name" class="text-sm font-medium">{$_('withdrawals.pieces.details.name', {locale: $lang})}</label>
        <Input id="pd-name" autocomplete="off" maxlength={200} bind:value={name} disabled={unresolved !== null} aria-invalid={touched && check.errors.name != null}/>
        <p class="text-xs text-muted-foreground">{$_('withdrawals.pieces.details.nameHint', {locale: $lang})}</p>
        {#if touched && check.errors.name}
            <p class="text-xs text-destructive" role="alert">{$_(`withdrawals.approve.payeeError.${check.errors.name}`, {locale: $lang})}</p>
        {/if}
    </div>
    <div class="flex flex-col gap-1">
        <label for="pd-phone" class="text-sm font-medium">{$_('withdrawals.pieces.details.phone', {locale: $lang})}</label>
        <Input id="pd-phone" inputmode="tel" autocomplete="tel" bind:value={phone} disabled={unresolved !== null} aria-invalid={touched && check.errors.phone != null}/>
        {#if touched && check.errors.phone}
            <p class="text-xs text-destructive" role="alert">{$_(`withdrawals.pieces.details.phoneError.${check.errors.phone}`, {locale: $lang})}</p>
        {/if}
    </div>
    {#if problem}
        <p class="text-sm text-destructive" role="alert">{problemKey ? $_(problemKey, {locale: $lang}) : (problem.detail ?? $_('withdrawals.pieces.details.failed', {locale: $lang}))}</p>
    {/if}
    <Button type="submit" class="self-start" disabled={submitting || (touched && !check.ok)}>
        {#if submitting}<LucideLoader class="mr-2 h-4 w-4 animate-spin"/>{/if}
        {$_(unresolved ? 'withdrawals.pieces.details.retrySame' : 'withdrawals.pieces.details.submit', {locale: $lang})}
    </Button>
</form>
