<script lang="ts">
    /**
     * Detail of a flow=Pieces withdrawal (customer and admin): one card per leg.
     * Legacy withdrawals never reach this component. The customer view is built
     * from legView(admin=false), which has no diagnostics at all.
     */
    //@ts-ignore
    import * as Card from "$lib/components/ui/card";
    //@ts-ignore
    import * as Alert from "$lib/components/ui/alert";
    import {Badge} from "$lib/components/ui/badge";
    import {AlertTriangle} from "lucide-svelte";
    import type {WithdrawalRes} from "$lib/api/core/data-contracts";
    import {WITHDRAWAL_STATUS_BADGE} from "../../../../../routes/withdrawals/withdrawal_status.js";
    import CancelWithdrawal from "../CancelWithdrawal.svelte";
    import {maskPayNow} from "../payout";
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatDateTime} from "$lib/i18n";
    import LegCard from "./LegCard.svelte";
    import LegActions from "./LegActions.svelte";
    import PiecesAdmin from "./PiecesAdmin.svelte";
    import PayNowDetailsForm from "./PayNowDetailsForm.svelte";
    import {CARD_REFUND_RETURN_STUCK, canCancelPieces, isReturningToWallet, lateSettlementOpenLegs, legsOf, manualReasonKey, needsPayNowDetailsForm, withdrawalSource} from "./legs";
    import {CARD_UNKNOWN_KEY} from "./badges";
    import {withdrawalInFlight} from "../live-status";

    export let withdrawal: WithdrawalRes;
    export let admin: boolean;
    /** the signed-in user: Cancel is the owner's own action (zinc cancels for the caller only), admin or not */
    export let currentUserId: string | null = null;

    $: p = withdrawal.principal;
    $: status = p.status.status ?? '';
    // the page re-reads this withdrawal by itself while money is moving (see Withdrawal.svelte)
    $: live = withdrawalInFlight(withdrawal);
    $: showCancel = canCancelPieces(withdrawal, currentUserId);
    $: showDetailsForm = needsPayNowDetailsForm(withdrawal, admin);
    $: hasPayNowDetails = !!(p.payNowFullName && p.payNowPhone);
    $: source = withdrawalSource(withdrawal);
    // the reason this withdrawal is parked (zinc #106: late_settlement_after_return, manual_resolution_claimed, …), in words
    $: reasonKey = manualReasonKey(p.manualReason);
    $: reasonText = reasonKey ? $_(reasonKey, {locale: $lang}) : (p.manualReason ?? '-');
    // a refund settled after its money went back to the wallet: every withdrawal of this wallet is on hold until an admin resolves it
    $: frozenByLate = lateSettlementOpenLegs(withdrawal).length > 0;
</script>

