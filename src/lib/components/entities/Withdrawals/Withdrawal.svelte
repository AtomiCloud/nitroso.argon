<script lang="ts">
    import {provideWaitingObservations} from "./waiting-clock";
    provideWaitingObservations();
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";

    //@ts-ignore
    import * as Card from "$lib/components/ui/card";
    //@ts-ignore
    import * as HoverCard from "$lib/components/ui/hover-card";
    //@ts-ignore
    import * as Alert from "$lib/components/ui/alert";
    import type {WithdrawalRes} from "$lib/api/core/data-contracts";
    import {Badge} from "$lib/components/ui/badge";
    import {Button} from "$lib/components/ui/button";
    import {WITHDRAWAL_STATUS_BADGE} from "../../../../routes/withdrawals/withdrawal_status.js";
    import {page} from "$app/stores";
    import CancelWithdrawal from "$lib/components/entities/Withdrawals/CancelWithdrawal.svelte";
    import RejectWithdrawal from "$lib/components/entities/Withdrawals/RejectWithdrawal.svelte";
    import {heldBlocksActions, HELD_BLOCKS_KEY} from "$lib/components/entities/Withdrawals/pieces/pay-by-hand";
    import ApproveWithdrawal from "$lib/components/entities/Withdrawals/ApproveWithdrawal.svelte";
    import CompleteWithdrawalManual from "$lib/components/entities/Withdrawals/CompleteWithdrawalManual.svelte";
    import RequeueWithdrawal from "$lib/components/entities/Withdrawals/RequeueWithdrawal.svelte";
    import WithdrawalPayoutDetails from "$lib/components/entities/Withdrawals/WithdrawalPayoutDetails.svelte";
    import PayoutStatus from "$lib/components/entities/Withdrawals/PayoutStatus.svelte";
    import PayoutReceiptLink from "$lib/components/entities/Withdrawals/PayoutReceiptLink.svelte";
    import DownloadWithdrawalReceipt from "$lib/components/entities/Withdrawals/DownloadWithdrawalReceipt.svelte";
    import {receiptDownloadable} from "$lib/components/entities/Withdrawals/status-view";
    import {canRefreshPayout, canResolveFailedPayNow, isPostSettlementFailure, payoutError} from "$lib/components/entities/Withdrawals/payout";
    import {approvalStates, approvalStateFor, pendingActionsAllowed, pendingNonPaymentActionsAllowed} from "$lib/components/entities/Withdrawals/approval";
    import {readablePhone} from "$lib/components/entities/Withdrawals/pieces/where-money";
    import WithdrawalRefunds from "$lib/components/entities/Withdrawals/WithdrawalRefunds.svelte";
    import LegacyCardPayNowWarning from "$lib/components/entities/Withdrawals/LegacyCardPayNowWarning.svelte";
    import {canRejectParkedCardRefund, cardRefundTitleI18nKey, isCardRefund, rmiActions, sliceErrors} from "$lib/components/entities/Withdrawals/withdrawal";
    import CustomerWithdrawalStatus from "$lib/components/entities/Withdrawals/CustomerWithdrawalStatus.svelte";
    import AdminWithdrawal from "$lib/components/entities/Withdrawals/pieces/AdminWithdrawal.svelte";
    import {isPiecesFlow} from "$lib/components/entities/Withdrawals/approval";
    import {toResult} from "$lib/utility";
    import {describeProblem} from "$lib/components/entities/Withdrawals/pieces/problem";
    import {api} from "../../../../store";
    import {toast} from "svelte-sonner";
    import {invalidateAll} from "$app/navigation";
    import {AlertTriangle, LucideLoader} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatEventDate, formatEventTime, formatEventDateTime} from "$lib/i18n";
    import {onMount} from "svelte";
    import {createLivePoller} from "$lib/components/entities/Withdrawals/live-poll";
    import {actionEpoch, noteAction, rejudgeLockFromPoll, validFreshWithdrawal, withdrawalInFlight} from "$lib/components/entities/Withdrawals/live-status";

    export let withdrawal: WithdrawalRes;
    export let admin: boolean;

    let reconciling = false;

    // Live status: while money is moving (see withdrawalInFlight) the page re-reads this withdrawal by itself and
    // updates in place. A read that was overtaken by an action (or by a newer page load) is thrown away. A fresh,
    // validated read is also judged by the EXISTING approval policy when the Approve lock is waiting for one
    // (rejudgeLockFromPoll): the lock only opens when that policy says another payment is provably safe.
    import WithdrawalWaiting from "./WithdrawalWaiting.svelte";
    import {withdrawalWaiting} from "./waiting";
    $: hasWaiting = withdrawalWaiting(withdrawal).length > 0;
    let stalled = false;
    let refreshingLive = false;
    const poller = createLivePoller<{before: WithdrawalRes; epoch: number; data: unknown}, WithdrawalRes>({
        fetch: async () => {
            const before = withdrawal;
            const epoch = actionEpoch();
            const userId = admin ? undefined : ($page.data.user?.principal?.id ?? '');
            const res = await $api.vWithdrawalDetail2(before.principal.id, "1.0", {userId}, {cache: 'no-store'});
            if (!res.ok) throw Object.assign(new Error('Withdrawal reload failed'), {status: res.status});
            return {before, epoch, data: res.data};
        },
        apply: ({before, epoch, data}) => {
            const fresh = validFreshWithdrawal(data, withdrawal.principal.id);
            if (fresh && withdrawal === before && actionEpoch() === epoch) {
                withdrawal = fresh;
                rejudgeLockFromPoll(fresh);
            }
            return withdrawal;
        },
        isInFlight: withdrawalInFlight,
        onChange: () => {
            stalled = poller.gaveUp;
        },
    });
    // the fallback after the live updates gave up (errors, or the server refused): one read on demand
    async function refreshLive() {
        if (refreshingLive) return;
        refreshingLive = true;
        noteAction();
        const ok = await poller.refresh();
        noteAction();
        refreshingLive = false;
        if (ok) toast.info($_('withdrawals.approve.refreshed', { locale: $lang }));
        else toast.error($_('withdrawals.approve.refreshFailed', { locale: $lang }));
    }
    let mounted = false;
    onMount(() => {
        mounted = true;
        return () => poller.stop();
    });
    $: if (mounted) poller.sync(withdrawal);
    $: live = withdrawalInFlight(withdrawal);

    // card-refund slices Airwallex refused to create, surfaced in the RMI alert
    $: rejectedSlices = sliceErrors(withdrawal);

    // card refunds have no confirmation number: their alert swaps the PayNow
    // force complete for the manual (receipt upload) completion
    $: rmi = rmiActions(withdrawal.principal);

    // Airwallex paid and then failed the transfer: no retry / mark-paid /
    // force-complete / reject is safe, only manual finance reconciliation
    $: postSettlement = isPostSettlementFailure(withdrawal.principal);
    // zinc #110: a parked CARD withdrawal is only rejected when no refund paid and none can still be live
    $: rejectAllowed = !isCardRefund(withdrawal.principal.record) || canRejectParkedCardRefund({...withdrawal.principal, refunds: withdrawal.refunds});
    $: canResolve = isCardRefund(withdrawal.principal.record) || canResolveFailedPayNow(withdrawal.principal);
    $: pendingActions = pendingActionsAllowed(withdrawal.principal, approvalStateFor(withdrawal.principal.id, $approvalStates));
    $: pendingNonPaymentActions = pendingNonPaymentActionsAllowed(withdrawal.principal, approvalStateFor(withdrawal.principal.id, $approvalStates));

    // Admin escape hatch on "Processing": ask the backend to re-check the
    // payout against Airwallex right now instead of waiting for the next
    // scheduled reconcile pass.
    async function reconcile() {
        if (reconciling) return;
        reconciling = true;
        noteAction();
        await toResult(() => $api.vWithdrawalReconcileCreate(withdrawal.principal.id, "1.0"
        ), $_('withdrawals.reconcile.failed', { locale: $lang })).match({
            ok: () => {
                toast.info($_('withdrawals.reconcile.success', { locale: $lang }));
                invalidateAll();
            },
            err: (e) => {
                console.error(e);
                toast.error(describeProblem(e, (k, v) => $_(k, { locale: $lang, values: v }), $_('withdrawals.reconcile.failed', { locale: $lang })));
            }
        })
        reconciling = false;
        noteAction();
    }

