<script lang="ts">
    /**
     * "Where the money went" for a withdrawal.approve audit row. zinc's audit details hold the legs (rail, gross,
     * net) and the fee but NOT the card or the payee (the payee is stored only as a hash), so the cards and the
     * PayNow name/phone are read from the withdrawal itself as it is now and the row says so. A Pieces approve
     * lists its legs from the event; an old-style approve (no legs in the event) lists what the withdrawal shows.
     */
    import {onMount} from "svelte";
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatEventDate} from "$lib/i18n";
    import {viewerTz} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    import {api} from "../../store";
    import {LucideLoader} from "lucide-svelte";
    import type {AdminAuditEventRes, WithdrawalLegRes, WithdrawalRes} from "$lib/api/core/data-contracts";
    import {cardBrand, cardLabel, CARD_UNKNOWN_KEY} from "$lib/components/entities/Withdrawals/pieces/badges";
    import {readablePhone} from "$lib/components/entities/Withdrawals/pieces/where-money";
    import {detailMoney, parseApproveLegs, parseLegDetail} from "./audit";
    import {lookupWithdrawal} from "./withdrawal-lookup";

    export let event: AdminAuditEventRes;

    $: legs = parseApproveLegs(event.details);
    // newer zinc also writes the card brand, the top-up date and the exact fee per leg (never the last4 or a payee)
    $: legDetail = parseLegDetail(event.details);
    $: fee = event.fee ?? null;
    $: gross = detailMoney(event.details?.sendingGross);
    $: net = detailMoney(event.details?.sendingNet);

    let loading = true;
    let withdrawal: WithdrawalRes | null = null;
    onMount(async () => {
        const id = event.withdrawalId;
        if (!id) { loading = false; return; }
        withdrawal = await lookupWithdrawal(id, async wid => {
            const res = await $api.vWithdrawalDetail2(wid, "1.0", undefined, {cache: 'no-store'});
            return res.ok && res.data?.principal ? res.data : null;
        });
        loading = false;
    });

    const legOf = (w: WithdrawalRes | null, id: string): WithdrawalLegRes | null => (w?.legs ?? []).find(l => l.id === id) ?? null;
    $: record = withdrawal?.principal.record ?? null;
    $: legacyPayNow = !legs && record != null && record.method !== 'CardRefund' && record.method !== 'Pieces';
    $: legacyCard = !legs && record?.method === 'CardRefund';
</script>

