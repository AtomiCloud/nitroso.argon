<script lang="ts">
    /**
     * Wallet home header: usable balance and Top up / Withdraw buttons.
     * Withdrawals and pending bookings are separate from the spendable balance.
     * Full width of its column: on a wide screen
     * (lg+) the balance sits left and the buttons right, clear of the mascot; on a phone they stack.
     */
    import {createEventDispatcher, onMount} from "svelte";
    import {ArrowUpToLine, Plus} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import type {WalletPrincipalRes} from "$lib/api/core/data-contracts";
    import {lang, formatNumber} from "$lib/i18n";
    import {formatSgd} from "./keypad/amount";
    import mascot from "$lib/assets/wallet-mascot-160.png";
    import {loadOpenWithdrawals, openWithdrawalsHref, bookingsHref, walletTotals, type OpenWithdrawal} from "./wallet-home";
    import {api} from "../../../../store";
    import {serviceStatus} from "$lib/api/service-status";

    export let wallet: Pick<WalletPrincipalRes, 'usable' | 'withdrawReserve' | 'bookingReserve'>;
    export let userId: string | null | undefined = undefined;
    /** Optional preloaded open withdrawals; null falls back to the filtered list until loaded. */
    export let openWithdrawals: OpenWithdrawal[] | null = null;
    /** Wallet list cards link straight to the open list without per-wallet API calls. */
    export let resolveSingleWithdrawal = true;
    /** where Withdraw goes when no sheet handles it (an href); otherwise fires `withdraw` */
    export let withdrawHref: string | null = null;
    /** false: read-only header (an admin looking at someone else's wallet): no Top up / Withdraw */
    export let showActions = true;
    /** the "Top-ups are closed" line shown when zinc has deposits switched off (the deposit page shows its own notice) */
    export let showClosedNote = true;

    const dispatch = createEventDispatcher<{ topup: void; withdraw: void }>();

    $: t = walletTotals(wallet);
    $: big = formatNumber(t.usable, $lang, {minimumFractionDigits: 2, maximumFractionDigits: 2});
    let mounted = false;
    let lookupKey = '';
    let lookupGeneration = 0;
    let resolvedWithdrawals: OpenWithdrawal[] | null = null;
    onMount(() => { mounted = true; });
    $: if (mounted) void resolveWithdrawals(userId, t.held, resolveSingleWithdrawal);
    async function resolveWithdrawals(id: typeof userId, held: number, enabled: boolean) {
        const key = JSON.stringify([id, held, enabled]);
        if (lookupKey === key) return;
        lookupKey = key;
        const generation = ++lookupGeneration;
        resolvedWithdrawals = null;
        if (!enabled || !id || held <= 0 || openWithdrawals !== null) return;
        try {
            const rows = await loadOpenWithdrawals($api, id);
            if (lookupGeneration === generation) resolvedWithdrawals = rows;
        } catch {
            // The filtered list remains a useful destination if the lookup fails.
        }
    }
    $: outgoingHref = openWithdrawalsHref(userId, resolveSingleWithdrawal ? openWithdrawals ?? resolvedWithdrawals : null);
</script>

<section class="relative overflow-hidden rounded-3xl bg-[#0f172a] p-5 text-white max-[359px]:p-4 shadow-sm dark:border dark:border-white/10"
         aria-label={$_('wallets.home.balance', { locale: $lang })}
         data-testid="wallet-header">
    <div class="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-[#f5b324] sm:h-44 sm:w-44" aria-hidden="true"></div>
    <img src={mascot} alt="" width="80" height="80" decoding="async"
         class="pointer-events-none absolute right-1 top-1 h-20 w-20 sm:right-3 sm:top-3 sm:h-24 sm:w-24"/>

    <div class="relative lg:flex lg:items-end lg:justify-between lg:gap-8">
        <div class="min-w-0">
            <p class="text-sm font-medium text-white/75">{$_('wallets.home.balance', { locale: $lang })}</p>
            <p class="mt-1 flex items-baseline font-semibold tabular-nums tracking-tight" data-testid="wallet-balance">
                <span class="mr-0.5 text-xl text-white/70">S$</span>
                <span class="text-[clamp(2.25rem,11vw,2.75rem)] leading-tight">{big}</span>
            </p>
            <div class="mt-2 flex flex-col items-start text-sm text-white/80">
                {#if t.held > 0}
                    <a href={outgoingHref} class="min-h-11 inline-flex items-center underline decoration-white/40 underline-offset-4 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#f5b324]" data-testid="wallet-outgoing">
                        {$_(showActions ? 'wallets.home.outgoing' : 'wallets.home.outgoingStaff', { locale: $lang, values: { amount: formatSgd(t.held, $lang) } })}
                    </a>
                {/if}
                {#if t.inBookings > 0}
                    <a href={bookingsHref(userId)} class="min-h-11 inline-flex items-center underline decoration-white/40 underline-offset-4 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#f5b324]" data-testid="wallet-in-bookings">
                        {$_('wallets.home.inBookings', { locale: $lang, values: { amount: formatSgd(t.inBookings, $lang) } })}
                    </a>
                {/if}
            </div>
        </div>

        {#if showActions}
        <div class="mt-4 grid {$serviceStatus.depositsEnabled ? 'grid-cols-2' : 'grid-cols-1'} gap-2.5 sm:max-w-sm lg:mt-0 lg:mr-32 lg:w-96 lg:shrink-0">
            {#if $serviceStatus.depositsEnabled}
            <button type="button"
                    class="flex min-h-12 items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-white px-3 text-[15px] max-[359px]:gap-1 max-[359px]:px-2 max-[359px]:text-sm font-semibold text-[#0f172a] hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f5b324] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0f172a]"
                    data-testid="wallet-topup"
                    on:click={() => dispatch('topup')}>
                <Plus class="h-5 w-5 shrink-0 max-[359px]:hidden" aria-hidden="true"/>
                <span>{$_('wallets.home.topUp', { locale: $lang })}</span>
            </button>
            {/if}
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

    {#if showActions && showClosedNote && !$serviceStatus.depositsEnabled}
        <p class="relative mt-4 text-sm text-white/85" data-testid="wallet-topups-closed">
            <span class="block font-semibold text-white">{$_('serviceClosed.depositsTitle', { locale: $lang })}</span>
            <span>{$_('serviceClosed.depositsBody', { locale: $lang })}</span>
        </p>
    {/if}
</section>
