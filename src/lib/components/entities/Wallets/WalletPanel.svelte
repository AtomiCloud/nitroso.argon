<script lang="ts">
    /**
     * The wallet block of a wallet or user page: the balance header (the wallet home with Top up / Withdraw on
     * one's own wallet, read-only on someone else's) and, for admins, the Admin tools under it. Both take the
     * full width of the page's content column, like the cards above and below them; the header lays itself out
     * in one row on a wide screen. Used by /wallets/[id] (own and staff) and /users/[id], so all three match.
     */
    import type {UserPrincipalRes, WalletPrincipalRes} from "$lib/api/core/data-contracts";
    import WalletHeader from "./WalletHeader.svelte";
    import WalletHome from "./WalletHome.svelte";
    import RecentActivity from "./RecentActivity.svelte";
    import AdminWalletTools from "./AdminWalletTools.svelte";

    export let wallet: WalletPrincipalRes;
    export let user: UserPrincipalRes;
    /** the signed-in person's own wallet: the wallet home (balance, Top up, Withdraw) */
    export let own = false;
    /** show the Admin tools (staff only) */
    export let admin = false;
    /** Admin tools start open (someone else's wallet) or collapsed (one's own) */
    export let toolsOpen = !own;
</script>

<div class="flex w-full min-w-0 flex-col gap-4" data-testid="wallet-panel">
    {#if own}
        <WalletHome {wallet} {admin} userId={user.id}/>
    {:else}
        <!-- someone else's wallet (staff): their balance, read-only: no Top up / Withdraw for them -->
        <WalletHeader {wallet} userId={user.id} showActions={false}/>
        <RecentActivity {admin} userId={user.id} walletId={wallet.id} refreshKey={JSON.stringify([wallet.usable, wallet.withdrawReserve, wallet.bookingReserve])}/>
    {/if}
    {#if admin}
        <AdminWalletTools {user} open={toolsOpen}/>
    {/if}
</div>
