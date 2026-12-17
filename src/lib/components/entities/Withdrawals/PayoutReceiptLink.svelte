<script lang="ts">
    import {buttonVariants} from "$lib/components/ui/button";
    import type {WithdrawalPrincipalRes} from "$lib/api/core/data-contracts";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    import {payoutReceiptUrl} from "./payout";

    export let withdrawal: WithdrawalPrincipalRes;

    $: url = payoutReceiptUrl(withdrawal);
</script>

{#if url}
    <a href={url} target="_blank" rel="noopener noreferrer"
       class="w-full lg:max-w-64 {buttonVariants({ variant: 'outline' })}">
        {$_('withdrawals.payout.downloadReceipt', {locale: $lang})}
    </a>
{/if}
