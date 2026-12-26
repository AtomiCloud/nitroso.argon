<script lang="ts">
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    /**
     * One leg in the admin view: where the money goes, its amount, a status chip and the gateway (Airwallex) status.
     * The same facts LegCard shows an admin (legView(admin)), laid out as a compact row; nothing is decided here.
     */
    import {Badge} from "$lib/components/ui/badge";
    import {buttonVariants} from "$lib/components/ui/button";
    import {Landmark, CreditCard} from "lucide-svelte";
    import type {WithdrawalLegRes, WithdrawalRes} from "$lib/api/core/data-contracts";
    import {_} from "svelte-i18n";
    import {keepLink} from "$lib/keep-link";
    import {lang, formatMoney, formatEventDate, formatEventDateTime} from "$lib/i18n";
    import {PAYOUT_STAGE_BADGE, PAYOUT_STAGE_I18N} from "../payout";
    import {legBeneficiary, legReceiptUrl, legView} from "./legs";
    import {CARD_UNKNOWN_KEY} from "./badges";
    import {legTone, type Tone} from "./admin-panel";
    import {LINE_AMOUNT} from "../../Wallets/money-type";
    import LegSources from "./LegSources.svelte";
    import HandPaidLine from "./HandPaidLine.svelte";
    import {readablePhone} from "./where-money";
    import {isHeldStale} from "./pay-by-hand";
    import AirwallexTransferLink from "../AirwallexTransferLink.svelte";

    import WaitingStatus from "../WaitingStatus.svelte";
    import {createWaitingObserver} from "../waiting";
    import {createWaitingClock} from "../waiting-clock";
    const clock = createWaitingClock();
    const now = clock.now;
    $: clock.active(['Processing', 'RequireManualIntervention'].includes(withdrawal.principal.status.status ?? ''));
    const observe = createWaitingObserver(clock.observations);
    $: wait = observe({...withdrawal, legs: [leg]}, $now)[0] ?? null;

    export let withdrawal: WithdrawalRes;
    export let leg: WithdrawalLegRes;

    $: v = legView(leg, {admin: true});
    $: receipt = legReceiptUrl(withdrawal, leg);
    $: beneficiary = legBeneficiary(leg);
    $: tone = legTone(leg.status);
    // the dashed box only when there is more to say than the gateway status already shown under the title
    $: hasDiagnostics = v.diagnostics != null && !!(v.diagnostics.transferId || v.diagnostics.acquirerReferenceNumber || v.diagnostics.lastError || v.diagnostics.refundLastError);
    // what the gateway says right now: the PayNow transfer AND the card refund (a card leg switched to PayNow has both)
    $: gateways = [v.diagnostics?.gatewayStatus, v.diagnostics?.refundGatewayStatus].filter((g): g is string => !!g);
    const REFUND_STAGE = {
        requested: 'withdrawals.refunds.progress.stepRequested',
        accepted: 'withdrawals.refunds.progress.stepAccepted',
        settled: 'withdrawals.refunds.progress.stepSettled',
        failed: 'withdrawals.refunds.status.Failed',
    } as const;
    const CHIP: Record<Tone, string> = {
        ok: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
        info: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
        warn: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
        bad: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
        mut: 'bg-muted text-muted-foreground',
    };
</script>

