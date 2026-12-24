<script lang="ts">
    import {onMount} from "svelte";
    import {parse} from "date-fns";
    import {_} from "svelte-i18n";
    import type {NotRunningBookingPageRes} from "$lib/api/core/data-contracts";
    import {toResult} from "$lib/utility";
    import {lang, formatCalendarDate, formatClockTime, formatEventDateTime} from "$lib/i18n";
    import {viewerTz} from "$lib/time/viewer-store";
    import {api} from "../../../../store";

    // Admin-only: how many waiting bookings are on a train KTMB does not list,
    // and which. Read-only. Shows nothing when there are none or the read fails.
    const LIMIT = 200;

    let list: NotRunningBookingPageRes | null = null;

    onMount(async () => {
        list = await toResult(() => $api.vBookingNotRunningDetail("1", {Limit: LIMIT}), "").match({
            ok: r => r as NotRunningBookingPageRes | null,
            err: e => {
                console.error(e);
                return null;
            },
        });
    });

    $: place = (woodlands: boolean) => $_(woodlands ? 'bookingActions.card.woodlands' : 'bookingActions.card.jbSentral', {locale: $lang});
</script>

{#if list && list.total > 0}
    <details class="rounded-md border px-4 py-3 text-sm" data-testid="not-running-list">
        <summary class="min-h-6 cursor-pointer font-medium">
            {$_('bookings.release.adminTitle', {locale: $lang, values: {count: list.total}})}
        </summary>
        {#if list.total > list.items.length}
            <p class="mt-2 text-muted-foreground">{$_('bookings.release.adminShown', {locale: $lang, values: {shown: list.items.length}})}</p>
        {/if}
        <ul class="mt-2 divide-y">
            {#each list.items as b (b.id)}
                <li>
                    <a href="/bookings/{b.id}" class="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 py-2 hover:bg-muted">
                        <span class="font-medium underline underline-offset-4">{formatCalendarDate(parse(b.date, "dd-MM-yyyy", new Date()), $lang)}, {formatClockTime(b.time, $lang)}</span>
                        <span>{place(b.direction === "WToJ")} → {place(b.direction !== "WToJ")}</span>
                        <span>{$_(`status.booking.${b.status}`, {locale: $lang})}</span>
                        <span class="text-muted-foreground">{$_('bookings.release.adminBought', {locale: $lang, values: {date: formatEventDateTime(b.createdAt, $lang, $viewerTz)}})}</span>
                    </a>
                </li>
            {/each}
        </ul>
    </details>
{/if}
