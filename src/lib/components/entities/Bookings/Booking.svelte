<script lang="ts">
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import ViewTicket from "./ViewTicket.svelte";
    import EventTime from "$lib/time/EventTime.svelte";
    //@ts-ignore
    import * as Card from "$lib/components/ui/card";
    import type {BookingRes} from "$lib/api/core/data-contracts";
    import {ArrowRight} from "lucide-svelte";
    import {format, isAfter, parse, sub} from "date-fns";
    import {Badge} from "$lib/components/ui/badge";
    import {BOOKING_STATUS} from "../../../../routes/bookings/book_status";
    import CancelBooking from "$lib/components/entities/Bookings/CancelBooking.svelte";
    import TerminateBooking from "$lib/components/entities/Bookings/TerminateBooking.svelte";
    import QueuePosition from "$lib/components/entities/Bookings/QueuePosition.svelte";
    import PrioritizeBooking from "$lib/components/entities/Bookings/PrioritizeBooking.svelte";
    import AdminBoost from "$lib/components/entities/Bookings/AdminBoost.svelte";
    import BoostedBy from "$lib/components/entities/Bookings/BoostedBy.svelte";
    import PriorityBadge from "$lib/components/entities/Bookings/PriorityBadge.svelte";
    import KtmbAccountCheck from "$lib/components/entities/Bookings/KtmbAccountCheck.svelte";
    import {isKtmbCheckProminent} from "$lib/ktmb_check";
    import KtmbReviewNotice from "$lib/components/entities/Bookings/KtmbReviewNotice.svelte";
    import AfterRefundNotice from "$lib/components/entities/Bookings/AfterRefundNotice.svelte";
    import {bookingNoticeFor} from "$lib/ktmb_cancel";
    import ReleaseBadge from "$lib/components/entities/Bookings/ReleaseBadge.svelte";
    import NotRunningNotice from "$lib/components/entities/Bookings/NotRunningNotice.svelte";
    import {bookingReleaseLabel, indexSchedule, loadTimetables, type ScheduleByDate, type Timetables} from "$lib/release";
    import {api} from "../../../../store";
    import {onMount} from "svelte";

    import moment from "moment-timezone";
    import {page} from "$app/stores";
    import {_} from "svelte-i18n";
    import {lang, formatCalendarDate, formatClockTime, formatEventDateTime} from "$lib/i18n";

    export let booking: BookingRes;

    function canTerminate(date: string, time: string): boolean {

        const rd = format(parse(date, "dd-MM-yyyy", new Date()), "yyyy-MM-dd");
        //@ts-ignore
        const utcDate = moment.tz(`${rd} ${time}`, "Asia/Singapore").clone().tz("UTC");
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const d = sub(new Date(utcDate as any), {minutes: 120});
        const now = new Date();
        return !isAfter(now, d);
    }

    const b = booking.principal;
    const session: any = $page.data.session;

    // Only these statuses are still waiting in the purchase queue.
    const queued = ["Pending", "Buying", "Recovering"].includes(b.status ?? "");

    const isAdmin = session?.roles?.includes("admin") === true;
    const notice = bookingNoticeFor(b.status, isAdmin);
    const ktmbCheckProminent = isKtmbCheckProminent(b.status);

    // Client-side only (onMount never runs during SSR). Only a Pending booking can be
    // "waiting for KTMB release" or on a train KTMB does not list; if the schedule call fails we stay quiet (no badge).
    let schedule: ScheduleByDate | null = null;
    let timetables: Timetables = {};
    onMount(async () => {
        if (b.status !== "Pending") return;
        try {
            const [r, t] = await Promise.all([$api.vScheduleRangeDetail(b.date, b.date, "1"), loadTimetables($api)]);
            timetables = t;
            schedule = indexSchedule(r.data);
        } catch (e) {
            console.error(e);
        }
    });
    $: releaseLabel = schedule == null ? null : bookingReleaseLabel(b, schedule, timetables);
</script>

