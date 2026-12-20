<script lang="ts">
    /**
     * Wallet home header: big balance, Usable vs Held, and the Top up /
     * Withdraw buttons. Balance = usable + held for withdrawals + held for
     * bookings, so the parts shown always add up to the big number. Full width of its column: on a wide screen
     * (lg+) the balance sits left and the buttons right, clear of the mascot; on a phone they stack.
     */
    import {createEventDispatcher} from "svelte";
    import {ArrowUpToLine, Plus} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import type {WalletPrincipalRes} from "$lib/api/core/data-contracts";
    import {lang, formatNumber} from "$lib/i18n";
    import {formatSgd} from "./keypad/amount";
    import mascot from "$lib/assets/wallet-mascot-160.png";
    import {walletTotals} from "./wallet-home";

    export let wallet: Pick<WalletPrincipalRes, 'usable' | 'withdrawReserve' | 'bookingReserve'>;
    /** where Withdraw goes when no sheet handles it (an href); otherwise fires `withdraw` */
    export let withdrawHref: string | null = null;
    /** false: read-only header (an admin looking at someone else's wallet): no Top up / Withdraw */
    export let showActions = true;

    const dispatch = createEventDispatcher<{ topup: void; withdraw: void }>();

    $: t = walletTotals(wallet);
    $: big = formatNumber(t.total, $lang, {minimumFractionDigits: 2, maximumFractionDigits: 2});
</script>

<section class="relative overflow-hidden rounded-3xl bg-[#0f172a] p-5 text-white max-[359px]:p-4 shadow-sm dark:border dark:border-white/10"
         aria-labelledby="wallet-balance-label"
         data-testid="wallet-header">
    <div class="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-[#f5b324] sm:h-44 sm:w-44" aria-hidden="true"></div>
    <img src={mascot} alt="" width="80" height="80" decoding="async"
         class="pointer-events-none absolute right-1 top-1 h-20 w-20 sm:right-3 sm:top-3 sm:h-24 sm:w-24"/>

    <div class="relative lg:flex lg:items-end lg:justify-between lg:gap-8">
        <div class="min-w-0">
            <p id="wallet-balance-label" class="text-sm font-medium text-white/75">{$_('wallets.home.balance', { locale: $lang })}</p>
            <p class="mt-1 flex items-baseline font-semibold tabular-nums tracking-tight" data-testid="wallet-balance">
                <span class="mr-0.5 text-xl text-white/70">S$</span>
                <span class="text-[clamp(2.25rem,11vw,2.75rem)] leading-tight">{big}</span>
            </p>
            <dl class="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                <div class="flex gap-1.5">
                    <dt class="text-white/70">{$_('wallets.home.usable', { locale: $lang })}</dt>
                    <dd class="font-semibold tabular-nums" data-testid="wallet-usable">{formatSgd(t.usable, $lang)}</dd>
                </div>
                <div class="flex gap-1.5" title={$_('wallets.home.heldHint', { locale: $lang })}>
                    <dt class="text-white/70">{$_('wallets.home.held', { locale: $lang })}<span class="sr-only"> ({$_('wallets.home.heldHint', { locale: $lang })})</span></dt>
                    <dd class="font-semibold tabular-nums" data-testid="wallet-held">{formatSgd(t.held, $lang)}</dd>
                </div>
                {#if t.inBookings > 0}
                    <div class="flex gap-1.5">
                        <dt class="text-white/70">{$_('wallets.home.inBookings', { locale: $lang })}</dt>
                        <dd class="font-semibold tabular-nums" data-testid="wallet-in-bookings">{formatSgd(t.inBookings, $lang)}</dd>
                    </div>
                {/if}
            </dl>
        </div>

        {#if showActions}
        <div class="mt-4 grid grid-cols-2 gap-2.5 sm:max-w-sm lg:mt-0 lg:mr-32 lg:w-96 lg:shrink-0">
            <button type="button"
                    class="flex min-h-12 items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-white px-3 text-[15px] max-[359px]:gap-1 max-[359px]:px-2 max-[359px]:text-sm font-semibold text-[#0f172a] hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f5b324] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0f172a]"
                    data-testid="wallet-topup"
                    on:click={() => dispatch('topup')}>
                <Plus class="h-5 w-5 shrink-0 max-[359px]:hidden" aria-hidden="true"/>
                <span>{$_('wallets.home.topUp', { locale: $lang })}</span>
            </button>
            {#if withdrawHref}
                <a href={withdrawHref}
                   class="flex min-h-12 items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-white/15 px-3 text-[15px] max-[359px]:gap-1 max-[359px]:px-2 max-[359px]:text-sm font-semibold text-white hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f5b324] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0f172a]"
                   data-testid="wallet-withdraw">
                    <ArrowUpToLine class="h-5 w-5 shrink-0 max-[359px]:hidden" aria-hidden="true"/>
                    <span>{$_('wallets.home.withdraw', { locale: $lang })}</span>
                </a>
            {:else}
                <button type="button"
                        class="flex min-h-12 items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-white/15 px-3 text-[15px] max-[359px]:gap-1 max-[359px]:px-2 max-[359px]:text-sm font-semibold text-white hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f5b324] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0f172a]"
                        data-testid="wallet-withdraw"
                        on:click={() => dispatch('withdraw')}>
                    <ArrowUpToLine class="h-5 w-5 shrink-0 max-[359px]:hidden" aria-hidden="true"/>
                    <span>{$_('wallets.home.withdraw', { locale: $lang })}</span>
                </button>
            {/if}
        </div>
        {/if}
    </div>
</section>
