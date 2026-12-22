<script lang="ts">
    /**
     * /wallets/deposit (linked from checkout and "Try again"): the wallet home
     * with the Top up sheet already open. The payment itself is started by
     * TopUpSheet with the same API call and Airwallex redirect as before.
     * When zinc has top-ups switched off (wind-down kill switch) the page shows a short
     * notice instead of the form; the balance and Withdraw stay.
     */
    import {page} from "$app/stores";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    import WalletHome from "$lib/components/entities/Wallets/WalletHome.svelte";
    import ServiceClosedNotice from "$lib/components/entities/ServiceClosedNotice.svelte";
    import {serviceStatus} from "$lib/api/service-status";
    import {isAdmin} from "$lib/roles/roles";

    $: wallet = $page.data.user?.wallet ?? {id: '', usable: 0, withdrawReserve: 0, bookingReserve: 0};
</script>

<div class="mx-auto flex w-full max-w-lg flex-col gap-4 px-4 py-8 md:py-12">
    <h1 class="text-3xl font-semibold tracking-tight">{$_('wallets.detail.title', { locale: $lang })}</h1>
    {#if !$serviceStatus.depositsEnabled}
        <ServiceClosedNotice kind="deposits"/>
    {/if}
    <WalletHome {wallet} admin={isAdmin($page.data.session)} userId={$page.data.user?.principal?.id} topUpOpen={true} showClosedNote={false}/>
</div>
