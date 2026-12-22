<script lang="ts">
    /**
     * Top up sheet (wallet redesign, option B). Only the UI around the payment
     * changed: the button runs the SAME payment-intent call and the SAME
     * Airwallex hosted-checkout redirect (and return URLs) as the old
     * /wallets/deposit page. No card is ever saved or picked here: the hosted
     * page offers the methods whose advertised minimum the amount meets.
     * The HPP methods parameter is browser-controlled, not a server guarantee.
     */
    import {createEventDispatcher, onMount} from "svelte";
    import {page} from "$app/stores";
    import Airwallex from 'airwallex-payment-elements';
    import {LucideLoader} from "lucide-svelte";
    import {toast} from "svelte-sonner";
    import {_} from "svelte-i18n";
    import {Button} from "$lib/components/ui/button";
    import BottomSheet from "$lib/components/core/BottomSheet.svelte";
    import InfoTip from "$lib/components/core/InfoTip.svelte";
    import {applyLimits, applyRefusal} from "$lib/api/service-status";
    import {describeProblem, problemCode} from "$lib/components/entities/Withdrawals/pieces/problem";
    import {toResult} from "$lib/utility";
    import {describeFee, isZeroFee, loadFee} from "$lib/api/fee";
    import type {FeeRes} from "$lib/api/core/data-contracts";
    import {lang} from "$lib/i18n";
    import {api} from "../../../../store";
    import {config} from "../../../../config/client";
    import AmountKeypad from "./keypad/AmountKeypad.svelte";
    import {TOPUP_MAX, TOPUP_MIN, checkAmount, formatSgd, resolveTopUpMin, textToCents, topUpChips} from "./keypad/amount";

    export let open = false;

    const dispatch = createEventDispatcher<{ close: void }>();

    let value = "";
    let submitting = false;

    // Same fee lookups as the old deposit page: never hardcoded, a failed or
    // zero fee falls back to "no fee" / the generic withdrawal line.
    let depositFee: FeeRes | null = null;
    let withdrawFee: FeeRes | null = null;
    let feesLoaded = false;

    onMount(() => {
        Airwallex.loadAirwallex({
            env: 'prod'
        })
    })

    // The top-up minimum in effect (zinc Payment:MinDepositAmount via GET Payment/limits):
    // S$5 on production, lower on staging. Until it is read, or if the read fails (an older
    // zinc has no such endpoint), the S$5 default applies; zinc re-checks every top-up anyway.
    let minimum = TOPUP_MIN;
    let cardMinimum = TOPUP_MIN;
    let payNowMinimum = TOPUP_MIN;

    async function loadMinimum() {
        await toResult(() => $api.vPaymentLimitsList("1.0"), "limits").match({
            ok: l => {
                // wind-down kill switch: a closed top-up closes the sheet (WalletHome unmounts it)
                applyLimits(l);
                const hardMinimum = resolveTopUpMin(l?.minDepositAmount);
                // An older zinc can advertise S$1 without a card-specific field.
                // Keep cards at least S$5 until it supplies an explicit minimum.
                cardMinimum = Math.max(hardMinimum, resolveTopUpMin(l?.minDepositAmountCard));
                payNowMinimum = Math.max(hardMinimum, resolveTopUpMin(l?.minDepositAmountPayNow ?? hardMinimum));
                minimum = Math.min(cardMinimum, payNowMinimum);
            },
            err: e => { console.warn("top-up limits unavailable, using the default minimum", e); },
        });
    }

    async function loadFees() {
        feesLoaded = true;
        const errorMessage = $_('wallets.deposit.feeLoadFailed', { locale: $lang });
        [depositFee, withdrawFee] = await Promise.all([
            loadFee($api, "Deposit", errorMessage),
            loadFee($api, "Withdrawal", errorMessage),
            loadMinimum(),
        ]);
    }

    // every opening starts from an empty amount; fees are read once, on first open
    let wasOpen = false;
    $: if (open !== wasOpen) {
        wasOpen = open;
        if (open) {
            value = "";
            // browser only: a server render never calls the fee API
            if (!feesLoaded && typeof window !== "undefined") void loadFees();
        }
    }

    $: depDesc = depositFee != null && !isZeroFee(depositFee) ? describeFee(depositFee, $_, $lang) : null;
    $: wdDesc = withdrawFee != null && !isZeroFee(withdrawFee) ? describeFee(withdrawFee, $_, $lang) : null;
    $: showWithdrawLine = !isZeroFee(withdrawFee);
    // "No fee" is a promise: only once the deposit fee is KNOWN to be zero (not while loading, not if it failed)
    $: depositFeeIsZero = depositFee != null && isZeroFee(depositFee);

    $: cents = textToCents(value);
    $: check = checkAmount(cents, {min: minimum, max: TOPUP_MAX});
    $: amountText = formatSgd((cents ?? 0) / 100, $lang);
    $: cardAllowed = cents != null && cents >= Math.round(cardMinimum * 100);
    $: payNowAllowed = cents != null && cents >= Math.round(payNowMinimum * 100);
    $: chips = topUpChips(minimum).map(d => ({
        label: formatSgd(d, $lang, {whole: true}),
        cents: d * 100,
        testid: `topup-chip-${d}`,
    }));

    function close() {
        if (submitting) return;
        dispatch('close');
    }

    async function submit() {
        if (check !== 'ok' || cents == null || submitting) return;
        submitting = true;
        const amount = cents / 100;
        const wId = $page.data.user?.wallet?.id;
        const uId = $page.data.user?.principal?.id;
        await toResult(() => $api.vPaymentCreate(wId, "1.0", {
            amount,
            currency: "SGD",
        }, {
            userId: uId,
        }), $_('wallets.deposit.initError', { locale: $lang }))
            .match({
                err: e => {
                    submitting = false;
                    applyRefusal(problemCode(e));
                    console.error(e);
                    toast.error(describeProblem(e, (k, v) => $_(k, { locale: $lang, values: v }), $_('wallets.deposit.initError', { locale: $lang })));
                },
                ok: o => {
                    Airwallex.redirectToCheckout({
                        env: 'prod',
                        intent_id: o.externalReference,
                        client_secret: o.secret,
                        currency: "SGD",
                        // Leave the merchant's enabled methods and ordering alone
                        // whenever the amount meets both advertised minimums.
                        ...(cardAllowed && payNowAllowed ? {} : {
                            methods: [
                                ...(cardAllowed ? ['card', 'googlepay', 'applepay'] as const : []),
                                ...(payNowAllowed ? ['pay_now'] as const : []),
                            ],
                        }),
                        successUrl: `${config.baseUrl}/wallets/deposit/success`,
                        failUrl: `${config.baseUrl}/wallets/deposit/failed?paymentId=${encodeURIComponent(o.id)}`,
                        cancelUrl: `${config.baseUrl}/wallets/deposit/cancel`,
                    })
                    // stay "submitting" while the browser leaves for the hosted page: a second tap must not make a second payment intent
                }
            });
    }

    function onKeydown(e: KeyboardEvent) {
        if (open && e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
            e.preventDefault();
            void submit();
        }
    }
