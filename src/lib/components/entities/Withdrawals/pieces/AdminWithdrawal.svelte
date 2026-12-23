<script lang="ts">
    import {provideWaitingObservations} from "../waiting-clock";
    provideWaitingObservations();
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    /**
     * The ADMIN view of one Pieces withdrawal: who asked and how much, ONE lead action (Approve, or the calm
     * in-flight note), the legs with their status and gateway status, and (owners) the activity from the audit
     * trail. Two columns from 900px, one below. This only arranges the existing pieces: the gates, API calls,
     * confirmations, live polling (Withdrawal.svelte) and the lock all live where they always did.
     * The customer view is PiecesWithdrawal.
     */
    //@ts-ignore
    import * as Alert from "$lib/components/ui/alert";
    import {AlertTriangle} from "lucide-svelte";
    import type {WithdrawalRes} from "$lib/api/core/data-contracts";
    import {page} from "$app/stores";
    import {isOwner} from "$lib/roles/roles";
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatEventDateTime} from "$lib/i18n";
    import AdminLegRow from "./AdminLegRow.svelte";
    import AdminActivity from "./AdminActivity.svelte";
    import DownloadWithdrawalReceipt from "../DownloadWithdrawalReceipt.svelte";
    import {receiptDownloadable} from "../status-view";
    import LegActions from "./LegActions.svelte";
    import PayByHandDialog from "./PayByHandDialog.svelte";
    import {isParkedHeldPayNow, showOnLeg} from "./pay-by-hand";
    import ResolvePaidAfterFailure from "./ResolvePaidAfterFailure.svelte";
    import PiecesAdmin from "./PiecesAdmin.svelte";
    import PayNowDetailsForm from "./PayNowDetailsForm.svelte";
    import {CARD_REFUND_RETURN_STUCK, isReturningToWallet, lateSettlementOpenLegs, legsOf, legsSignature, manualReasonKey, needsPayNowDetailsForm, withdrawalSource} from "./legs";
    import {CARD_UNKNOWN_KEY} from "./badges";
    import {readablePhone} from "./where-money";
    import {initials, statusTone, withdrawalTotals, type Tone} from "./admin-panel";
    import {withdrawalInFlight} from "../live-status";
    import {shortId} from "../../../../../routes/audit/audit";
    import * as Card from "$lib/components/ui/card";
    import {CARD as CARD_RADIUS, CHOICE_AMOUNT, LINE_AMOUNT} from "../../Wallets/money-type";

    export let withdrawal: WithdrawalRes;
    /** the signed-in user: Cancel is the owner's own action (zinc cancels for the caller only), admin or not */
    export let currentUserId: string | null = null;
    /** the page's live re-read of this withdrawal (the poller in Withdrawal.svelte) */
    export let onRefreshLive: (() => void) | null = null;
    export let refreshingLive = false;
    /** the page's live updates gave up: PiecesAdmin says so next to its Refresh link */
    export let stalled = false;

    $: p = withdrawal.principal;
    $: status = p.status.status ?? '';
    $: live = withdrawalInFlight(withdrawal);
    $: tone = statusTone(status);
    $: totals = withdrawalTotals(withdrawal);
    $: source = withdrawalSource(withdrawal);
    $: showDetailsForm = needsPayNowDetailsForm(withdrawal, true);
    $: hasPayNowDetails = !!(p.payNowFullName && p.payNowPhone);
    $: reasonKey = manualReasonKey(p.manualReason);
    $: reasonText = reasonKey ? $_(reasonKey, {locale: $lang}) : (p.manualReason ?? '-');
    // a refund settled after its money went back to the wallet: every withdrawal of this wallet is on hold until an admin resolves it
    $: frozenByLate = lateSettlementOpenLegs(withdrawal).length > 0;
    $: legList = legsOf(withdrawal);
    // the audit trail is owner-only (the Audit page and zinc's API are): anyone else never gets the Activity card
    $: owner = isOwner($page.data.session);
    // the activity is read again whenever the withdrawal moves
    // (a manual claim / a late settlement do not change a leg's status but do write audit events)
    $: version = `${status}|${legsSignature(withdrawal)}|${legList.map(l => `${l.status}:${l.manualClaimed === true}:${l.lateSettlementOpen === true}`).join(',')}`;

    const PILL: Record<Tone, string> = {
        ok: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
        info: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
        warn: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
        bad: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
        mut: 'bg-muted text-muted-foreground',
    };
    const CARD = CARD_RADIUS;
    const H3 = 'text-xs font-semibold uppercase tracking-wider text-muted-foreground';
