<script lang="ts">
    import {Button} from "$lib/components/ui/button";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";

    /** opens the ticket for anyone who has it, so it stays between this button and the browser */
    export let link: string | null | undefined;

    // a click with any button still follows the link, but nothing listening further up the page is handed its address
    function keep(node: HTMLElement) {
        for (const type of ["click", "auxclick"]) node.addEventListener(type, (e) => e.stopPropagation());
    }
</script>

<span class="contents" use:keep>
    <Button class="w-full sm:max-w-40" href={link}>
        {$_('bookingActions.card.viewTicket', { locale: $lang })}
    </Button>
</span>
