<script lang="ts">
    import {TrainFrontTunnel} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";

    // For a booking on an open date whose train KTMB does not list: what the
    // customer can do while it waits, or why it ended once it was refunded.
    export let refunded = false;
</script>

<p class="mt-4 flex items-start gap-2 rounded-md bg-amber-100 px-3 py-2 text-left text-sm text-amber-900 ring-1 ring-inset ring-amber-300 dark:bg-amber-950 dark:text-amber-100 dark:ring-amber-700" data-testid="not-running">
    <TrainFrontTunnel class="mt-0.5 h-4 w-4 shrink-0"/>
    <span>{$_(refunded ? 'bookings.release.notRunningRefunded' : 'bookings.release.notRunning', { locale: $lang })}</span>
</p>
