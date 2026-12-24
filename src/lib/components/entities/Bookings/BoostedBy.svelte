<script lang="ts">
    import {onMount} from "svelte";
    import {_} from "svelte-i18n";
    import type {BookingBoostRes} from "$lib/api/core/data-contracts";
    import AdminName from "$lib/components/entities/Withdrawals/pieces/AdminName.svelte";
    import EventTime from "$lib/time/EventTime.svelte";
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import {toResult} from "$lib/utility";
    import {lang, formatEventDateTime} from "$lib/i18n";
    import {api} from "../../../../store";

    // Admin-only line under a boosted booking's badge: who boosted it, when, and whether the customer paid. zinc keeps
    // it off the booking itself, so a customer never receives it. Shows nothing when the read fails.
    export let bookingId: string;

    let boost: BookingBoostRes | null = null;

    onMount(async () => {
        boost = await toResult(() => $api.vBookingBoostDetail(bookingId, "1"), "").match({
            ok: b => b as BookingBoostRes | null,
            err: e => {
                console.error(e);
                return null;
            },
        });
    });

    $: text = boost?.grantedBy
        ? (boost.free ? 'bookingActions.adminBoost.byAdminFree' : 'bookingActions.adminBoost.byAdminPaid')
        : (boost?.free ? 'bookingActions.adminBoost.byCustomerFree' : 'bookingActions.adminBoost.byCustomerPaid');
</script>

{#if boost}
    <div class="flex flex-col text-xs text-muted-foreground" data-testid="boosted-by">
        <span>{$_(text, {locale: $lang})}{#if boost.grantedBy}&nbsp;<AdminName id={boost.grantedBy}/>{/if}</span>
        <EventTime value={boost.boostedAt} reserve={reserveEventTime(formatEventDateTime(boost.boostedAt, $lang, null))}>{formatEventDateTime(boost.boostedAt, $lang, $viewerTz)}</EventTime>
    </div>
{/if}
