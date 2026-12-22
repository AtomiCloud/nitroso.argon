<script lang="ts">
    /**
     * Wind-down notice: top-ups or new bookings are closed. Plain words, and what still works
     * (withdrawing, viewing and cancelling bookings). Used instead of the top-up form / booking
     * flow when zinc's kill switch is off.
     */
    import {Ban} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";

    /** which switch is off */
    export let kind: 'deposits' | 'bookings';
    /** where "what still works" points: the wallet (withdraw) or the bookings list */
    export let href: string | null = null;
    export let linkLabel: string | null = null;
</script>

<div role="status" data-testid="service-closed-{kind}"
     class="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-50">
    <Ban class="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true"/>
    <div class="flex min-w-0 flex-col gap-1">
        <div class="font-semibold">{$_(`serviceClosed.${kind}Title`, { locale: $lang })}</div>
        <div class="text-sm">{$_(`serviceClosed.${kind}Body`, { locale: $lang })}</div>
        {#if href}
            <a {href} class="mt-1 inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4 focus-visible:outline focus-visible:outline-2">
                {linkLabel ?? $_(kind === 'deposits' ? 'serviceClosed.viewWallet' : 'serviceClosed.viewBookings', { locale: $lang })}
            </a>
        {/if}
    </div>
</div>
