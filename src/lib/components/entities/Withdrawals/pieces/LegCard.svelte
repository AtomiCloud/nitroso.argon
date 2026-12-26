<script lang="ts">
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    /** One leg of a Pieces withdrawal: where the money goes and how far along it is. */
    //@ts-ignore
    import * as Card from "$lib/components/ui/card";
    import {Badge} from "$lib/components/ui/badge";
    import {buttonVariants} from "$lib/components/ui/button";
    import {CreditCard, Smartphone} from "lucide-svelte";
    import type {WithdrawalLegRes, WithdrawalRes} from "$lib/api/core/data-contracts";
    import {_} from "svelte-i18n";
    import {keepLink} from "$lib/keep-link";
    import {lang, formatMoney, formatEventDate, formatEventDateTime} from "$lib/i18n";
    import {PAYOUT_STAGE_BADGE, PAYOUT_STAGE_I18N} from "../payout";
    import {legReceiptUrl, legView} from "./legs";
    import {CARD_UNKNOWN_KEY} from "./badges";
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
    export let admin = false;

    $: v = legView(leg, {admin});
    $: receipt = legReceiptUrl(withdrawal, leg);
    const REFUND_STAGE = {
        requested: 'withdrawals.refunds.progress.stepRequested',
        accepted: 'withdrawals.refunds.progress.stepAccepted',
        settled: 'withdrawals.refunds.progress.stepSettled',
        failed: 'withdrawals.refunds.status.Failed',
    } as const;
</script>