</script>

<svelte:window on:keydown={onKeydown}/>

<BottomSheet {open} title={$_('wallets.topup.title', { locale: $lang })} testid="topup-sheet" on:close={close}>
    <AmountKeypad bind:value {chips} active={open} disabled={submitting}
                  label={$_('wallets.topup.amountLabel', { locale: $lang })}>
        <p slot="hint" class="min-h-5 text-center text-sm {check === 'below_min' || check === 'above_max' ? 'text-destructive' : 'text-muted-foreground'}"
           data-testid="topup-hint" aria-live="polite">
            {#if check === 'below_min'}
                {$_('wallets.topup.min', { locale: $lang, values: { amount: formatSgd(minimum, $lang) } })}
            {:else if check === 'above_max'}
                {$_('wallets.topup.max', { locale: $lang, values: { amount: formatSgd(TOPUP_MAX, $lang) } })}
            {:else if depDesc != null}
                {$_('wallets.deposit.feeNoticeDeposit', { locale: $lang, values: { desc: depDesc } })}
            {:else if check === 'ok' && depositFeeIsZero}
                {$_('wallets.topup.noFee', { locale: $lang, values: { amount: amountText } })}
            {:else}
                {$_('wallets.topup.minHint', { locale: $lang, values: { amount: formatSgd(minimum, $lang) } })}
            {/if}
        </p>
    </AmountKeypad>

    <Button class="h-14 w-full rounded-2xl text-base font-semibold [@media(max-height:640px)]:h-12"
            disabled={check !== 'ok' || submitting}
            data-testid="topup-submit"
            on:click={submit}>
        {#if submitting}
            <LucideLoader class="mr-2 h-4 w-4 animate-spin" aria-hidden="true"/>
        {/if}
        {#if check === 'ok'}
            {$_('wallets.topup.button', { locale: $lang, values: { amount: amountText } })}
        {:else}
            {$_('wallets.topup.buttonEmpty', { locale: $lang })}
        {/if}
    </Button>

    <div class="flex flex-col items-center gap-1 text-center text-xs text-muted-foreground">
        <p data-testid="topup-pay-with" aria-live="polite">
            {#if check === 'ok' && !cardAllowed}
                {$_('wallets.topup.payNowOnly', { locale: $lang })}
            {:else if check === 'ok' && !payNowAllowed}
                {$_('wallets.topup.cardsOnly', { locale: $lang })}
            {:else}
                {$_('wallets.topup.payWith', { locale: $lang })}
            {/if}
        </p>
        {#if cardMinimum > payNowMinimum}
            <p data-testid="topup-method-minimums">
                {$_('wallets.topup.cardMinimum', { locale: $lang, values: { amount: formatSgd(cardMinimum, $lang) } })}
            </p>
        {:else if payNowMinimum > cardMinimum}
            <p data-testid="topup-method-minimums">
                {$_('wallets.topup.payNowMinimum', { locale: $lang, values: { amount: formatSgd(payNowMinimum, $lang) } })}
            </p>
        {/if}
        {#if showWithdrawLine}
            <p class="flex items-center gap-1">
                {#if wdDesc != null && depDesc != null}
                    {$_('wallets.deposit.feeNoticeWithdrawAlso', { locale: $lang, values: { desc: wdDesc } })}
                {:else if wdDesc != null}
                    {$_('wallets.deposit.feeNoticeWithdraw', { locale: $lang, values: { desc: wdDesc } })}
                {:else}
                    {$_('wallets.deposit.feeNoticeWithdrawGeneric', { locale: $lang })}
                {/if}
                <InfoTip label={wdDesc != null
                    ? $_('wallets.deposit.feeTooltip', { locale: $lang, values: { desc: wdDesc } })
                    : $_('wallets.deposit.feeTooltipGeneric', { locale: $lang })}>
                    {#if wdDesc != null}
                        {$_('wallets.deposit.feeTooltip', { locale: $lang, values: { desc: wdDesc } })}
                    {:else}
                        {$_('wallets.deposit.feeTooltipGeneric', { locale: $lang })}
                    {/if}
                </InfoTip>
            </p>
        {/if}
    </div>
</BottomSheet>
