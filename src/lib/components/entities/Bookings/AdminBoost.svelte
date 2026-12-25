<script lang="ts">
    import {onMount} from "svelte";
    import {CircleDollarSign, Gift, LucideLoader} from "lucide-svelte";
    import {toast} from "svelte-sonner";
    import {_} from "svelte-i18n";
    import {invalidateAll} from "$app/navigation";
    import {Button} from "$lib/components/ui/button";
    // @ts-ignore
    import * as Dialog from "$lib/components/ui/dialog";
    import type {BookingPrincipalRes, BookingQueueRes, PriorityEligibilityRes} from "$lib/api/core/data-contracts";
    import {toResult} from "$lib/utility";
    import {lang, formatNumber, formatSgd} from "$lib/i18n";
    import {api} from "../../../../store";
    import {overtakes} from "./admin-boost";

    // An admin's two ways to boost a customer's Pending booking: as a gift, or charged to the customer's wallet.
    // Customers get PrioritizeBooking. A gift needs only a free slot; the paid boost follows the customer's own rules,
    // so it can be missing while the gift is there.
    export let booking: BookingPrincipalRes;

    type Mode = "free" | "paid";

    // null = not known (loading, a failed read, or a zinc without the route): that button stays hidden
    let gift: PriorityEligibilityRes | null = null;
    let paid: PriorityEligibilityRes | null = null;
    let queue: BookingQueueRes | null = null;
    // the last fee zinc quoted: a refused or failed read carries none, and must not turn S$10 into S$0
    let price = 0;

    let open = false;
    let mode: Mode = "free";
    let submitting = false;
    let done = false;

    $: waiting = booking.status === "Pending" && !booking.priority && !done;
    $: full = gift?.slotsLeft === 0 ? gift : paid?.slotsLeft === 0 ? paid : null;
    $: showPaid = paid?.eligible === true && paid.free !== true;
    $: if (paid?.fee != null) price = paid.fee;
    $: fee = formatSgd(price, $lang, {whole: Number.isInteger(price)});
    $: slots = mode === "free" ? gift : paid;
    $: ahead = overtakes(queue);

    function read<T>(call: Parameters<typeof toResult<T>>[0]): Promise<T | null> {
        return toResult(call, $_('bookingActions.priority.error', {locale: $lang})).match({
            ok: v => v as T | null,
            err: e => {
                console.error(e);
                return null;
            },
        });
    }

    async function load() {
        const [g, p, q] = await Promise.all([
            read<PriorityEligibilityRes>(() => $api.vBookingPrioritizeFreeDetail(booking.id, "1")),
            read<PriorityEligibilityRes>(() => $api.vBookingPriorityEligibilityDetail2(booking.id, "1", {userId: booking.userId ?? undefined})),
            read<BookingQueueRes>(() => $api.vBookingQueueDetail(booking.id, "1", {})),
        ]);
        // a failed read keeps what was known; zinc checks and prices the boost again anyway
        gift = g ?? gift;
        paid = p ?? paid;
        queue = q ?? queue;
    }

    onMount(() => {
        if (waiting) load();
    });

    function ask(m: Mode) {
        mode = m;
        open = true;
        load(); // the numbers in the dialog are from now, not from when the page opened
    }

    async function boost() {
        if (submitting || done) return;
        submitting = true;
        const free = mode === "free";
        await toResult(
            () => free
                ? $api.vBookingPrioritizeFreeCreate(booking.id, "1")
                : $api.vBookingPrioritizeCreate(booking.id, "1", {userId: booking.userId ?? undefined}),
            $_('bookingActions.priority.error', {locale: $lang}),
        ).match({
            ok: () => {
                toast.success($_(free ? 'bookingActions.adminBoost.successFree' : 'bookingActions.adminBoost.successPaid', {locale: $lang}));
                done = true;
                open = false;
            },
            err: e => {
                console.error(e);
                toast.error(e.detail ?? e.type);
            },
        });
        submitting = false;
        // also after a refusal: somebody else may just have boosted this booking or taken the last slot
        await invalidateAll();
    }
</script>

{#if waiting && full}
    <p class="text-sm text-muted-foreground" data-testid="admin-boost-full">
        {$_('bookingActions.adminBoost.full', {locale: $lang, values: {cap: formatNumber(full.slotCap ?? 0, $lang)}})}
    </p>
{:else if waiting}
    {#if gift?.eligible}
        <Button variant="outline" class="w-full sm:max-w-60" on:click={() => ask("free")} data-testid="admin-boost-free">
            <Gift class="mr-2 h-4 w-4 text-amber-500"/>
            {$_('bookingActions.adminBoost.free', {locale: $lang})}
        </Button>
    {/if}
    {#if showPaid}
        <!-- this one takes the customer's money: it must not look like the gift next to it -->
        <Button variant="outline" class="w-full border-amber-500 bg-amber-100 text-amber-900 hover:bg-amber-200 hover:text-amber-900 dark:bg-amber-500/15 dark:text-amber-200 dark:hover:bg-amber-500/25 dark:hover:text-amber-200 sm:max-w-60" on:click={() => ask("paid")} data-testid="admin-boost-paid">
            <CircleDollarSign class="mr-2 h-4 w-4"/>
            {$_('bookingActions.adminBoost.paid', {locale: $lang, values: {fee}})}
        </Button>
    {/if}
{/if}
<Dialog.Root bind:open>
    <Dialog.Content>
        <Dialog.Header>
            <Dialog.Title>
                {mode === "free"
                    ? $_('bookingActions.adminBoost.free', {locale: $lang})
                    : $_('bookingActions.adminBoost.paid', {locale: $lang, values: {fee}})}
            </Dialog.Title>
            <Dialog.Description>
                <span class="flex flex-col gap-3 py-2 text-left" data-testid="admin-boost-dialog">
                    <span>{$_('bookingActions.adminBoost.moves', {locale: $lang})}</span>
                    {#if ahead != null}
                        <span data-testid="admin-boost-overtakes">{$_('bookingActions.adminBoost.overtakes', {locale: $lang, values: {n: ahead}})}</span>
                    {/if}
                    <span class="font-medium text-foreground">
                        {mode === "free"
                            ? $_('bookingActions.adminBoost.costFree', {locale: $lang})
                            : $_('bookingActions.adminBoost.costPaid', {locale: $lang, values: {fee}})}
                    </span>
                    {#if slots?.slotsLeft != null && slots.slotCap != null}
                        <span data-testid="admin-boost-slots">
                            {$_('bookingActions.priority.slotsLeft', {locale: $lang, values: {left: slots.slotsLeft, cap: slots.slotCap}})}
                        </span>
                    {/if}
                </span>
            </Dialog.Description>
        </Dialog.Header>
        <Button on:click={boost} disabled={submitting || done || slots?.eligible !== true} data-testid="admin-boost-confirm">
            {#if submitting}
                <LucideLoader class="mr-2 h-4 w-4 animate-spin"/>
            {/if}
            {mode === "free"
                ? $_('bookingActions.adminBoost.free', {locale: $lang})
                : $_('bookingActions.adminBoost.confirmPaid', {locale: $lang, values: {fee}})}
        </Button>
    </Dialog.Content>
</Dialog.Root>
