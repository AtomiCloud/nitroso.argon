<script lang="ts">
    /**
     * /wallets/deposit (linked from checkout and "Try again"): the wallet home
     * with the Top up sheet already open. The payment itself is started by
     * TopUpSheet with the same API call and Airwallex redirect as before.
     */
    import {page} from "$app/stores";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    import WalletHome from "$lib/components/entities/Wallets/WalletHome.svelte";
    import {isAdmin} from "$lib/roles/roles";

    $: wallet = $page.data.user?.wallet ?? {id: '', usable: 0, withdrawReserve: 0, bookingReserve: 0};
</script>

<div class="mx-auto flex w-full max-w-lg flex-col gap-4 px-4 py-8 md:py-12">
    <h1 class="text-3xl font-semibold tracking-tight">{$_('wallets.detail.title', { locale: $lang })}</h1>
    <WalletHome {wallet} admin={isAdmin($page.data.session)} userId={$page.data.user?.principal?.id} topUpOpen={true}/>
</div>