<Card.Root data-testid="leg-{leg.id}">
    <Card.Header>
        <div class="flex flex-wrap items-center justify-between gap-2">
            <Card.Title class="flex items-center gap-2 text-lg">
                {#if v.rail === 'Card'}
                    <CreditCard class="h-4 w-4"/>
                    {$_('withdrawals.pieces.leg.cardTitle', {locale: $lang, values: {card: v.cardLabel || $_(CARD_UNKNOWN_KEY, {locale: $lang})}})}
                {:else}
                    <Smartphone class="h-4 w-4"/>
                    {$_('withdrawals.pieces.leg.payNowTitle', {locale: $lang})}
                {/if}
            </Card.Title>
            <Badge variant="outline">{$_(v.statusKey, {locale: $lang})}</Badge>
        </div>
        {#if v.rail === 'Card'}
            <Card.Description>{$_('withdrawals.pieces.leg.cardNote', {locale: $lang})}</Card.Description>
        {/if}
    </Card.Header>
    <Card.Content class="flex flex-col gap-2 text-sm">
        {#if v.returnedToWallet}
            <p class="text-destructive font-medium" data-testid="leg-returned">
                {$_(admin ? 'withdrawals.sources.returnedAdmin' : 'withdrawals.sources.returnedCustomer', {locale: $lang})}
            </p>
        {/if}
        {#if v.absorbedByFee}
            <p data-testid="leg-absorbed" class="text-muted-foreground">{$_('withdrawals.pieces.leg.absorbed', {locale: $lang})}</p>
        {/if}
        <div class="grid grid-cols-3 gap-2 tabular-nums">
            <div><div class="text-xs text-muted-foreground">{$_('withdrawals.pieces.leg.gross', {locale: $lang})}</div>{formatMoney(v.gross, $lang)}</div>
            <div><div class="text-xs text-muted-foreground">{$_('withdrawals.pieces.quote.fee', {locale: $lang})}</div>{formatMoney(v.fee, $lang)}</div>
            <div class="font-semibold text-foreground"><div class="text-xs font-normal text-muted-foreground">{$_('withdrawals.pieces.leg.net', {locale: $lang})}</div>{formatMoney(v.net, $lang)}</div>
        </div>
        {#if v.refund}
            <div class="flex flex-wrap items-center gap-2" data-testid="leg-refund">
                <span>{$_('withdrawals.pieces.leg.refundStatus', {locale: $lang})}</span>
                <Badge variant="outline">{$_(REFUND_STAGE[v.refund.stage], {locale: $lang})}</Badge>
            </div>
        {/if}
        {#if wait}<WaitingStatus {wait} {admin} prompt={!admin}/>{/if}
    {#if v.payout && v.payout !== 'none'}
            <div class="flex flex-wrap items-center gap-2" data-testid="leg-payout">
                <span>{$_('withdrawals.payout.label', {locale: $lang})}</span>
                <Badge class={PAYOUT_STAGE_BADGE[v.payout]}>{$_(PAYOUT_STAGE_I18N[v.payout], {locale: $lang})}</Badge>
            </div>
        {/if}
        {#if admin && leg.railChanged === true}
            <p class="text-xs text-destructive" data-testid="leg-rail-changed">{$_('withdrawals.pieces.leg.railChanged', {locale: $lang, values: {reason: $_(`withdrawals.pieces.reason.${leg.railChangedReason ?? 'unknown'}`, {locale: $lang})}})}</p>
        {/if}
        {#if v.completedAt}
            <p class="text-xs text-muted-foreground"><EventTime value={v.completedAt} reserve={reserveEventTime($_('withdrawals.pieces.leg.completedAt', {locale: $lang, values: {at: formatEventDateTime(v.completedAt, $lang, null)}}))}>{$_('withdrawals.pieces.leg.completedAt', {locale: $lang, values: {at: formatEventDateTime(v.completedAt, $lang, $viewerTz)}})}</EventTime></p>
        {/if}
        {#if receipt}
            <a href={receipt} use:keepLink target="_blank" rel="noopener noreferrer" class="w-full lg:max-w-64 {buttonVariants({ variant: 'outline' })}" data-testid="leg-receipt">
                {$_('withdrawals.payout.downloadReceipt', {locale: $lang})}
            </a>
        {/if}
        {#if v.slices.length > 0}
            <details class="text-xs text-muted-foreground">
                <summary class="cursor-pointer">{$_('withdrawals.pieces.leg.slices', {locale: $lang})}</summary>
                <ul class="mt-1 flex flex-col gap-0.5">
                    {#each v.slices as s}
                        <li>{formatMoney(s.amount, $lang)} · {$_(`withdrawals.pieces.source.${s.source}`, {locale: $lang, default: s.source})} · <EventTime value={s.pieceCreatedAt} reserve={formatEventDate(s.pieceCreatedAt, $lang, null)}>{formatEventDate(s.pieceCreatedAt, $lang, $viewerTz)}</EventTime></li>
                    {/each}
                </ul>
            </details>
        {/if}
        {#if v.diagnostics}
            <div class="rounded border border-dashed p-2 text-xs flex flex-col gap-0.5" data-testid="leg-diagnostics">
                <div class="font-medium">{$_('withdrawals.pieces.leg.diagnostics', {locale: $lang})}</div>
                {#if v.diagnostics.gatewayStatus}<div>{$_('withdrawals.payout.gatewayStatus', {locale: $lang})} <span class="font-mono">{v.diagnostics.gatewayStatus}</span></div>{/if}
                {#if v.diagnostics.transferId}<div>{$_('withdrawals.payout.transferId', {locale: $lang})} <span class="font-mono">{v.diagnostics.transferId}</span>
                    <AirwallexTransferLink withdrawalId={withdrawal.principal.id} admin={admin && v.rail === "PayNow"}/></div>{/if}
                {#if v.diagnostics.refundGatewayStatus}<div>{$_('withdrawals.payout.gatewayStatus', {locale: $lang})} <span class="font-mono">{v.diagnostics.refundGatewayStatus}</span></div>{/if}
                {#if v.diagnostics.acquirerReferenceNumber}<div>{$_('withdrawals.pieces.leg.arn', {locale: $lang})} <span class="font-mono">{v.diagnostics.acquirerReferenceNumber}</span></div>{/if}
                {#if v.diagnostics.lastError}<div class="break-words text-destructive">{$_('withdrawals.payout.lastError', {locale: $lang, values: {message: v.diagnostics.lastError}})}</div>{/if}
                {#if v.diagnostics.refundLastError}<div class="break-words text-destructive">{$_('withdrawals.payout.lastError', {locale: $lang, values: {message: v.diagnostics.refundLastError}})}</div>{/if}
            </div>
        {/if}
        <slot/>
    </Card.Content>
</Card.Root>
