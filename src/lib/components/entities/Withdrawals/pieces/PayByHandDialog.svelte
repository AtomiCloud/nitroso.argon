<script lang="ts">
    /**
     * Pay by hand: an admin pays a part of a new-style withdrawal OUTSIDE Airwallex and uploads its receipt. One form and
     * one submit per part; zinc decides each one (it re-checks the gateway of a stuck part, and refuses a part Approve
     * already took). The button is always on screen; when it cannot be used it says why in plain words.
     * `onlyLegId` = the small button on one failed / stuck part: the same dialog with just that part.
     */
    import {createEventDispatcher} from "svelte";
    import {Button, buttonVariants} from "$lib/components/ui/button";
    //@ts-ignore
    import * as Dialog from "$lib/components/ui/dialog";
    import {LucideLoader, AlertTriangle, Check} from "lucide-svelte";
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
    import {legBeneficiary, parsePiecesWithdrawal, reevaluatePiecesApproval} from "./legs";
    import {readablePhone} from "./where-money";
    import {cardLabel, CARD_UNKNOWN_KEY} from "./badges";
    import {noteAction} from "../live-status";
    import {
        NOTE_MAX,
        CASH_OUT_NOTE_MIN,
        actionCardOffer,
        choicesFor,
        dialogParts,
        emptyForm,
        errorKey,
        formErrors,
        formFields,
        legHandPayState,
        reasonKey,
        type HandVia,
        type PartForm,
    } from "./pay-by-hand";

    export let withdrawal: WithdrawalRes;
    export let onlyLegId: string | null = null;
    /** the Action card's wide button, or the small one under a part */
    export let compact = false;
    /** the viewer is an owner; null = read it from the signed-in session */
    export let viewerIsOwner: boolean | null = null;

    const dispatch = createEventDispatcher<{updated: WithdrawalRes}>();
    const t = (key: string, values?: Record<string, string | number>) => $_(key, {locale: $lang, values});

    let open = false;
    let forms: Record<string, PartForm> = {};
    let busy: Record<string, boolean> = {};
    let problems: Record<string, string> = {};
    let touched: Record<string, boolean> = {};

    $: wid = withdrawal.principal.id;
    $: owner = viewerIsOwner ?? isOwner($page.data.session);
    $: now = new Date();
    $: parts = dialogParts(withdrawal, now).filter(p => onlyLegId == null || p.leg.id === onlyLegId);
    $: total = parts.length;
    $: paid = parts.filter(p => p.state.kind === 'done').length;
    $: offer = actionCardOffer(withdrawal, now);
    $: single = onlyLegId != null ? withdrawal.legs?.find(l => l.id === onlyLegId) : null;
    $: singleState = single ? legHandPayState(withdrawal, single, now) : null;
    $: enabled = onlyLegId != null ? singleState?.kind === 'ready' : offer.enabled;
    $: reason = onlyLegId != null ? (singleState?.kind === 'disabled' ? singleState.reason : 'nothing') : offer.reason;
    $: for (const p of parts) if (!forms[p.leg.id]) forms[p.leg.id] = emptyForm(p.leg);
    $: show = onlyLegId != null ? singleState != null && singleState.kind !== 'hidden' : offer.show;

    // `all` is passed in so the template re-reads a form whenever `forms` changes
    const form = (leg: WithdrawalLegRes, all: Record<string, PartForm> = forms): PartForm => all[leg.id] ?? emptyForm(leg);
    const set = (leg: WithdrawalLegRes, patch: Partial<PartForm>) => {
        forms[leg.id] = {...form(leg), ...patch};
    };
    const onFile = (leg: WithdrawalLegRes, e: Event) => {
        set(leg, {file: (e.currentTarget as HTMLInputElement).files?.[0] ?? null});
    };
    const isCashOut = (leg: WithdrawalLegRes, all: Record<string, PartForm>) =>
        leg.rail === 'Card' && (form(leg, all).via === 'paynow' || form(leg, all).via === 'bank');

    async function reload(): Promise<void> {
        const res = await $api.vWithdrawalDetail2(wid, "1.0", undefined, {cache: 'no-store'});
        if (!res.ok) return;
        const fresh = parsePiecesWithdrawal(res.data);
        if (!fresh || fresh.principal.id !== wid) return;
        withdrawal = fresh;
        dispatch('updated', fresh);
        void reevaluatePiecesApproval(wid, async () => fresh);
        void invalidateAll().catch(() => {});
    }

    async function submit(leg: WithdrawalLegRes) {
        const f = form(leg);
        touched[leg.id] = true;
        if (busy[leg.id] || formErrors(leg, f, owner).length > 0 || !f.file) return;
        busy[leg.id] = true;
        problems[leg.id] = '';
        noteAction();
        const fields = formFields(leg, f, owner);
        const file = f.file;
        const r = await callPieces(
            () => $api.vWithdrawalLegPayByHandCreate(wid, leg.id, "1.0", {file, ...fields}),
            t('withdrawals.payByHand.failed'),
        );
        if (r.kind === 'ok') {
            toast.info(t('withdrawals.payByHand.done'));
            forms[leg.id] = emptyForm(leg);
            touched[leg.id] = false;
        } else {
            problems[leg.id] = describeProblem(r.problem, (k, values) => t(k, values), t('withdrawals.payByHand.failed'));
        }
        // whatever happened, read the withdrawal again: a refused part may have moved (Approve took it), a lost answer may have worked
        await reload().catch(() => {});
        busy[leg.id] = false;
        noteAction();
    }

    const viaLabel = (via: HandVia, cashOut: boolean) =>
        t(cashOut ? `withdrawals.payByHand.cashOut.${via}` : `withdrawals.payByHand.via.${via}`);
    const INPUT = 'min-h-[44px] w-full rounded-md border bg-background px-3 py-2 text-sm';
