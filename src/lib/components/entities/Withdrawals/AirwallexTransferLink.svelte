<script lang="ts">
    /**
     * "Open in Airwallex" for one PayNow payout. Renders NOTHING unless the caller passes admin=true:
     * customers must never see it. The link opens in a new tab without giving Airwallex a handle on ours.
     */
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    import {airwallexTransferUrl} from "./airwallex-link";

    export let withdrawalId: string | null | undefined;
    /** the caller's admin check; anything but true hides the link */
    export let admin = false;

    $: href = admin === true ? airwallexTransferUrl(withdrawalId) : null;
</script>

{#if href}
    <a {href} target="_blank" rel="noopener noreferrer" class="text-xs underline underline-offset-4 hover:text-foreground"
       data-testid="open-in-airwallex">{$_('withdrawals.payout.openInAirwallex', {locale: $lang})}</a>
{/if}