{#if isAdmin}
    <AfterRefundNotice bookingId={b.id}/>
{/if}
{#if notice === "customerChecking"}
    <KtmbReviewNotice/>
{/if}
<div class="flex flex-wrap w-full gap-4">
    <Card.Root class="flex-1 min-w-fit">
        <Card.Header>
            <div class="flex gap-4 justify-center flex-wrap-reverse md:flex-nowrap sm:justify-between items-center">
                <div>
                    <Card.Title>
                        <div class="flex flex-wrap gap-1 items-center">
                            <div>{b.direction == "WToJ" ? $_('bookingActions.card.woodlands', { locale: $lang }) : $_('bookingActions.card.jbSentral', { locale: $lang })}</div>
                            <ArrowRight class="h-4 w-4"/>
                            <div>{b.direction == "WToJ" ? $_('bookingActions.card.jbSentral', { locale: $lang }) : $_('bookingActions.card.woodlands', { locale: $lang })}</div>
                        </div>
                    </Card.Title>
                    <Card.Description>
                        <span class="flex flex-col gap-2 my-4">
                            <Badge class="flex justify-center flex-wrap gap-2">
                                <span class="block">
                                    {formatCalendarDate(parse(b.date, "dd-MM-yyyy", new Date()), $lang)}
                                </span>
                                <span class="block">
                                    {formatClockTime(b.time, $lang)}
                                </span>
                            </Badge>
                            <span class="text-xs text-muted-foreground">{$_("time.singapore", {locale: $lang})}</span>
                            <span class="block"><EventTime value={new Date(b.createdAt)} reserve={reserveEventTime($_('bookingActions.card.started', { locale: $lang, values: { datetime: formatEventDateTime(new Date(b.createdAt), $lang, null) } }))}>{$_('bookingActions.card.started', { locale: $lang, values: { datetime: formatEventDateTime(new Date(b.createdAt), $lang, $viewerTz) } })}</EventTime></span>
                        </span>
                    </Card.Description>
                </div>
                <div class="flex flex-col gap-1.5 text-center">
                    <Badge class="{BOOKING_STATUS[b.status].color} text-md">{$_(`status.booking.${b.status}`, { locale: $lang })}</Badge>
                    {#if releaseLabel === "awaiting"}
                        <ReleaseBadge/>
                    {/if}
                    {#if b.priority}
                        <PriorityBadge/>
                        {#if isAdmin}
                            <BoostedBy bookingId={b.id}/>
                        {/if}
                    {/if}
                    {#if queued}
                        <QueuePosition bookingId={b.id} priority={b.priority}/>
                    {/if}
                </div>
            </div>
            {#if releaseLabel === "not-running"}
                <NotRunningNotice/>
            {:else if b.status === "Refunded" && b.endReason?.startsWith("not_running")}
                <NotRunningNotice refunded/>
            {/if}
        </Card.Header>
    </Card.Root>
    {#if b.status === "Pending" || b.status === "Completed" }
        <Card.Root class="flex-1">
            <Card.Header>
                <Card.Title>
                    {$_('bookingActions.card.actions', { locale: $lang })}
                </Card.Title>
            </Card.Header>
            <Card.Description>
                <span class="flex flex-wrap justify-center gap-4 p-4 w-full">
                    {#if b.status === "Pending"}
                        {#if isAdmin}
                            <AdminBoost booking={b}/>
                        {:else}
                            <PrioritizeBooking booking={b}/>
                        {/if}
                        <CancelBooking booking={b}/>
                    {:else if b.status === "Completed" && canTerminate(b.date, b.time)}
                        <ViewTicket link={b.ticketLink}/>
                        <TerminateBooking booking={b}/>
                    {/if}
                </span>
            </Card.Description>
        </Card.Root>
    {/if}
</div>
{#if isAdmin && ktmbCheckProminent}
    <div class="flex flex-wrap w-full gap-4">
        <KtmbAccountCheck booking={b}/>
    </div>
{/if}
<div class="flex flex-wrap w-full gap-4">
    <Card.Root class="flex-1 min-w-fit">
        <Card.Header>
            <div class="flex justify-between items-center">
                <div>
                    <Card.Title class="flex gap-4 items-center">
                        <div>{booking.principal.passenger.fullName}</div>
                    </Card.Title>
                    <Card.Description>
                        <span class="block">{booking.principal.passenger.passportNumber}</span>
                        {#if session?.roles?.includes("admin") && booking.user}
                            <span class="block text-xs text-muted-foreground mt-2">
                                <strong>{$_('bookingActions.card.owner', { locale: $lang })}</strong>
                                <a href="/users/{booking.user.id}" class="text-blue-600 hover:text-blue-800 underline">
                                    {booking.user.username || booking.user.id}
                                </a>
                                {#if booking.user.email}
                                    ({booking.user.email})
                                {/if}
                            </span>
                        {/if}
                    </Card.Description>

                </div>
                <Badge class="{booking.principal.passenger.gender === 'M' ? 'bg-blue-500' : 'bg-pink-500' }">{booking.principal.passenger.gender  }</Badge>
            </div>
        </Card.Header>
        <Card.Content class="bg-muted">
            <div class="flex flex-col justify-center gap-1.5 pt-4">
                <div class="text-md text-center sm:text-start text-muted-foreground">
                    {$_('bookingActions.card.passportExpiresOn', { locale: $lang })}
                    <span class="underline">
                        {formatCalendarDate(parse(booking.principal.passenger.passportExpiry, "dd-MM-yyyy", new Date()), $lang)}
                    </span>
                </div>
            </div>
        </Card.Content>
    </Card.Root>
    {#if booking.principal.status === "Completed"}
        <Card.Root class="flex-1">
            <Card.Header>
                <Card.Title>
                    {$_('bookingActions.card.ticketInformation', { locale: $lang })}
                </Card.Title>
                <Card.Description>
                    <span class="flex flex-col">
                        <span class="block">{$_('bookingActions.card.ticketNo', { locale: $lang, values: { value: booking.principal.ticketNo } })}</span>
                        <span class="block">{$_('bookingActions.card.bookingNo', { locale: $lang, values: { value: booking.principal.bookingNo } })}</span>
                    </span>
                </Card.Description>
            </Card.Header>
            <Card.Content>
                <div class="flex flex-col">
                    <ViewTicket link={booking.principal.ticketLink}/>
                    <div class="text-muted-foreground text-sm">
                        <EventTime value={new Date(booking.principal.completedAt)} reserve={reserveEventTime($_('bookingActions.card.completedOn', { locale: $lang, values: { datetime: formatEventDateTime(new Date(booking.principal.completedAt), $lang, null) } }))}>{$_('bookingActions.card.completedOn', { locale: $lang, values: { datetime: formatEventDateTime(new Date(booking.principal.completedAt), $lang, $viewerTz) } })}</EventTime>
                    </div>
                </div>

            </Card.Content>
        </Card.Root>
    {:else if ["Cancelled", "Refunded", "Terminated", "Duplicate"].includes(booking.principal.status)}
        <Card.Root class="flex-1 flex justify-center items-center min-w-fit p-8">
            <Card.Title class="text-center">
                <EventTime value={new Date(booking.principal.completedAt)} reserve={reserveEventTime($_('bookingActions.card.statusOn', { locale: $lang, values: { status: $_(`status.booking.${booking.principal.status}`, { locale: $lang }), datetime: formatEventDateTime(new Date(booking.principal.completedAt), $lang, null) } }))}>{$_('bookingActions.card.statusOn', { locale: $lang, values: { status: $_(`status.booking.${booking.principal.status}`, { locale: $lang }), datetime: formatEventDateTime(new Date(booking.principal.completedAt), $lang, $viewerTz) } })}</EventTime>
            </Card.Title>
        </Card.Root>
    {/if}
</div>
{#if isAdmin && !ktmbCheckProminent}
    <div class="flex flex-wrap w-full gap-4">
        <KtmbAccountCheck booking={b}/>
    </div>
{/if}
