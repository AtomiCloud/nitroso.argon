<script lang="ts">
    import {Button} from "$lib/components/ui/button";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";

    /** opens the ticket for anyone who has it, so it stays between this button and the browser */
    export let link: string | null | undefined;

    // the click still follows the link, but nothing listening further up the page is handed its address
    const keep = (e: Event) => e.stopPropagation();
</script>

<Button class="w-full sm:max-w-40" href={link} on:click={keep}>
    {$_('bookingActions.card.viewTicket', { locale: $lang })}
</Button>
