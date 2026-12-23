<script context="module" lang="ts">
    // zinc's server switch (App:PayByHand:Enabled, read from settings/current), shared by every dialog on the page for 30 s.
    // true / false = zinc said so (an answer without the field is an older zinc: off); undefined = the read failed, zinc decides.
    let switchRead: {at: number; value: boolean | undefined} | null = null;
    let switchPending: Promise<boolean | undefined> | null = null;
</script>

<script lang="ts">
    /**
     * Pay by hand, in TWO steps (like the manual claim): an admin pays a part of a new-style withdrawal OUTSIDE Airwallex.
     *   1. "Start paying by hand" BEFORE paying: zinc reads Airwallex once for a stuck or failed part, then HOLDS the part
     *      for this admin. While it is held Approve, a customer cancel, a reject and every other admin leave it alone.
     *   2. Pay it, then upload the receipt (one submit per part). "Release" gives the part back.
     * The pay-to details and the upload form show only after step 1 succeeded. The button is always on screen on a pending
     * withdrawal; when it cannot be used it says why in plain words. `onlyLegId` = the small button on one part.
     */
    import {createEventDispatcher, onMount} from "svelte";
    import {Button, buttonVariants} from "$lib/components/ui/button";
    //@ts-ignore
    import * as Dialog from "$lib/components/ui/dialog";
    import {LucideLoader, AlertTriangle, Check, Lock} from "lucide-svelte";
    import {toast} from "svelte-sonner";
    import {_} from "svelte-i18n";
    import {page} from "$app/stores";
    import {invalidateAll} from "$app/navigation";
    import {isOwner} from "$lib/roles/roles";
    import {lang, formatMoney, formatEventDateTime} from "$lib/i18n";
    import {viewerTz} from "$lib/time/viewer-store";
    import type {WithdrawalLegRes, WithdrawalRes} from "$lib/api/core/data-contracts";
    import {api} from "../../../../../store";
    import {callPieces} from "./call";
    import {describeProblem} from "./problem";
    import {legBeneficiary, parsePiecesWithdrawal, reevaluatePiecesApproval} from "./legs";
    import {readablePhone} from "./where-money";
    import {cardLabel, CARD_UNKNOWN_KEY} from "./badges";
    import AdminName from "./AdminName.svelte";
    import {noteAction} from "../live-status";
    import {
        NOTE_MAX,
        CASH_OUT_NOTE_MIN,
        actionCardOffer,
        choicesFor,
        dialogParts,
        emptyForm,
        errorKey,
        startErrors,
        startErrorKey,
        startFields,
        formErrors,
        formFields,
        isCashOutVia,
        isHeldStale,
        heldVia,
        sameClass,
        needsOwner,
        legHandPayState,
        isReceiptEvidenceRefusal,
        heldIncident,
        reasonKey,
        type HandVia,
        type PartForm,
        type Viewer,
        partsProgress,
    } from "./pay-by-hand";

    export let withdrawal: WithdrawalRes;
    export let onlyLegId: string | null = null;
    /** the Action card's wide button, or the small one under a part */
    export let compact = false;
    /** the signed-in admin's user id: a hold names its admin by id */
    export let currentUserId: string | null = null;
    /** the viewer is an owner; null = read it from the signed-in session */
    export let viewerIsOwner: boolean | null = null;

    const dispatch = createEventDispatcher<{updated: WithdrawalRes}>();
    const t = (key: string, values?: Record<string, string | number>) => $_(key, {locale: $lang, values});

    let open = false;
    let forms: Record<string, PartForm> = {};
    let busy: Record<string, 'start' | 'submit' | 'release' | null> = {};
    let touched: Record<string, boolean> = {};
    /** the last refusal, kept at dialog level so it stays visible when the part moved or the whole dialog went away */
    let notice = '';

    /** zinc's App:PayByHand:Enabled; undefined = not read (yet) or the read failed: zinc answers pay_by_hand_disabled anyway */
    export let switchedOn: boolean | undefined = undefined;
    let switchValue: boolean | undefined = switchedOn;
    onMount(async () => {
        if (switchedOn !== undefined) return;
        if (!switchRead || Date.now() - switchRead.at > 30_000) {
            switchPending ??= (async () => {
                const r = await callPieces(() => $api.vWithdrawalSettingsCurrentDetail("1.0", {cache: 'no-store'} as never), '');
                return r.kind === 'ok' ? (r.data as {payByHandEnabled?: boolean | null}).payByHandEnabled === true : undefined;
            })();
            const value = await switchPending;
            switchPending = null;
            switchRead = {at: Date.now(), value};
        }
        switchValue = switchRead.value;
    });

    $: wid = withdrawal.principal.id;
    $: owner = viewerIsOwner ?? isOwner($page.data.session);
    $: viewer = {id: currentUserId, owner, switchedOn: switchedOn ?? switchValue} satisfies Viewer;
    $: now = new Date();
    $: parts = dialogParts(withdrawal, now, viewer).filter(p => onlyLegId == null || p.leg.id === onlyLegId);
    $: offer = actionCardOffer(withdrawal, now, viewer);
    $: single = onlyLegId != null ? withdrawal.legs?.find(l => l.id === onlyLegId) : null;
    $: singleState = single ? legHandPayState(withdrawal, single, now, viewer) : null;
    $: enabled =
        onlyLegId != null
            ? singleState?.kind === 'ready' || singleState?.kind === 'holding' || (singleState?.kind === 'heldByOther' && singleState.canRelease)
            : offer.enabled;
    $: reason = onlyLegId != null ? (singleState?.kind === 'disabled' ? singleState.reason : singleState?.kind === 'heldByOther' ? 'heldOther' : 'nothing') : offer.reason;
    $: for (const p of parts) if (!forms[p.leg.id]) forms[p.leg.id] = emptyForm(p.leg);
    // a held part: its form follows the way declared at Start (a reload, or a hold started from another tab); a pick of the
    // other class can never be sent
    $: for (const p of parts) {
        const hv = heldVia(p.leg);
        const cur = forms[p.leg.id];
        if (hv && cur && (cur.via === '' || !sameClass(cur.via, hv))) forms[p.leg.id] = {...cur, via: hv, acknowledge: false};
    }
    // an open dialog stays on screen even when the withdrawal moved (cancelled, taken by Approve): its message must be read
    $: show = open || (onlyLegId != null ? singleState != null && singleState.kind !== 'hidden' : offer.show);

    const form = (leg: WithdrawalLegRes, all: Record<string, PartForm> = forms): PartForm => all[leg.id] ?? emptyForm(leg);
    const set = (leg: WithdrawalLegRes, patch: Partial<PartForm>) => {
        forms[leg.id] = {...form(leg), ...patch};
    };
    const onFile = (leg: WithdrawalLegRes, e: Event) => {
        set(leg, {file: (e.currentTarget as HTMLInputElement).files?.[0] ?? null});
    };
    const isCashOut = (leg: WithdrawalLegRes, all: Record<string, PartForm>) => isCashOutVia(leg, form(leg, all).via);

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

    const refuse = (problem: Parameters<typeof describeProblem>[0], extra = '') => {
        notice = describeProblem(problem, (k, values) => t(k, values), t('withdrawals.payByHand.failed')) + (extra ? `\n${extra}` : "");
        toast.error(notice);
    };

    async function start(leg: WithdrawalLegRes) {
        if (busy[leg.id]) return;
        busy[leg.id] = 'start';
        notice = '';
        noteAction();
        // zinc round 4: the way of paying (and for a card-money cash-out the owner's tick + reason) is decided HERE, before the hold
        // and before anything is paid: Start refuses without it
        const f = form(leg);
        if (startErrors(leg, f, owner).length > 0) { busy[leg.id] = null; return; }
        const fields = startFields(leg, f, owner);
        const r = await callPieces(() => $api.vWithdrawalLegPayByHandStartCreate(wid, leg.id, "1.0", fields), t('withdrawals.payByHand.failed'));
        if (r.kind === 'ok') toast.info(t('withdrawals.payByHand.started'));
        else refuse(r.problem);
        // read it again whatever happened: a refused part may have moved, a lost answer may have worked
        await reload().catch(() => {});
        busy[leg.id] = null;
        noteAction();
    }

    /** this dialog's copy of the withdrawal with the hold of one part taken off: what zinc has just confirmed, kept only until the next read */
    const released = (w: WithdrawalRes, legId: string): WithdrawalRes => ({
        ...w,
        legs: (w.legs ?? []).map(l => l.id === legId
            ? {...l, handHeld: false, handHeldBy: null, handHeldAt: null, handHoldPaidVia: null, handHoldCardMoney: null}
            : l),
    });

    async function release(leg: WithdrawalLegRes) {
        if (busy[leg.id]) return;
        if (!window.confirm(t('withdrawals.payByHand.releaseConfirm'))) return;
        busy[leg.id] = 'release';
        notice = '';
        noteAction();
        const r = await callPieces(() => $api.vWithdrawalLegPayByHandReleaseCreate(wid, leg.id, "1.0"), t('withdrawals.payByHand.failed'));
        if (r.kind === 'ok') {
            toast.info(t('withdrawals.payByHand.released'));
            // zinc let go of this part with that answer, so it is off here at once, whatever the read below manages. A part that is
            // free again can be sent by Approve at any moment: it must not keep saying "Pay it now" with an upload form under it.
            withdrawal = released(withdrawal, leg.id);
            // a new hold is a new decision: once the part is free again, nothing of the old choice is kept. It is dropped
            // here, with the hold coming off, so the Start form is clean from this moment and not only once the read below
            // has answered (the old way, tick and reason must not show under a part that is free again).
            const now = withdrawal.legs?.find(l => l.id === leg.id);
            if (now && !now.handHeld) {
                forms[leg.id] = emptyForm(now);
                touched[leg.id] = false;
            }
        } else refuse(r.problem);
        // read it again: a refused part may have moved, a lost answer may have worked
        await reload().catch(() => {});
        busy[leg.id] = null;
        noteAction();
    }

    async function submit(leg: WithdrawalLegRes) {
        const f = form(leg);
        touched[leg.id] = true;
        if (busy[leg.id] || formErrors(leg, f, owner).length > 0 || !f.file) return;
        busy[leg.id] = 'submit';
        notice = '';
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
            // the admin has probably paid already: say so, and never leave them without a word if the part moved
            // a money-evidence refusal keeps the hold: the dialog, the chosen file and the held state stay, and the words say do not pay again
            refuse(r.problem, t(isReceiptEvidenceRefusal(r.problem) ? "withdrawals.payByHand.submitEvidenceRefused" : "withdrawals.payByHand.submitRefusedExtra"));
        }
        await reload().catch(() => {});
        busy[leg.id] = null;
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
                    {#if notice}
                        <p class="rounded-lg border border-destructive p-3 text-sm font-medium text-destructive" role="alert" data-testid="pbh-notice" style="white-space: pre-line">{notice}</p>
                    {/if}
                    <p class="text-sm font-medium" role="status" data-testid="pay-by-hand-progress">
                        {t('withdrawals.payByHand.progress', partsProgress(parts))}
                    </p>
                    {#each parts as p (p.leg.id)}
                        {@const leg = p.leg}
                        {@const f = form(leg, forms)}
                        {@const cashOut = isCashOut(leg, forms)}
                        {@const errs = touched[leg.id] ? formErrors(leg, f, owner) : []}
                        {@const ben = legBeneficiary(leg)}
                        {@const choices = choicesFor(leg, owner)}
                        {@const startErrs = p.state.kind === 'ready' ? startErrors(leg, f, owner) : []}
                        <section class="flex flex-col gap-3 rounded-2xl border p-3.5 {p.state.kind === 'holding' ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/20' : ''}" data-testid="pbh-part-{leg.id}" data-state={p.state.kind}>
                            <div class="flex items-start justify-between gap-3">
                                <div class="min-w-0">
                                    <div class="font-semibold">
                                        {#if leg.rail === 'Card'}
                                            {t('withdrawals.payByHand.part.card', {card: cardLabel(leg.card) || t(CARD_UNKNOWN_KEY)})}
                                        {:else}
                                            {t('withdrawals.payByHand.part.payNow')}
                                        {/if}
                                    </div>
                                    <!-- where to pay shows only once the part is held for this admin (step 1 done), and never while a finance
                                         incident is open on the held part: then the finance warning below replaces every pay instruction -->
                                    {#if p.state.kind === 'holding' && !heldIncident(withdrawal, leg)}
                                        {#if leg.rail === 'PayNow'}
                                            <div class="break-words text-sm font-medium" data-testid="pbh-where">
                                                {#if ben}{t('withdrawals.payByHand.payTo', {name: ben.fullName, phone: readablePhone(ben.phone)})}{:else}{t('withdrawals.payByHand.noPayee')}{/if}
                                            </div>
                                        {:else}
                                            <div class="text-sm font-medium" data-testid="pbh-where">{t('withdrawals.payByHand.cardWhere')}</div>
                                        {/if}
                                    {/if}
                                </div>
                                <span class="shrink-0 text-lg font-bold tabular-nums" data-testid="pbh-amount">{formatMoney(leg.net, $lang)}</span>
                            </div>

                            {#if p.state.kind === 'done'}
                                <p class="flex items-center gap-1.5 text-sm font-medium text-green-700 dark:text-green-300" data-testid="pbh-done">
                                    <Check class="h-4 w-4"/>{t(p.state.hand ? 'withdrawals.payByHand.partDone' : 'withdrawals.payByHand.partPaid')}
                                </p>
                            {:else if p.state.kind === 'disabled'}
                                <p class="text-sm text-muted-foreground" data-testid="pbh-disabled">{t(reasonKey(p.state.reason))}</p>
                            {:else if p.state.kind === 'ready'}
                                <p class="text-sm text-muted-foreground" data-testid="pbh-explain">
                                    {t(leg.status === 'Pending' ? 'withdrawals.payByHand.startHelpFresh' : 'withdrawals.payByHand.startHelpChecked')}
                                </p>
                                {#if choices.length > 0}
                                    <fieldset class="flex flex-col gap-2" disabled={busy[leg.id] != null} data-testid="pbh-how-first">
                                        <legend class="mb-1 text-sm font-medium">{t('withdrawals.payByHand.howFirst')}</legend>
                                        {#each choices as c (c.via + c.cashOut)}
                                            <label class="flex min-h-[44px] items-center gap-2 text-sm">
                                                <input type="radio" name="via-first-{leg.id}" value={c.via}
                                                       checked={f.via === c.via}
                                                       on:change={() => set(leg, {via: c.via, acknowledge: false})}
                                                       data-testid="pbh-first-via-{c.cashOut ? 'cashout-' : ''}{c.via}"/>
                                                {viaLabel(c.via, c.cashOut)}
                                            </label>
                                        {/each}
                                        {#if (leg.rail === 'Card' || needsOwner(leg)) && !owner}
                                            <p class="text-xs text-muted-foreground" data-testid="pbh-owner-note">{t('withdrawals.payByHand.ownerOnlyNote')}</p>
                                        {/if}
                                    </fieldset>
                                    {#if cashOut}
                                        <div class="flex flex-col gap-2 rounded-lg border border-destructive p-3 text-sm" role="alert" data-testid="pbh-first-cashout-warning">
                                            <p class="flex items-start gap-2 font-medium text-destructive"><AlertTriangle class="mt-0.5 h-4 w-4 shrink-0"/>{t('withdrawals.payByHand.cashOutWarning', {amount: formatMoney(leg.net, $lang)})}</p>
                                            <label class="flex min-h-[44px] items-start gap-2">
                                                <input type="checkbox" class="mt-1 h-4 w-4" checked={f.acknowledge}
                                                       on:change={(e) => set(leg, {acknowledge: e.currentTarget.checked})} data-testid="pbh-first-ack"/>
                                                <span>{t('withdrawals.payByHand.cashOutAck')}</span>
                                            </label>
                                        </div>
                                        <label class="flex flex-col gap-1 text-sm">
                                            <span class="font-medium">{t('withdrawals.payByHand.noteRequired', {min: CASH_OUT_NOTE_MIN})}</span>
                                            <textarea class={INPUT} rows="2" maxlength={NOTE_MAX} value={f.note}
                                                      on:input={(e) => set(leg, {note: e.currentTarget.value})} data-testid="pbh-first-note"></textarea>
                                        </label>
                                    {/if}
                                {/if}
                                {#if startErrs.length > 0}
                                    <ul class="list-disc pl-5 text-sm text-destructive" data-testid="pbh-errors-start">
                                        {#each startErrs as e}<li>{t(startErrorKey(e), {min: CASH_OUT_NOTE_MIN})}</li>{/each}
                                    </ul>
                                {/if}
                                <Button class="min-h-[44px]" on:click={() => start(leg)} disabled={busy[leg.id] != null || startErrs.length > 0} data-testid="pbh-start-{leg.id}">
                                    {#if busy[leg.id] === 'start'}<LucideLoader class="mr-2 h-4 w-4 animate-spin"/>{/if}
                                    {t(busy[leg.id] === 'start' ? 'withdrawals.payByHand.starting' : 'withdrawals.payByHand.startButton')}
                                </Button>
                            {:else if p.state.kind === 'heldByOther'}
                                <p class="flex items-start gap-1.5 text-sm" data-testid="pbh-held-other">
                                    <Lock class="mt-0.5 h-4 w-4 shrink-0"/>
                                    <span>
                                        {t('withdrawals.payByHand.heldBy', {who: ''})}<AdminName id={p.state.by}/>
                                        {#if leg.handHeldAt} · {formatEventDateTime(leg.handHeldAt, $lang, $viewerTz)}{/if}
                                        <br>{t(p.state.canRelease ? 'withdrawals.payByHand.heldOwnerHint' : 'withdrawals.payByHand.heldOtherHint')}
                                    </span>
                                </p>
                                {#if isHeldStale(leg, now)}
                                    <p class="text-sm font-medium text-destructive" role="alert" data-testid="pbh-held-stale">{t('withdrawals.payByHand.heldStale')}</p>
                                {/if}
                                {#if p.state.canRelease}
                                    <Button variant="outline" class="min-h-[44px]" on:click={() => release(leg)} disabled={busy[leg.id] != null} data-testid="pbh-release-{leg.id}">
                                        {#if busy[leg.id] === 'release'}<LucideLoader class="mr-2 h-4 w-4 animate-spin"/>{/if}
                                        {t('withdrawals.payByHand.release')}
                                    </Button>
                                {/if}
                            {:else if p.state.kind === 'holding'}
                                <div class="rounded-lg bg-blue-100 p-3 text-sm dark:bg-blue-900/30" data-testid="pbh-holding">
                                    <p class="font-semibold">{t('withdrawals.payByHand.holdingTitle')}</p>
                                    {#if heldIncident(withdrawal, leg)}
                                        <p class="font-medium text-destructive" role="alert" data-testid="pbh-holding-incident">{t('withdrawals.payByHand.holdingIncident')}</p>
                                    {:else}
                                        <p>{t('withdrawals.payByHand.holdingBody')}</p>
                                    {/if}
                                    {#if heldVia(leg)}
                                        <p class="mt-1 font-medium" data-testid="pbh-held-via">{t('withdrawals.payByHand.heldVia', {via: viaLabel(heldVia(leg) ?? 'paynow', cashOut)})}</p>
                                    {/if}
                                    {#if isHeldStale(leg, now)}<p class="mt-1 font-medium text-destructive" data-testid="pbh-held-stale">{t('withdrawals.payByHand.heldStaleSelf')}</p>{/if}
                                </div>
                                <fieldset class="flex flex-col gap-2" disabled={busy[leg.id] != null}>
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
                                    {#if (leg.rail === 'Card' || needsOwner(leg)) && !owner}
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
                                <Button class="min-h-[44px]" on:click={() => submit(leg)} disabled={busy[leg.id] != null} data-testid="pbh-submit-{leg.id}">
                                    {#if busy[leg.id] === 'submit'}<LucideLoader class="mr-2 h-4 w-4 animate-spin"/>{/if}
                                    {t(busy[leg.id] === 'submit' ? 'withdrawals.payByHand.submitting' : 'withdrawals.payByHand.submit', {amount: formatMoney(leg.net, $lang)})}
                                </Button>
                                <Button variant="link" class="min-h-[44px] self-start px-0 text-muted-foreground" on:click={() => release(leg)} disabled={busy[leg.id] != null} data-testid="pbh-release-{leg.id}">
                                    {#if busy[leg.id] === 'release'}<LucideLoader class="mr-2 h-4 w-4 animate-spin"/>{/if}
                                    {t('withdrawals.payByHand.release')}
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