<div class="flex flex-col gap-3 rounded-2xl border bg-card p-3.5 text-card-foreground" data-testid="leg-{leg.id}">
    <div class="flex items-start gap-3">
        <span class="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl {v.rail === 'Card' ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300' : 'bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300'}" aria-hidden="true">
            {#if v.rail === 'Card'}<CreditCard class="h-5 w-5"/>{:else}<Landmark class="h-5 w-5"/>{/if}
        </span>
        <div class="min-w-0 flex-1">
            <div class="flex items-start justify-between gap-3">
                <div class="min-w-0">
                    <div class="break-words font-semibold leading-snug">
                        {#if v.rail === 'Card'}
                            {$_('withdrawals.pieces.leg.cardTitle', {locale: $lang, values: {card: v.cardLabel || $_(CARD_UNKNOWN_KEY, {locale: $lang})}})}
                        {:else}
                            {$_('withdrawals.pieces.leg.payNowTitle', {locale: $lang})}{#if beneficiary}{' · '}{readablePhone(beneficiary.phone)}{/if}
                        {/if}
                    </div>
                    {#if v.rail === 'Card'}
                        <div class="text-sm text-muted-foreground">{$_('withdrawals.pieces.leg.cardNote', {locale: $lang})}</div>
                    {:else if beneficiary}
                        <div class="break-words text-sm text-muted-foreground">{beneficiary.fullName}</div>
                    {/if}
                </div>
                <div class="flex shrink-0 flex-col items-end gap-1.5">
                    <span class={v.absorbedByFee ? 'text-sm font-semibold' : LINE_AMOUNT}>{v.absorbedByFee ? $_('withdrawals.pieces.quote.absorbed', {locale: $lang}) : formatMoney(v.net, $lang)}</span>
                    <span class="rounded-full px-2.5 py-1 text-xs font-semibold {CHIP[tone]}" data-testid="leg-chip" data-tone={tone}>{$_(v.statusKey, {locale: $lang})}</span>
                </div>
            </div>
            {#each gateways as g}
                <div class="mt-1 text-xs text-muted-foreground">{$_('withdrawals.payout.gatewayStatus', {locale: $lang})} <span class="font-mono">{g}</span></div>
            {/each}
        </div>
    </div>

    {#if v.returnedToWallet}
        <p class="text-sm font-medium text-destructive" data-testid="leg-returned">{$_('withdrawals.sources.returnedAdmin', {locale: $lang})}</p>
    {/if}
    {#if v.absorbedByFee}
        <p data-testid="leg-absorbed" class="text-sm text-muted-foreground">{$_('withdrawals.pieces.leg.absorbed', {locale: $lang})}</p>
    {/if}
    <div class="grid grid-cols-3 gap-2 text-sm tabular-nums">
        <div class="min-w-0"><div class="text-xs text-muted-foreground">{$_('withdrawals.pieces.leg.gross', {locale: $lang})}</div>{formatMoney(v.gross, $lang)}</div>
        <div class="min-w-0"><div class="text-xs text-muted-foreground">{$_('withdrawals.pieces.quote.fee', {locale: $lang})}</div>{formatMoney(v.fee, $lang)}</div>
        <div class="min-w-0 font-semibold"><div class="text-xs font-normal text-muted-foreground">{$_('withdrawals.pieces.leg.net', {locale: $lang})}</div>{formatMoney(v.net, $lang)}</div>
    </div>
    {#if v.refund}
        <div class="flex flex-wrap items-center gap-2 text-sm" data-testid="leg-refund">
            <span>{$_('withdrawals.pieces.leg.refundStatus', {locale: $lang})}</span>
            <Badge variant="outline">{$_(REFUND_STAGE[v.refund.stage], {locale: $lang})}</Badge>
        </div>
    {/if}
    {#if wait}<WaitingStatus {wait} admin prompt={false}/>{/if}
    {#if v.payout && v.payout !== 'none'}
        <div class="flex flex-wrap items-center gap-2 text-sm" data-testid="leg-payout">
            <span>{$_('withdrawals.payout.label', {locale: $lang})}</span>
            <Badge class={PAYOUT_STAGE_BADGE[v.payout]}>{$_(PAYOUT_STAGE_I18N[v.payout], {locale: $lang})}</Badge>
        </div>
    {/if}
    {#if leg.railChanged === true}
        <p class="text-xs text-destructive" data-testid="leg-rail-changed">{$_('withdrawals.pieces.leg.railChanged', {locale: $lang, values: {reason: $_(`withdrawals.pieces.reason.${leg.railChangedReason ?? 'unknown'}`, {locale: $lang})}})}</p>
    {/if}
    {#if v.handPaid}
        <HandPaidLine via={v.handPaidVia} by={v.handPaidBy} at={v.completedAt}/>
    {:else if v.handHeld}
        <HandPaidLine held via="held" by={v.handHeldBy} at={v.handHeldAt} stale={isHeldStale(leg, new Date())}/>
    {/if}
    {#if v.completedAt}
        <p class="text-xs text-muted-foreground"><EventTime value={v.completedAt} reserve={reserveEventTime($_('withdrawals.pieces.leg.completedAt', {locale: $lang, values: {at: formatEventDateTime(v.completedAt, $lang, null)}}))}>{$_('withdrawals.pieces.leg.completedAt', {locale: $lang, values: {at: formatEventDateTime(v.completedAt, $lang, $viewerTz)}})}</EventTime></p>
    {/if}
    {#if receipt}
        <a href={receipt} use:keepLink target="_blank" rel="noopener noreferrer" class="min-h-[44px] w-full lg:max-w-64 {buttonVariants({ variant: 'outline' })}" data-testid="leg-receipt">
            {$_('withdrawals.payout.downloadReceipt', {locale: $lang})}
        </a>
    {/if}
    <!-- where the money comes from: always on screen, never behind a fold -->
    <div class="flex flex-col gap-1" data-testid="leg-source">
        <div class="text-xs font-medium text-foreground">{$_(v.rail === "Card" ? "withdrawals.admin.comesFromCard" : "withdrawals.admin.comesFromPayNow", {locale: $lang})}</div>
        <LegSources slices={v.slices} paymentRef={v.rail === "Card" ? (leg.paymentRef ?? null) : null}/>
    </div>
    {#if hasDiagnostics}
        <div class="flex flex-col gap-0.5 rounded-lg border border-dashed p-2 text-xs" data-testid="leg-diagnostics">
            <div class="font-medium">{$_('withdrawals.pieces.leg.diagnostics', {locale: $lang})}</div>
            {#if v.diagnostics.transferId}<div class="break-all">{$_('withdrawals.payout.transferId', {locale: $lang})} <span class="font-mono">{v.diagnostics.transferId}</span>
                <AirwallexTransferLink withdrawalId={withdrawal.principal.id} admin={v.rail === "PayNow"}/></div>{/if}
            {#if v.diagnostics.acquirerReferenceNumber}<div class="break-all">{$_('withdrawals.pieces.leg.arn', {locale: $lang})} <span class="font-mono">{v.diagnostics.acquirerReferenceNumber}</span></div>{/if}
            {#if v.diagnostics.lastError}<div class="break-words text-destructive">{$_('withdrawals.payout.lastError', {locale: $lang, values: {message: v.diagnostics.lastError}})}</div>{/if}
            {#if v.diagnostics.refundLastError}<div class="break-words text-destructive">{$_('withdrawals.payout.lastError', {locale: $lang, values: {message: v.diagnostics.refundLastError}})}</div>{/if}
        </div>
    {/if}
    <slot/>
</div>