</script>


{#if stalled && !(isPiecesFlow(withdrawal.principal) && admin)}
    <div class="flex flex-wrap items-center gap-2 text-sm text-muted-foreground" data-testid="live-stalled">
        {$_('withdrawals.approve.liveStalled', { locale: $lang })}
        {#if !hasWaiting}
        <Button variant="link" size="sm" class="p-0 {admin ? 'h-auto' : 'min-h-11 px-2'}" on:click={refreshLive} disabled={refreshingLive} data-testid="live-refresh">
            {#if refreshingLive}<LucideLoader class="mr-1 h-3 w-3 animate-spin"/>{/if}
            {$_(refreshingLive ? 'actions.refreshing' : 'actions.refreshNow', { locale: $lang })}
        </Button>
        {/if}
    </div>
{/if}
{#if !admin}
    <!-- the customer sees one full-page status per withdrawal (legacy or Pieces); the live poller above feeds it -->
    <CustomerWithdrawalStatus bind:withdrawal {stalled} currentUserId={$page.data.user?.principal?.id ?? null}/>
{:else if isPiecesFlow(withdrawal.principal)}
    <!-- the admin panel of a Pieces withdrawal: one lead action, legs, owner-only activity; Legacy renders exactly as before -->
    <AdminWithdrawal bind:withdrawal currentUserId={$page.data.user?.principal?.id ?? null} onRefreshLive={refreshLive} {refreshingLive} {stalled}/>
{:else}
<div class="flex flex-wrap gap-4">
    <Card.Root class="flex-1">
        <Card.Header>
            <div class="flex flex-wrap justify-between">
                <div>
                    <Card.Title>
                        {#if isCardRefund(withdrawal.principal.record)}
                            {$_(cardRefundTitleI18nKey(withdrawal.principal.status.status ?? 'Pending'), {
                                locale: $lang,
                                values: { amount: formatMoney(withdrawal.principal.record.amount, $lang) }
                            })}
                        {:else}
                            {$_('withdrawals.card.amountToPayNow', { locale: $lang, values: { amount: formatMoney(withdrawal.principal.record.amount, $lang), payNowNumber: withdrawal.principal.record.payNowNumber } })}
                        {/if}
                    </Card.Title>
                    <Card.Description>{withdrawal.principal.id}</Card.Description>
                    <div class="pt-1 text-sm text-muted-foreground">
                        {$_(`withdrawals.method.${isCardRefund(withdrawal.principal.record) ? 'CardRefund' : 'PayNow'}`, { locale: $lang })}
                    </div>
                    {#if admin}
                        <!-- where this legacy withdrawal goes: the payee for PayNow, and for a card refund what is (not yet) known -->
                        {#if isCardRefund(withdrawal.principal.record)}
                            <p class="pt-2 text-sm" data-testid="legacy-card-note">
                                <span class="font-medium">{$_('withdrawals.admin.legacyCardTitle', { locale: $lang })}.</span>
                                {$_(withdrawal.refunds?.length > 0 ? 'withdrawals.admin.legacyCardNoteDone' : 'withdrawals.admin.legacyCardNote', { locale: $lang })}
                            </p>
                            {#if withdrawal.principal.status.status === 'Pending' && !(withdrawal.refunds?.length > 0)}
                                {#key withdrawal.principal.id}
                                    <LegacyCardPayNowWarning withdrawalId={withdrawal.principal.id}/>
                                {/key}
                            {/if}
                        {:else if withdrawal.principal.payeeName || withdrawal.principal.record.payNowNumber}
                            <p class="pt-2 text-sm break-words" data-testid="legacy-paynow-payee">
                                {$_('withdrawals.pieces.detail.payNowTo', { locale: $lang, values: { name: withdrawal.principal.payeeName ?? '', phone: readablePhone(withdrawal.principal.record.payNowNumber) } })}
                            </p>
                        {/if}
                    {/if}
                </div>
                <div>
                    <Badge class="{WITHDRAWAL_STATUS_BADGE[withdrawal.principal.status.status ?? ''].color}">{$_(`withdrawals.status.${withdrawal.principal.status.status ?? ''}`, { locale: $lang })}</Badge>
                </div>
            </div>
        </Card.Header>
        <Card.Content>
            {#if withdrawal.principal.payout != null}
                <div class="pb-4">
                    <WithdrawalPayoutDetails payout={withdrawal.principal.payout}/>
                </div>
            {/if}
            {#if live || hasWaiting}
                <div class="pb-4" data-testid="live-hint"><WithdrawalWaiting {withdrawal} admin summary/></div>
            {/if}
            {#if !isCardRefund(withdrawal.principal.record)}
                <div class="pb-4 flex flex-col gap-3">
                    <PayoutStatus withdrawal={withdrawal.principal} {admin}/>
                    <div class="flex flex-wrap gap-4">
                        <PayoutReceiptLink withdrawal={withdrawal.principal}/>
                    </div>
                </div>
            {/if}
            {#if receiptDownloadable(withdrawal)}
                <div class="pb-4 flex flex-wrap gap-4">
                    <!-- one PDF for the whole withdrawal (each card refund with its ARN, or the PayNow payout) -->
                    <DownloadWithdrawalReceipt withdrawalId={withdrawal.principal.id}/>
                </div>
            {/if}
            {#if admin && isCardRefund(withdrawal.principal.record) && canRefreshPayout(withdrawal.principal)}
                <div class="pb-4">
                    <!-- a fallback: the server re-checks by itself and this page updates on its own -->
                    <Button variant="link" size="sm" class="h-auto p-0" on:click={reconcile} disabled={reconciling} data-testid="reconcile-now">
                        {#if reconciling}
                            <LucideLoader class="mr-1 h-3 w-3 animate-spin"/>
                        {/if}
                        {$_(reconciling ? 'actions.refreshing' : 'withdrawals.reconcile.trigger', { locale: $lang })}
                    </Button>
                </div>
            {/if}
            <div class="flex flex-wrap justify-between">
                <div>
                    {$_('withdrawals.card.by', { locale: $lang })}
                    <HoverCard.Root>
                        <HoverCard.Trigger
                                class="hover:underline underline-offset-4 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-8 focus-visible:outline-black">
                            <a href="/users/{withdrawal.user.id}" class="hover:text-primary transition-colors">
                                @{withdrawal.user.username}
                            </a>
                        </HoverCard.Trigger>
                        <HoverCard.Content class="w-80">
                            <div class="flex justify-between space-x-4">
                                <div class="space-y-1">
                                    <h4 class="text-sm font-semibold">@{withdrawal.user.username}</h4>
                                    <p class="text-sm">{withdrawal.user.id}</p>
                                    <a href="/users/{withdrawal.user.id}" class="text-xs text-primary hover:underline">
                                        {$_('withdrawals.card.viewUserProfile', { locale: $lang })}
                                    </a>
                                </div>
                            </div>
                        </HoverCard.Content>
                    </HoverCard.Root>
                </div>
            </div>
        </Card.Content>
    </Card.Root>
    <Card.Root class="flex w-full lg:flex-1 flex-full justify-center items-center">
        <Card.Header>
            <Card.Title
                    class="text-3xl"><EventTime value={withdrawal?.principal?.createAt} reserve={formatEventDate(withdrawal?.principal?.createAt, $lang, null)}>{formatEventDate(withdrawal?.principal?.createAt, $lang, $viewerTz)}</EventTime></Card.Title>
            <Card.Description
                    class="text-center"><EventTime value={withdrawal?.principal?.createAt} reserve={reserveEventTime(formatEventTime(withdrawal?.principal?.createAt, $lang, null))}>{formatEventTime(withdrawal?.principal?.createAt, $lang, $viewerTz)}</EventTime></Card.Description>
        </Card.Header>
    </Card.Root>
</div>
{#if withdrawal.refunds?.length > 0}
<div>
    <WithdrawalRefunds refunds={withdrawal.refunds}/>
</div>
{/if}
{#if withdrawal.principal.status.status === "Pending"}
<div>
    <Card.Root>
        <Card.Header>
            <Card.Title>{$_('fields.actions', { locale: $lang })}</Card.Title>
        </Card.Header>
        <Card.Content>
            <div class="flex flex-1 flex-wrap gap-4">
                {#if admin}
                    <!-- Approve pays NOW: a PayNow withdrawal is sent through
                         Airwallex the moment the admin confirms the payee name -->
                    {#key withdrawal.principal.id}
                        <ApproveWithdrawal withdrawal={withdrawal.principal} refunds={withdrawal.refunds} customer={withdrawal.user?.username} on:updated={(event) => withdrawal = {...withdrawal, principal: event.detail}}/>
                    {/key}
                    {#if pendingActions}
                        <CompleteWithdrawalManual withdrawal={withdrawal.principal}/>
                    {/if}
                    {#if pendingNonPaymentActions}
                        <RejectWithdrawal withdrawal={withdrawal.principal}/>
                    {/if}
                {/if}
                {#if pendingNonPaymentActions}
                    <CancelWithdrawal withdrawal={withdrawal.principal} userId={withdrawal?.user?.id ?? ''}/>
                {/if}
            </div>
        </Card.Content>

    </Card.Root>
</div>
{/if}
{#if withdrawal.principal.status.status === "RequireManualIntervention"}
<div>
    <Alert.Root variant="destructive">
        <AlertTriangle class="h-4 w-4"/>
        <Alert.Title>{$_(admin ? 'withdrawals.rmi.title' : 'withdrawals.rmi.customerTitle', { locale: $lang })}</Alert.Title>
        <Alert.Description>
            {#if admin}
            <div class="flex flex-col gap-3">
                <p class="text-justify">
                    {$_('withdrawals.rmi.description', { locale: $lang, values: { attempts: withdrawal.principal.payout?.reconcileAttempts ?? 0 } })}
                </p>
                {#if rmi.confirmationLines}
                    {#if withdrawal.principal.payout?.confirmationNumber}
                        <p>
                            {$_('withdrawals.rmi.confirmationLine', { locale: $lang })}
                            <span class="font-mono font-semibold">{withdrawal.principal.payout.confirmationNumber}</span>
                        </p>
                    {:else}
                        <p>{$_('withdrawals.rmi.noConfirmation', { locale: $lang })}</p>
                    {/if}
                {/if}
                {#if !isCardRefund(withdrawal.principal.record)}
                    {#if admin && payoutError(withdrawal.principal.payout)}
                        <p class="break-words">
                            {$_('withdrawals.payout.lastError', { locale: $lang, values: { message: payoutError(withdrawal.principal.payout) } })}
                        </p>
                    {/if}
                    {#if postSettlement}
                        <p class="font-semibold">{$_('withdrawals.rmi.postSettlement', { locale: $lang })}</p>
                    {:else if canResolve}
                        <p>{$_('withdrawals.rmi.payoutFailedHint', { locale: $lang })}</p>
                    {:else}
                        <p class="font-semibold">{$_('withdrawals.rmi.outcomeUnknown', { locale: $lang })}</p>
                    {/if}
                {/if}
                {#if rejectedSlices.length > 0}
                    <p>{$_('withdrawals.rmi.sliceErrors', { locale: $lang, values: { count: rejectedSlices.length } })}</p>
                {/if}
                {#if admin && !postSettlement && canResolve}
                    <p class="text-justify">{$_(rmi.chooseActionKey, { locale: $lang })}</p>
                    <div class="flex flex-wrap gap-4">
                        {#if rmi.completeManual || !isCardRefund(withdrawal.principal.record)}
                            <CompleteWithdrawalManual withdrawal={withdrawal.principal}/>
                        {/if}
                        {#if rejectAllowed}
                            <RejectWithdrawal withdrawal={withdrawal.principal} triggerLabel={$_('withdrawals.rmi.reject', { locale: $lang })} blockedReason={heldBlocksActions(withdrawal.legs) ? $_(HELD_BLOCKS_KEY, { locale: $lang }) : null}/>
                        {/if}
                        <RequeueWithdrawal withdrawal={withdrawal.principal}/>
                    </div>
                    {#if !rejectAllowed}
                        <p class="text-justify text-sm" data-testid="reject-blocked-card">{$_('withdrawals.rmi.rejectBlockedCard', { locale: $lang })}</p>
                    {/if}
                {/if}
            </div>
            {:else}
                <p>{$_('withdrawals.rmi.customerStatus', { locale: $lang })}</p>
            {/if}
        </Alert.Description>
    </Alert.Root>
</div>
{/if}
<div>
    {#if withdrawal.principal.complete != null}
        <Card.Root class="flex-1">

            <Card.Header>
                <div class="flex justify-between">
                    <div>
                        <Card.Title>{$_(`withdrawals.status.${withdrawal.principal.status.status ?? ''}`, { locale: $lang })}</Card.Title>
                        <Card.Description><EventTime value={withdrawal.principal.complete.completedAt} reserve={reserveEventTime(formatEventDateTime(withdrawal.principal.complete.completedAt, $lang, null))}>{formatEventDateTime(withdrawal.principal.complete.completedAt, $lang, $viewerTz)}</EventTime></Card.Description>
                    </div>
                    {#if withdrawal.completer}
                    <div class="flex flex-wrap gap-2">
                        {$_('withdrawals.card.completer', { locale: $lang })}
                        <HoverCard.Root>
                            <HoverCard.Trigger
                                    class="hover:underline underline-offset-4 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-8 focus-visible:outline-black">
                                <a href="/users/{withdrawal.completer.id}" class="hover:text-primary transition-colors">
                                    @{withdrawal.completer.username}
                                </a>
                            </HoverCard.Trigger>
                            <HoverCard.Content class="w-80">
                                <div class="flex justify-between space-x-4">
                                    <div class="space-y-1">
                                        <h4 class="text-sm font-semibold">@{withdrawal.completer.username}</h4>
                                        <p class="text-sm">{withdrawal.completer.id}</p>
                                        <a href="/users/{withdrawal.completer.id}" class="text-xs text-primary hover:underline">
                                            {$_('withdrawals.card.viewUserProfile', { locale: $lang })}
                                        </a>
                                    </div>
                                </div>
                            </HoverCard.Content>
                        </HoverCard.Root>
                    </div>
                    {/if}
                </div>


            </Card.Header>
            <Card.Content>
                <div class="flex flex-col justify-center gap-4">
                    {#if withdrawal.principal.payout != null}
                        <WithdrawalPayoutDetails payout={withdrawal.principal.payout}/>
                    {/if}
                    <p>{withdrawal.principal?.complete?.note ?? $_('withdrawals.card.noNote', { locale: $lang })}</p>
                    {#if withdrawal.principal?.complete?.receipt != null}
                        <img src="{withdrawal.principal.complete.receipt}" alt={$_('withdrawals.card.receiptAlt', { locale: $lang })} class="w-full">
                    {/if}
                </div>

            </Card.Content>
        </Card.Root>
    {/if}
</div>
{/if}
