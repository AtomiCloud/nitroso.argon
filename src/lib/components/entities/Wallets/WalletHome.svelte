<script lang="ts">
    /**
     * The customer's wallet home: balance header with Top up / Withdraw, and the
     * two bottom sheets over it. Withdraw uses the same entry as the withdrawals
     * page (pieces flow when zinc has it on, the legacy form when it is off).
     */
    import type {WalletPrincipalRes} from "$lib/api/core/data-contracts";
    import WalletHeader from "./WalletHeader.svelte";
    import RecentActivity from "./RecentActivity.svelte";
    import TopUpSheet from "./TopUpSheet.svelte";
    import CreateWithdrawalEntry from "../Withdrawals/CreateWithdrawalEntry.svelte";
    import {withdrawalsHref} from "./wallet-home";
    import {serviceStatus} from "$lib/api/service-status";

    export let wallet: WalletPrincipalRes;
    export let userId: string | null | undefined;
    export let admin = false;
    /** open the Top up sheet straight away (the /wallets/deposit link) */
    export let topUpOpen = false;
    /** false: the caller (the deposit page) shows its own "Top-ups are closed" notice */
    export let showClosedNote = true;
    let withdrawOpen = false;
</script>

<WalletHeader {wallet} {userId} {showClosedNote}
              withdrawHref={userId ? null : withdrawalsHref(userId)}
              on:topup={() => topUpOpen = true}
              on:withdraw={() => withdrawOpen = true}/>

<RecentActivity {userId} {admin} walletId={wallet.id} refreshKey={JSON.stringify([wallet.usable, wallet.withdrawReserve, wallet.bookingReserve])}/>

{#if $serviceStatus.depositsEnabled}
    <TopUpSheet open={topUpOpen} on:close={() => topUpOpen = false}/>
{/if}

{#if userId}
    <CreateWithdrawalEntry {userId} {wallet} bind:open={withdrawOpen} showTrigger={false}/>
{/if}
