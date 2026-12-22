<script lang="ts">
    /** The line under an Approve dialog's title: WHO is being paid and HOW MUCH, so an approve on a list that re-sorted
     * while the dialog was opening is never on the wrong person unseen. */
    import {_} from "svelte-i18n";
    import {lang, formatMoney} from "$lib/i18n";
    export let username: string | null | undefined = null;
    export let amount: number;
    $: name = (username ?? '').trim();
</script>

{#if name}
    <p class="text-base font-semibold text-foreground" data-testid="approve-for">
        {$_('withdrawals.approve.forCustomer', {locale: $lang, values: {username: name, amount: formatMoney(amount, $lang)}})}
    </p>
{/if}