</script>

{#if show}
    <div class={compact ? '' : 'w-full'}>
        <Dialog.Root bind:open>
            <Dialog.Trigger
                disabled={!enabled}
                class="min-h-[44px] {compact ? '' : 'w-full'} {buttonVariants({variant: 'outline'})}"
                data-testid={compact ? `pay-by-hand-leg-${onlyLegId}` : 'pay-by-hand-trigger'}
                aria-describedby={enabled ? undefined : `pbh-why-${onlyLegId ?? 'all'}`}>
                {t('withdrawals.payByHand.button')}
            </Dialog.Trigger>
            {#if !enabled}
                <p id="pbh-why-{onlyLegId ?? 'all'}" class="mt-1 text-xs text-muted-foreground" data-testid="pay-by-hand-why">
                    {t(reasonKey(reason))}
                </p>
            {/if}
            <Dialog.Content class="max-h-[90dvh] overflow-y-auto">
                <Dialog.Header>
                    <Dialog.Title>{t('withdrawals.payByHand.title')}</Dialog.Title>
                    <Dialog.Description>{t('withdrawals.payByHand.intro')}</Dialog.Description>
                </Dialog.Header>
                <div class="flex flex-col gap-4" data-testid="pay-by-hand-dialog">
                    <p class="text-sm font-medium" role="status" data-testid="pay-by-hand-progress">
                        {t('withdrawals.payByHand.progress', {done: paid, total})}
                    </p>
                    {#each parts as p (p.leg.id)}
                        {@const leg = p.leg}
                        {@const f = form(leg, forms)}
                        {@const cashOut = isCashOut(leg, forms)}
                        {@const errs = touched[leg.id] ? formErrors(leg, f, owner) : []}
                        {@const ben = legBeneficiary(leg)}
                        {@const choices = choicesFor(leg, owner)}
                        <section class="flex flex-col gap-3 rounded-2xl border p-3.5" data-testid="pbh-part-{leg.id}" data-state={p.state.kind}>
                            <div class="flex items-start justify-between gap-3">
                                <div class="min-w-0">
                                    <div class="font-semibold">
                                        {#if leg.rail === 'Card'}
                                            {t('withdrawals.payByHand.part.card', {card: cardLabel(leg.card) || t(CARD_UNKNOWN_KEY)})}
                                        {:else}
                                            {t('withdrawals.payByHand.part.payNow')}
                                        {/if}
                                    </div>
                                    {#if leg.rail === 'PayNow'}
                                        <div class="break-words text-sm text-muted-foreground" data-testid="pbh-where">
                                            {#if ben}{t('withdrawals.payByHand.payTo', {name: ben.fullName, phone: readablePhone(ben.phone)})}{:else}{t('withdrawals.payByHand.noPayee')}{/if}
                                        </div>
                                    {:else}
                                        <div class="text-sm text-muted-foreground" data-testid="pbh-where">{t('withdrawals.payByHand.cardWhere')}</div>
                                    {/if}
                                </div>
                                <span class="shrink-0 text-lg font-bold tabular-nums" data-testid="pbh-amount">{formatMoney(leg.net, $lang)}</span>
                            </div>

                            {#if p.state.kind === 'done'}
                                <p class="flex items-center gap-1.5 text-sm font-medium text-green-700 dark:text-green-300" data-testid="pbh-done">
                                    <Check class="h-4 w-4"/>{t('withdrawals.payByHand.partDone')}
                                </p>
                            {:else if p.state.kind === 'disabled'}
                                <p class="text-sm text-muted-foreground" data-testid="pbh-disabled">{t(reasonKey(p.state.reason))}</p>
                            {:else}
                                <fieldset class="flex flex-col gap-2" disabled={busy[leg.id]}>
                                    <legend class="mb-1 text-sm font-medium">{t('withdrawals.payByHand.how')}</legend>
                                    {#each choices as c (c.via + c.cashOut)}
                                        <label class="flex min-h-[44px] items-center gap-2 text-sm">
                                            <input type="radio" name="via-{leg.id}" value={c.via}
                                                   checked={f.via === c.via}
                                                   on:change={() => set(leg, {via: c.via, acknowledge: false})}
                                                   data-testid="pbh-via-{c.cashOut ? 'cashout-' : ''}{c.via}"/>
                                            {viaLabel(c.via, c.cashOut)}
                                        </label>
                                    {/each}
                                    {#if leg.rail === 'Card' && !owner}
                                        <p class="text-xs text-muted-foreground" data-testid="pbh-owner-note">{t('withdrawals.payByHand.ownerOnlyNote')}</p>
                                    {/if}
                                </fieldset>

                                {#if f.via === 'card_manual_refund'}
                                    <label class="flex flex-col gap-1 text-sm">
                                        <span class="font-medium">{t('withdrawals.payByHand.refundId')}</span>
                                        <input class={INPUT} type="text" autocomplete="off" value={f.refundId}
                                               on:input={(e) => set(leg, {refundId: e.currentTarget.value})}
                                               placeholder={t('withdrawals.payByHand.refundIdHint')} data-testid="pbh-refund-id"/>
                                    </label>
                                    <p class="text-xs text-muted-foreground">{t('withdrawals.payByHand.refundHelp')}</p>
                                {/if}

                                {#if cashOut}
                                    <div class="flex flex-col gap-2 rounded-lg border border-destructive p-3 text-sm" role="alert" data-testid="pbh-cashout-warning">
                                        <p class="flex items-start gap-2 font-medium text-destructive"><AlertTriangle class="mt-0.5 h-4 w-4 shrink-0"/>{t('withdrawals.payByHand.cashOutWarning', {amount: formatMoney(leg.net, $lang)})}</p>
                                        <label class="flex min-h-[44px] items-start gap-2">
                                            <input type="checkbox" class="mt-1 h-4 w-4" checked={f.acknowledge}
                                                   on:change={(e) => set(leg, {acknowledge: e.currentTarget.checked})} data-testid="pbh-ack"/>
                                            <span>{t('withdrawals.payByHand.cashOutAck')}</span>
                                        </label>
                                    </div>
                                {/if}

                                <label class="flex flex-col gap-1 text-sm">
                                    <span class="font-medium">{t(cashOut ? 'withdrawals.payByHand.noteRequired' : 'withdrawals.payByHand.note', {min: CASH_OUT_NOTE_MIN})}</span>
                                    <textarea class={INPUT} rows="2" maxlength={NOTE_MAX} value={f.note}
                                              on:input={(e) => set(leg, {note: e.currentTarget.value})} data-testid="pbh-note"></textarea>
                                </label>

                                <label class="flex flex-col gap-1 text-sm">
                                    <span class="font-medium">{t('withdrawals.payByHand.receipt')}</span>
                                    <input type="file" accept="image/*,application/pdf" class="text-sm" on:change={(e) => onFile(leg, e)} data-testid="pbh-file"/>
                                </label>

                                {#if errs.length > 0}
                                    <ul class="list-disc pl-5 text-sm text-destructive" data-testid="pbh-errors">
                                        {#each errs as e}<li>{t(errorKey(e), {min: CASH_OUT_NOTE_MIN})}</li>{/each}
                                    </ul>
                                {/if}
                                {#if problems[leg.id]}
                                    <p class="text-sm font-medium text-destructive" role="alert" data-testid="pbh-problem">{problems[leg.id]}</p>
                                {/if}
                                <Button class="min-h-[44px]" on:click={() => submit(leg)} disabled={busy[leg.id]} data-testid="pbh-submit-{leg.id}">
                                    {#if busy[leg.id]}<LucideLoader class="mr-2 h-4 w-4 animate-spin"/>{/if}
                                    {t(busy[leg.id] ? 'withdrawals.payByHand.submitting' : 'withdrawals.payByHand.submit', {amount: formatMoney(leg.net, $lang)})}
                                </Button>
                            {/if}
                        </section>
                    {/each}
                    {#if parts.length === 0}
                        <p class="text-sm text-muted-foreground">{t('withdrawals.payByHand.reason.nothing')}</p>
                    {/if}
                </div>
            </Dialog.Content>
        </Dialog.Root>
    </div>
{/if}
