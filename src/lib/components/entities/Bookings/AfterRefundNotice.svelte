<script lang="ts">
    import {onMount} from "svelte";
    import {TicketX} from "lucide-svelte";
    import {parse} from "date-fns";
    // @ts-ignore
    import * as Alert from "$lib/components/ui/alert";
    import {_} from "svelte-i18n";
    import {page} from "$app/stores";
    import {api} from "../../../../store";
    import {lang, formatCalendarDate, formatClockTime} from "$lib/i18n";
    import type {BookingTicketAfterRefundRes} from "$lib/api/core/data-contracts";
    import {afterRefundFromResponse, afterRefundFor} from "$lib/ktmb_cancel";

    // Admin-only red notice: refunded bookings KTMB still holds a ticket for. With `bookingId` it
    // shows only that booking's entry (detail page). Loaded after mount, so it never slows the first
    // paint; hidden when empty or when the call fails (an older backend answers 404 / 400).
    export let bookingId: string | null = null;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    $: session = $page.data.session as any;
    $: isAdmin = session?.roles?.includes("admin") ?? false;

    let all: BookingTicketAfterRefundRes[] = [];
    $: items = bookingId == null ? all : (afterRefundFor(all, bookingId) ? [afterRefundFor(all, bookingId)!] : []);

    onMount(async () => {
        if (!isAdmin) return;
        try {
            const r = await $api.vBookingKtmbCheckAfterRefundList("1");
            all = afterRefundFromResponse(r);
        } catch (e) {
            // not an error for the admin: older backend or a failed call shows nothing
            console.error(e);
            all = [];
        }
    });

    function when(date: string, time: string): string {
        try {
            return `${formatCalendarDate(parse(date, "dd-MM-yyyy", new Date()), $lang)}, ${formatClockTime(time, $lang)}`;
        } catch {
            return `${date} ${time}`;
        }
    }
</script>

{#if isAdmin && items.length > 0}
    <div class="w-full" data-testid="after-refund-notice">
        <Alert.Root class="border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100">
            <TicketX class="h-4 w-4"/>
            <Alert.Title>{$_('bookingActions.ktmbCancel.afterRefundTitle', {locale: $lang})}</Alert.Title>
            <Alert.Description>
                <p class="mb-2">
                    {$_(items.length === 1 ? 'bookingActions.ktmbCancel.afterRefundBodyOne' : 'bookingActions.ktmbCancel.afterRefundBody', {locale: $lang})}
                </p>
                <ul class="flex flex-col gap-2">
                    {#each items as t (t.bookingId)}
                        <li class="flex flex-col gap-0.5 rounded-md bg-white/60 dark:bg-black/20 p-2 text-sm">
                            <span class="font-medium">
                                {t.direction === "WToJ" ? $_('bookingActions.card.woodlands', {locale: $lang}) : $_('bookingActions.card.jbSentral', {locale: $lang})}
                                →
                                {t.direction === "WToJ" ? $_('bookingActions.card.jbSentral', {locale: $lang}) : $_('bookingActions.card.woodlands', {locale: $lang})}
                                · {when(t.date, t.time)}
                            </span>
                            <span>
                                {#if t.ktmbBookingNo}{$_('bookingActions.ktmbCancel.afterRefundKtmbBooking', {locale: $lang, values: {value: t.ktmbBookingNo}})}{/if}
                                {#if t.ktmbBookingNo && t.ktmbTicketNo} · {/if}
                                {#if t.ktmbTicketNo}{$_('bookingActions.ktmbCancel.afterRefundKtmbTicket', {locale: $lang, values: {value: t.ktmbTicketNo}})}{/if}
                            </span>
                            {#if bookingId == null}
                                <a href="/bookings/{t.bookingId}" class="underline w-fit">{$_('bookingActions.ktmbCancel.afterRefundBooking', {locale: $lang})}</a>
                            {/if}
                        </li>
                    {/each}
                </ul>
            </Alert.Description>
        </Alert.Root>
    </div>
{/if}
