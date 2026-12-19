<script lang="ts">
    /**
     * The customer's wallet home: balance header with Top up / Withdraw, and the
     * Top up sheet over it. Withdraw still goes to the withdrawals page (its
     * sheet comes in the next step of the redesign).
     */
    import type {WalletPrincipalRes} from "$lib/api/core/data-contracts";
    import WalletHeader from "./WalletHeader.svelte";
    import TopUpSheet from "./TopUpSheet.svelte";
    import {withdrawalsHref} from "./wallet-home";

    export let wallet: Pick<WalletPrincipalRes, 'usable' | 'withdrawReserve' | 'bookingReserve'>;
    export let userId: string | null | undefined;
    /** open the Top up sheet straight away (the /wallets/deposit link) */
    export let topUpOpen = false;
</script>

<WalletHeader {wallet}
              withdrawHref={withdrawalsHref(userId)}
              on:topup={() => topUpOpen = true}/>

<TopUpSheet open={topUpOpen} on:close={() => topUpOpen = false}/>