<div class="flex flex-col gap-4" data-testid="pieces-withdrawal">
    <Card.Root>
        <Card.Header>
            <div class="flex flex-wrap justify-between gap-2">
                <div>
                    <Card.Title>{$_('withdrawals.pieces.detail.title', {locale: $lang, values: {amount: formatMoney(p.record.amount, $lang)}})}</Card.Title>
                    <Card.Description>{p.id}</Card.Description>
                    <div class="pt-1 text-sm text-muted-foreground">{formatDateTime(p.createAt, $lang)}</div>
                </div>
                <div>
                    <Badge class="{WITHDRAWAL_STATUS_BADGE[status]?.color ?? ''}">{$_(`withdrawals.status.${status}`, {locale: $lang})}</Badge>
                </div>
            </div>
        </Card.Header>
        {#if live}
            <Card.Content class="text-sm text-muted-foreground" data-testid="live-hint">
                {$_('withdrawals.approve.sendingToBank', {locale: $lang})}
            </Card.Content>
        {/if}
        {#if source}
            <Card.Content class="text-sm" data-testid="withdrawal-source">
                {#if source.kind === 'card'}
                    {$_('withdrawals.sources.sourceCard', {locale: $lang, values: {card: source.cardLabel || $_(CARD_UNKNOWN_KEY, {locale: $lang})}})}
                {:else}
                    {$_('withdrawals.sources.sourcePayNow', {locale: $lang})}
                {/if}
            </Card.Content>
        {/if}
        {#if hasPayNowDetails}
            <Card.Content class="text-sm">
                {$_('withdrawals.pieces.detail.payNowTo', {locale: $lang, values: {name: p.payNowFullName, phone: admin ? maskPayNow(p.payNowPhone) : p.payNowPhone}})}
            </Card.Content>
        {/if}
    </Card.Root>

    {#if showDetailsForm && status === 'Pending'}
        <Card.Root data-testid="pending-details">
            <Card.Header><Card.Title>{$_('withdrawals.pieces.details.title', {locale: $lang})}</Card.Title></Card.Header>
            <Card.Content>
                <PayNowDetailsForm withdrawalId={p.id} initialName={p.payNowFullName ?? ""} initialPhone={p.payNowPhone ?? ""}
                                   on:updated={(e) => (withdrawal = e.detail)}/>
            </Card.Content>
        </Card.Root>
    {/if}

    {#if status === 'Processing' && isReturningToWallet(withdrawal)}
        <Alert.Root data-testid="pieces-returning">
            <AlertTriangle class="h-4 w-4"/>
            <Alert.Description>{$_(admin ? 'withdrawals.sources.returningAdmin' : 'withdrawals.sources.returningCustomer', {locale: $lang})}</Alert.Description>
        </Alert.Root>
    {/if}

    {#if admin && frozenByLate}
        <Alert.Root variant="destructive" data-testid="pieces-frozen">
            <AlertTriangle class="h-4 w-4"/>
            <Alert.Title>{$_('withdrawals.pieces.frozen.title', {locale: $lang})}</Alert.Title>
            <Alert.Description>{$_('withdrawals.pieces.frozen.admin', {locale: $lang})}</Alert.Description>
        </Alert.Root>
    {/if}

    {#if status === 'RequireManualIntervention'}
        <Alert.Root variant="destructive" data-testid="pieces-rmi">
            <AlertTriangle class="h-4 w-4"/>
            <Alert.Title>{$_(admin ? 'withdrawals.rmi.title' : 'withdrawals.rmi.customerTitle', {locale: $lang})}</Alert.Title>
            <Alert.Description>
                {#if showDetailsForm}
                    <PayNowDetailsForm withdrawalId={p.id} on:updated={(e) => (withdrawal = e.detail)}/>
                {:else if admin && p.manualReason === CARD_REFUND_RETURN_STUCK}
                    <p data-testid="pieces-return-stuck">{$_('withdrawals.sources.returnStuckAdmin', {locale: $lang})}</p>
                {:else if admin}
                    <p>{$_('withdrawals.pieces.rmi.admin', {locale: $lang, values: {reason: reasonText}})}</p>
                {:else}
                    <p>{$_('withdrawals.rmi.customerStatus', {locale: $lang})}</p>
                {/if}
            </Alert.Description>
        </Alert.Root>
    {/if}

    <div class="flex flex-col gap-4" data-testid="legs">
        {#each legsOf(withdrawal) as leg (leg.id)}
            <LegCard {withdrawal} {leg} {admin}>
                {#if admin}
                    <LegActions {withdrawal} {leg} on:updated={(e) => (withdrawal = e.detail)}/>
                {/if}
            </LegCard>
        {/each}
    </div>

    {#if admin}
        <PiecesAdmin {withdrawal} on:updated={(e) => (withdrawal = e.detail)}/>
    {/if}

    {#if showCancel}
        <Card.Root>
            <Card.Header><Card.Title>{$_('fields.actions', {locale: $lang})}</Card.Title></Card.Header>
            <Card.Content>
                <CancelWithdrawal withdrawal={p} userId={withdrawal.user?.id ?? ''}/>
            </Card.Content>
        </Card.Root>
    {/if}
</div>
