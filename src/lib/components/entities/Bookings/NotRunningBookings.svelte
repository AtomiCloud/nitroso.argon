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
    // which, and where each stands on the way to an automatic refund. Read-only. Shows nothing when there are none or the read fails.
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

    const STATES = ["Due", "Counting", "TooManyMissing", "NoRecentReading", "ScheduleDisagrees", "NotRegular", "BeingBought", "Departed"];

    const at = (d: string) => formatEventDateTime(d, $lang, $viewerTz);

    $: place = (woodlands: boolean) => $_(woodlands ? 'bookingActions.card.woodlands' : 'bookingActions.card.jbSentral', {locale: $lang});
</script>

{#if list?.adminMailNobody}
    <p class="mb-3 rounded-md bg-amber-100 px-4 py-3 text-sm text-amber-900 ring-1 ring-inset ring-amber-300 dark:bg-amber-950 dark:text-amber-100 dark:ring-amber-700" data-testid="admin-mail-nobody">
        {$_('bookings.release.adminMailNobody', {locale: $lang})}
    </p>
{/if}
{#if list && list.total > 0}
    <details class="rounded-md border px-4 py-3 text-sm" data-testid="not-running-list">
        <summary class="min-h-6 cursor-pointer font-medium">
            {$_('bookings.release.adminTitle', {locale: $lang, values: {count: list.total}})}
        </summary>
        {#if list.total > list.items.length}
            <p class="mt-2 text-muted-foreground">{$_('bookings.release.adminShown', {locale: $lang, values: {shown: list.items.length}})}</p>
        {/if}
        {#if list.autoRefund != null}
            <p class="mt-2 text-muted-foreground" data-testid="auto-refund">{$_(list.autoRefund ? 'bookings.release.adminAutoOn' : 'bookings.release.adminAutoOff', {locale: $lang})}</p>
        {/if}
        <ul class="mt-2 divide-y">
            {#each list.items as b (b.id)}
                <li>
                    <a href="/bookings/{b.id}" class="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 py-2 hover:bg-muted">
                        <span class="font-medium underline underline-offset-4">{formatCalendarDate(parse(b.date, "dd-MM-yyyy", new Date()), $lang)}, {formatClockTime(b.time, $lang)}</span>
                        <span>{place(b.direction === "WToJ")} → {place(b.direction !== "WToJ")}</span>
                        <span>{$_(`status.booking.${b.status}`, {locale: $lang})}</span>
                        <span class="text-muted-foreground">{$_('bookings.release.adminBought', {locale: $lang, values: {date: formatEventDateTime(b.createdAt, $lang, $viewerTz)}})}</span>
                        {#if b.weekly}
                            <span class="w-full text-muted-foreground" data-testid="not-running-weekly">{$_('bookings.release.adminWeekly', {locale: $lang})}</span>
                        {/if}
                        {#if b.state && STATES.includes(b.state)}
                            <span class="w-full text-muted-foreground" data-testid="not-running-state">
                                {$_(`bookings.release.adminState.${b.state}`, {locale: $lang})}
                                {#if b.missingSince && b.lastReadAt}
                                    {$_('bookings.release.adminMissing', {locale: $lang, values: {since: at(b.missingSince), reads: b.reads, last: at(b.lastReadAt)}})}
                                {/if}
                                {#if b.refundFrom}
                                    {$_(list.autoRefund ? 'bookings.release.adminRefundFrom' : 'bookings.release.adminRefundFromOff', {locale: $lang, values: {date: at(b.refundFrom)}})}
                                {/if}
                            </span>
                        {/if}
                    </a>
                </li>
            {/each}
        </ul>
    </details>
{/if}
