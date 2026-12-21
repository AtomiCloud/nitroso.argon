<script lang="ts">
    import {page} from "$app/stores";
    import DepositFailure from "$lib/components/entities/Wallets/DepositFailure.svelte";
</script>

<DepositFailure paymentId={$page.url.searchParams.get('paymentId') ?? ''} walletId={$page.data.user?.wallet?.id ?? ''}/>