{#if legs || event.withdrawalId}
    <section class="rounded-md border bg-muted/40 px-3 py-2 text-sm flex flex-col gap-2" data-testid="approve-sent">
        <h3 class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{$_('audit.sent.title', {locale: $lang})}</h3>
        {#if legs}
            <ul class="flex flex-col gap-2">
                {#each legs as l (l.legId)}
                    {@const leg = legOf(withdrawal, l.legId)}
                    {@const d = legDetail?.get(l.legNo) ?? null}
                    <li class="flex flex-col gap-0.5" data-testid="approve-sent-leg">
                        <div class="flex items-start justify-between gap-3">
                            <span class="min-w-0 break-words font-medium">
                                {#if l.rail === 'Card'}
                                    {#if leg}
                                        {$_('withdrawals.pieces.leg.cardTitle', {locale: $lang, values: {card: cardLabel(leg.card) || $_(CARD_UNKNOWN_KEY, {locale: $lang})}})}
                                    {:else if d?.cardBrand}
                                        {$_('withdrawals.pieces.leg.cardTitle', {locale: $lang, values: {card: cardBrand({brand: d.cardBrand, last4: ''}) || $_(CARD_UNKNOWN_KEY, {locale: $lang})}})}
                                    {:else}
                                        #{l.legNo} · {$_('withdrawals.pieces.source.Card', {locale: $lang})}
                                    {/if}
                                {:else}
                                    {#if leg?.payNow?.fullName}
                                        {$_('audit.sent.payNowTo', {locale: $lang, values: {name: leg.payNow.fullName, phone: readablePhone(leg.payNow.phone)}})}
                                    {:else}
                                        #{l.legNo} · {$_('withdrawals.pieces.leg.payNowTitle', {locale: $lang})}
                                    {/if}
                                {/if}
                            </span>
                            <span class="shrink-0 font-semibold tabular-nums">{formatMoney(l.net, $lang)}</span>
                        </div>
                        <div class="text-xs text-muted-foreground tabular-nums">
                            {$_('audit.sent.amount', {locale: $lang})} {formatMoney(l.gross, $lang)} · {$_('audit.sent.fee', {locale: $lang})} −{formatMoney(d?.fee ?? Math.round((l.gross - l.net) * 100) / 100, $lang)} · {$_('audit.sent.net', {locale: $lang})} {formatMoney(l.net, $lang)}
                        </div>
                        {#if d?.topUpAt}
                            <div class="text-xs text-muted-foreground" data-testid="approve-sent-topup">
                                {l.rail === 'Card' ? $_('withdrawals.admin.topUp', {locale: $lang}) : $_('withdrawals.pieces.source.PayNow', {locale: $lang})}
                                <EventTime value={d.topUpAt} reserve={formatEventDate(d.topUpAt, $lang, null)}>{formatEventDate(d.topUpAt, $lang, $viewerTz)}</EventTime>
                            </div>
                        {/if}
                    </li>
                {/each}
            </ul>
            {#if gross != null && net != null}
                <dl class="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-xs tabular-nums border-t pt-2" data-testid="approve-sent-totals">
                    <dt class="text-muted-foreground">{$_('audit.sent.amount', {locale: $lang})}</dt><dd class="text-right">{formatMoney(gross, $lang)}</dd>
                    <dt class="text-muted-foreground">{$_('audit.sent.fee', {locale: $lang})}</dt><dd class="text-right">−{formatMoney(fee ?? Math.round((gross - net) * 100) / 100, $lang)}</dd>
                    <dt class="font-semibold">{$_('audit.sent.total', {locale: $lang})}</dt><dd class="text-right font-semibold">{formatMoney(net, $lang)}</dd>
                </dl>
            {/if}
        {:else if legacyPayNow && record}
            <div class="flex flex-col gap-0.5" data-testid="approve-sent-paynow">
                <span class="break-words font-medium">{$_('audit.sent.payNowTo', {locale: $lang, values: {name: withdrawal?.principal.payeeName ?? '', phone: readablePhone(record.payNowNumber)}})}</span>
                <span class="text-xs text-muted-foreground tabular-nums">
                    {$_('audit.sent.amount', {locale: $lang})} {formatMoney(record.amount, $lang)}{#if fee != null}{' · '}{$_('audit.sent.fee', {locale: $lang})} −{formatMoney(fee, $lang)} · {$_('audit.sent.net', {locale: $lang})} {formatMoney(Math.round((record.amount - fee) * 100) / 100, $lang)}{/if}
                </span>
            </div>
        {:else if legacyCard && record}
            <div class="flex flex-col gap-1" data-testid="approve-sent-card">
                <span>{$_('audit.sent.cardLegacy', {locale: $lang})}</span>
                <span class="text-xs text-muted-foreground tabular-nums">
                    {$_('audit.sent.amount', {locale: $lang})} {formatMoney(record.amount, $lang)}{#if fee != null}{' · '}{$_('audit.sent.fee', {locale: $lang})} −{formatMoney(fee, $lang)} · {$_('audit.sent.net', {locale: $lang})} {formatMoney(Math.round((record.amount - fee) * 100) / 100, $lang)}{/if}
                </span>
                {#each withdrawal?.refunds ?? [] as r}
                    <span class="text-xs tabular-nums" data-testid="approve-sent-refund">{$_('audit.sent.refund', {locale: $lang, values: {amount: formatMoney(r.amount, $lang), status: $_(`withdrawals.refunds.status.${r.status}`, {locale: $lang, default: r.status})}})}</span>
                {/each}
            </div>
        {/if}
        {#if loading}
            <span class="flex items-center gap-2 text-xs text-muted-foreground"><LucideLoader class="h-3 w-3 animate-spin"/>{$_('audit.sent.loading', {locale: $lang})}</span>
        {:else if !withdrawal}
            <span class="text-xs text-muted-foreground" data-testid="approve-sent-unavailable">{$_('audit.sent.unavailable', {locale: $lang})}</span>
        {/if}
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            {#if event.withdrawalId}<a class="underline underline-offset-2 hover:text-foreground text-muted-foreground" href="/withdrawals/{event.withdrawalId}">{$_('audit.sent.open', {locale: $lang})} →</a>{/if}
        </div>
        <p class="text-xs text-muted-foreground">{$_('audit.sent.note', {locale: $lang})}</p>
    </section>
{/if}
