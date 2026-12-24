<script lang="ts">
    import {buttonVariants} from "$lib/components/ui/button";
    import type {WithdrawalPrincipalRes} from "$lib/api/core/data-contracts";
    import {Download} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    import {payoutReceiptUrl} from "./payout";
    import {keepLink} from "$lib/keep-link";

    /** the withdrawal whose receipt this is (the legacy page and the admin view) */
    export let withdrawal: WithdrawalPrincipalRes | null = null;
    /** an explicit receipt url instead (the customer status page: one per paid PayNow leg) */
    export let url: string | null | undefined = undefined;
    /** the words on the button; the default is "Download receipt (PDF)" */
    export let label: string | null = null;
    /** the big full-page button with a download icon */
    export let large = false;

    $: href = url !== undefined ? url : withdrawal ? payoutReceiptUrl(withdrawal) : null;
</script>

{#if href}
    <a href={href} on:click={keepLink} target="_blank" rel="noopener noreferrer"
       class="{large ? 'h-14 w-full gap-2 rounded-2xl text-base font-semibold' : 'w-full lg:max-w-64'} {buttonVariants({ variant: 'outline' })}"
       data-testid="receipt-link">
        {#if large}<Download class="h-5 w-5" aria-hidden="true"/>{/if}
        {label ?? $_('withdrawals.payout.downloadReceipt', {locale: $lang})}
    </a>
{/if}