</script>

<div class="flex flex-col gap-4" data-testid="pieces-withdrawal">
    <!-- one column on a phone (header, alerts, action, legs, activity); two from 900px (header + legs | action + activity) -->
    <div class="flex flex-col gap-4 min-[900px]:grid min-[900px]:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] min-[900px]:items-start" data-testid="admin-grid">
        <div class="contents min-[900px]:flex min-[900px]:min-w-0 min-[900px]:flex-col min-[900px]:gap-4">
            <Card.Root class="order-1 {CARD}" data-testid="admin-header">
                <Card.Header class="gap-3">
                    <!-- the amount is the hero: a small label over the big figure, the status beside it -->
                    <div class="flex flex-wrap items-start justify-between gap-2">
                        <div class="min-w-0">
                            <h3 class={H3}>{$_('withdrawals.admin.amountLabel', {locale: $lang})}</h3>
                            <p class="mt-1 {CHOICE_AMOUNT}" data-testid="admin-amount">{formatMoney(p.record.amount, $lang)}</p>
                        </div>
                        <span class="inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold {PILL[tone]}" data-testid="status-pill" data-tone={tone}>
                            {#if live}<span class="h-2 w-2 rounded-full bg-current" aria-hidden="true"></span>{/if}
                            {$_(`withdrawals.status.${status}`, {locale: $lang})}
                        </span>
                    </div>
                    <div class="flex items-center gap-3">
                        <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-secondary text-sm font-bold text-secondary-foreground" aria-hidden="true">{initials(withdrawal.user?.username)}</span>
                        <div class="min-w-0">
                            <a href="/users/{withdrawal.user.id}" class="flex min-h-[44px] items-center truncate font-semibold hover:underline" data-testid="admin-user">{withdrawal.user.username ? `@${withdrawal.user.username}` : shortId(withdrawal.user.id)}</a>
                            <div class="truncate text-sm text-muted-foreground">{withdrawal.user.email ?? ''}</div>
                        </div>
                    </div>
                    <div class="break-all text-xs text-muted-foreground">{p.id}</div>
                    <div class="text-xs text-muted-foreground"><EventTime value={p.createAt} reserve={reserveEventTime(formatEventDateTime(p.createAt, $lang, null))}>{formatEventDateTime(p.createAt, $lang, $viewerTz)}</EventTime></div>
                </Card.Header>
                <Card.Content class="flex flex-col gap-3 text-sm">
                    {#if totals}
                        <dl class="grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 tabular-nums" data-testid="admin-totals">
                            <dt class="text-muted-foreground">{$_('withdrawals.admin.requested', {locale: $lang})}</dt>
                            <dd class="text-right">{formatMoney(totals.requested, $lang)}</dd>
                            <dt class="text-muted-foreground">{$_('withdrawals.pieces.quote.fee', {locale: $lang})}</dt>
                            <dd class="text-right">−{formatMoney(totals.fee, $lang)}</dd>
                            <dt class="font-semibold">{$_('withdrawals.admin.userReceives', {locale: $lang})}</dt>
                            <dd class="text-right {LINE_AMOUNT}">{formatMoney(totals.receives, $lang)}</dd>
                        </dl>
                    {/if}
                    {#if source}
                        <p data-testid="withdrawal-source">
                            {#if source.kind === 'card'}
                                {$_('withdrawals.sources.sourceCard', {locale: $lang, values: {card: source.cardLabel || $_(CARD_UNKNOWN_KEY, {locale: $lang})}})}
                            {:else}
                                {$_('withdrawals.sources.sourcePayNow', {locale: $lang})}
                            {/if}
                        </p>
                    {/if}
                    {#if hasPayNowDetails}
                        <p class="break-words">{$_('withdrawals.pieces.detail.payNowTo', {locale: $lang, values: {name: p.payNowFullName, phone: readablePhone(p.payNowPhone)}})}</p>
                    {/if}
                    {#if receiptDownloadable(withdrawal)}
                        <!-- the same PDF the customer downloads: every leg, the ARN of each card refund -->
                        <DownloadWithdrawalReceipt withdrawalId={p.id}/>
                    {/if}
                </Card.Content>
            </Card.Root>

            <Card.Root class="order-4 {CARD}">
                <Card.Header class="pb-3">
                    <h3 class={H3}>{$_('withdrawals.admin.legs', {locale: $lang, values: {count: legList.length}})}</h3>
                </Card.Header>
                <Card.Content class="flex flex-col gap-3" data-testid="legs">
                    {#each legList as leg (leg.id)}
                        <AdminLegRow {withdrawal} {leg}>
                            <LegActions {withdrawal} {leg} on:updated={(e) => (withdrawal = e.detail)}/>
                            {#if isParkedHeldPayNow(leg)}
                                <ResolvePaidAfterFailure {withdrawal} {leg} viewerIsOwner={owner} on:updated={(e) => (withdrawal = e.detail)}/>
                            {/if}
                            {#if showOnLeg(withdrawal, leg, new Date(), {id: currentUserId, owner})}
                                <div class="border-t pt-2" data-testid="leg-pay-by-hand-{leg.id}">
                                    <PayByHandDialog {withdrawal} {currentUserId} onlyLegId={leg.id} compact on:updated={(e) => (withdrawal = e.detail)}/>
                                </div>
                            {/if}
                        </AdminLegRow>
                    {/each}
                </Card.Content>
            </Card.Root>
        </div>

        <div class="contents min-[900px]:flex min-[900px]:min-w-0 min-[900px]:flex-col min-[900px]:gap-4">
            <div class="order-2 flex flex-col gap-4 empty:hidden">
                {#if showDetailsForm && status === 'Pending'}
                    <Card.Root data-testid="pending-details" class={CARD}>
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
                        <Alert.Description>{$_('withdrawals.sources.returningAdmin', {locale: $lang})}</Alert.Description>
                    </Alert.Root>
                {/if}

                {#if frozenByLate}
                    <Alert.Root variant="destructive" data-testid="pieces-frozen">
                        <AlertTriangle class="h-4 w-4"/>
                        <Alert.Title>{$_('withdrawals.pieces.frozen.title', {locale: $lang})}</Alert.Title>
                        <Alert.Description>{$_('withdrawals.pieces.frozen.admin', {locale: $lang})}</Alert.Description>
                    </Alert.Root>
                {/if}

                {#if status === 'RequireManualIntervention'}
                    <Alert.Root variant="destructive" data-testid="pieces-rmi">
                        <AlertTriangle class="h-4 w-4"/>
                        <Alert.Title>{$_('withdrawals.rmi.title', {locale: $lang})}</Alert.Title>
                        <Alert.Description>
                            {#if showDetailsForm}
                                <PayNowDetailsForm withdrawalId={p.id} on:updated={(e) => (withdrawal = e.detail)}/>
                            {:else if p.manualReason === CARD_REFUND_RETURN_STUCK}
                                <p data-testid="pieces-return-stuck">{$_('withdrawals.sources.returnStuckAdmin', {locale: $lang})}</p>
                            {:else}
                                <p>{$_('withdrawals.pieces.rmi.admin', {locale: $lang, values: {reason: reasonText}})}</p>
                            {/if}
                        </Alert.Description>
                    </Alert.Root>
                {/if}
            </div>

            <div class="order-3 min-w-0">
                <PiecesAdmin {withdrawal} {currentUserId} {onRefreshLive} {refreshingLive} {stalled} on:updated={(e) => (withdrawal = e.detail)}/>
            </div>

            {#if owner}
                <Card.Root class="order-5 {CARD}" data-testid="admin-activity-card">
                    <Card.Header class="pb-3">
                        <h3 class={H3}>{$_('withdrawals.admin.activity', {locale: $lang})}</h3>
                    </Card.Header>
                    <Card.Content>
                        <AdminActivity withdrawalId={p.id} {version} requester={{id: withdrawal.user.id, username: withdrawal.user.username ?? null}} requestedAt={p.createAt}/>
                    </Card.Content>
                </Card.Root>
            {/if}
        </div>
    </div>
</div>
