<script lang="ts">
    import {page} from "$app/stores";
    import {preloadCode} from "$app/navigation";

    //@ts-ignore
    import * as Select from "$lib/components/ui/select";
    //@ts-ignore
    import * as Popover from "$lib/components/ui/popover";
    //@ts-ignore
    import * as ToggleGroup from "$lib/components/ui/toggle-group";
    import {api, problem} from "../../../store";
    import type {CreateDiscountReq, PassengerPrincipalRes} from "$lib/api/core/data-contracts";
    import {type SafeParseError, z, type ZodIssue} from "zod";
    import {onMount, tick} from "svelte";
    import {addMonths, format, parse} from "date-fns";
    import {Badge} from "$lib/components/ui/badge";
    import Validation from "$lib/components/core/Validation.svelte";
    import {cn} from "$lib/utils";
    import {type DateValue, getLocalTimeZone, parseDate} from "@internationalized/date";
    import AdvanceCalendar from "$lib/components/custom/calendar/AdvanceCalendar.svelte";
    import {ArrowLeftRight, CalendarIcon} from "lucide-svelte";
    import {Button} from "$lib/components/ui/button";
    import {Input} from "$lib/components/ui/input";
    import type {PageData} from "./$types";
    import type {Selected} from "bits-ui";
    import {Checkbox} from "$lib/components/ui/checkbox";
    import {Label} from "$lib/components/ui/label";
    import {Separator} from "$lib/components/ui/separator";
    import {Switch} from "$lib/components/ui/switch";
    //@ts-ignore
    import * as Card from "$lib/components/ui/card";
    import {Zap} from "lucide-svelte";
    import PurchaseBooking from "$lib/components/entities/Bookings/PurchaseBooking.svelte";
    import {bookingFor, standingBookings} from "$lib/components/entities/Bookings/active-bookings";
    import {discountSteps, priceQuote} from "$lib/api/cost";
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatNumber, formatClockTime, formatCalendarDate} from "$lib/i18n";
    import LivePricingRefresh from "$lib/components/entities/Costs/LivePricingRefresh.svelte";
    import {Hourglass} from "lucide-svelte";
    import {indexSchedule, loadTimetables, notSoldTimes, tripReleaseLabel} from "$lib/release";

    export let data: PageData;

    const emptyPassenger: PassengerPrincipalRes = {
        id: "",
        fullName: "",
        gender: "",
        passportExpiry: format(new Date(), "dd-MM-yyyy"),
        passportNumber: "",
    }

    // Util
    function toNativeDate(date: string) {
        return parse(date, "dd-MM-yyyy", new Date());
    }

    let date = $page.url.searchParams.get("date");
    let direction = $page.url.searchParams.get("direction");
    let time = $page.url.searchParams.get("time");
    let userId = $page.url.searchParams.get("userId");

    // Page data is already a resolved serialized result. Keep it synchronous
    // so 30-second quote refreshes update the displayed cost without tearing
    // down the form, confirmation dialog, or focused mobile input.
    $: purchaseData = data.result[0] === "ok" ? data.result[1] : null;
    $: if (data.result[0] === "ok") {
        problem.set(null);
    } else {
        console.error(data.result[1]);
        problem.set(data.result[1][0]);
    }

    // ---- priority queue opt-in (only offered when zinc says we're eligible) ----
    $: eligibility = data.eligibility;
    let priorityOptIn = false;
    // gate the purchase on covering the priority fee too, so the follow-up
    // prioritize call can never fail on balance right after a purchase
    // a null fee (percent rule, unknowable pre-booking) hides the opt-in — the
    // balance gate below could not be computed
    $: priorityOffered = eligibility.eligible && eligibility.fee != null;
    $: priorityFee = priorityOptIn && priorityOffered ? (eligibility.fee ?? 0) : 0;

    function signedDelta(delta: number): string {
        const sign = delta >= 0 ? "+" : "−";
        return `${sign}${formatMoney(Math.abs(delta), $lang)}`;
    }

    let passenger = {
        fullName: "",
        gender: "",
        passportNumber: "",
        passportExpiry: new Date(),
    }

    $: passengerSchema = z.object({
        fullName: z.string()
            .min(1, $_('bookings.purchase.fullNameMin', { locale: $lang }))
            .max(512, $_('bookings.purchase.fullNameMax', { locale: $lang }))
            .regex(/^[a-zA-Z @./',\-`*]+$/, $_('bookings.purchase.fullNameRegex', { locale: $lang })),
        gender: z.enum(['M', 'F']),
        passportNumber: z.string()
            .regex(/^([a-zA-Z0-9]+)$/, $_('bookings.purchase.passportNumberRegex', { locale: $lang }))
            .min(1, $_('bookings.purchase.passportNumberMin', { locale: $lang }))
            .max(20, $_('bookings.purchase.passportNumberMax', { locale: $lang })),
        passportExpiry: z.date()
            .min(addMonths(toNativeDate(date), 6), $_('bookings.purchase.passportExpiryMin', { locale: $lang }))
    }).required();

    let bindDate: DateValue | undefined = undefined;

    function onDateChange(v: DateValue) {
        passenger.passportExpiry = v.toDate(getLocalTimeZone());
        onChange("passportExpiry")()
    }

    // always listed, so a buyer whose confirmation never opened sees the booking
    $: standing = standingBookings(data.booked);
    $: existing = bookingFor(data.booked, passenger.passportNumber);

    let errors: ZodIssue[] = [];

    let taints: Record<string, boolean> = {}

    const onChange = (path: string) => async () => {
        await tick();
        taints[path] = true;
        validate();
    }

    function validate() {
        const r = passengerSchema.safeParse(passenger);

        if (!r.success) {
            const e = r as SafeParseError<CreateDiscountReq>;
            errors = e.error.errors;
        } else {
            errors = [];
        }
    }

    // Re-run validation whenever the locale-rebuilt schema changes, so an error
    // already on screen re-renders in the new language after a no-reload language
    // switch (AC5). Guarded on taints so it never surfaces errors before the user
    // has interacted.
    $: revalidateOnLocale(passengerSchema);

    function revalidateOnLocale(_schema: typeof passengerSchema) {
        if (Object.keys(taints).length === 0) return;
        validate();
    }

    let submitting = false;

    function passengerChange(s: Selected<PassengerPrincipalRes>) {


        passenger.passportExpiry = toNativeDate(s.value.passportExpiry);
        bindDate = parseDate(format(passenger.passportExpiry, "yyyy-MM-dd"));
        passenger.passportNumber = s.value.passportNumber;
        passenger.fullName = s.value.fullName;
        passenger.gender = s.value.gender;
        onChange("passportExpiry")()
        onChange("passportNumber")()
        onChange("fullName")()
        onChange("gender")()

        checked = false;

    }

    async function reset() {
        passenger = {
            fullName: "",
            gender: "",
            passportNumber: "",
            passportExpiry: new Date(),
        };
        taints = {};
    }

    let checked = false;

    function allowSavePassenger(ps: PassengerPrincipalRes[], p: { passportNumber: string }) {
        return ps.every(x => x.passportNumber !== p.passportNumber);
    }

    $: displayDate = formatCalendarDate(toNativeDate(date), $lang);
    $: displayTime = formatClockTime(time, $lang);
    // On an open date whose train KTMB does not list, zinc refuses the purchase:
    // say so instead of promising to buy.
    let notRunning = false;
    // the same on a date KTMB has not opened, for a train it never runs on that weekday
    let notSold = false;

    // ---- pre-order notice: KTMB has not released this date/time yet ----
    // Informational only — purchase stays allowed. Client-side only (onMount never runs
    // during SSR); if the schedule call fails we stay quiet and show nothing.
    let awaitingRelease = false;
    // Fetch the confirmation page's code up front: a release that lands while
    // this page is open removes the files the tab would otherwise need.
    onMount(() => {
        preloadCode("/bookings/purchase/success").catch(() => {});
    });
    onMount(async () => {
        if (!date || !time || !direction) return;
        try {
            const [r, timetables] = await Promise.all([$api.vScheduleRangeDetail(date, date, "1"), loadTimetables($api)]);
            const label = tripReleaseLabel({date, time, direction}, indexSchedule(r.data), timetables);
            awaitingRelease = label === "awaiting";
            notRunning = label === "not-running";
            if (awaitingRelease) {
                const day = await $api.vScheduleDetail(date, "1");
                notSold = notSoldTimes(day.data, direction).includes(time);
            }
        } catch (e) {
            console.error(e);
        }
    });

    $: displayDirection = direction === "JToW"
        ? $_('bookings.purchase.directionJToW', { locale: $lang })
        : $_('bookings.purchase.directionWToJ', { locale: $lang });
</script>

<LivePricingRefresh/>

<div class="flex flex-col">
    <div class="flex flex-col gap-4 w-11/12 max-w-[1200px] mx-auto my-12">
        <div class="flex flex-col gap-4 mb-12">
            <h1 class="text-2xl text-center md:text-start">{$_('bookings.purchase.title', { locale: $lang })}</h1>
            <div class="flex gap-4 items-center flex-wrap justify-center md:justify-start">
                <h2 class="text-md text-muted-foreground">{displayDate}</h2>
                <h2 class="text-md text-muted-foreground">{displayTime}</h2>
                <Badge>  {displayDirection}</Badge>
            </div>
        </div>

        {#if notRunning || notSold}
            <div role="status" class="flex flex-col items-start gap-1 rounded-md border border-amber-300 bg-amber-50 p-4 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100" data-testid="not-running">
                <div class="font-semibold">{$_(notSold ? 'bookings.release.notSoldTitle' : 'bookings.release.notRunningTitle', { locale: $lang })}</div>
                <a class="inline-flex min-h-11 items-center text-sm underline" href="/schedules?date={date}&direction={direction}">{$_('bookings.release.notRunningOther', { locale: $lang })}</a>
            </div>
        {/if}
        {#if awaitingRelease && !notSold}
            <div role="status" class="flex items-start gap-3 rounded-md border border-sky-300 bg-sky-50 p-4 text-sky-900 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-100">
                <Hourglass class="h-5 w-5 mt-0.5 shrink-0"/>
                <div class="flex flex-col gap-1">
                    <div class="font-semibold">{$_('bookings.release.noticeTitle', { locale: $lang })}</div>
                    <div class="text-sm">{$_('bookings.release.noticeBody', { locale: $lang })}</div>
                </div>
            </div>
        {/if}

        {#if standing.length > 0}
            <div role="status" class="flex flex-col items-start gap-1 rounded-md border border-green-300 bg-green-50 p-4 text-green-900 dark:border-green-700 dark:bg-green-950 dark:text-green-100">
                <div class="font-semibold">{$_('bookings.purchase.standingTitle', { locale: $lang })}</div>
                {#each standing as b (b.id)}
                    <a class="text-sm underline" href="/bookings/{b.id}">{b.passenger.fullName}</a>
                {/each}
            </div>
        {/if}

        {#if purchaseData != null}
            {@const [ps, cost] = purchaseData}
            {#if ps.length > 0}
                <div class="flex flex-col gap-1.5 my-4">
                    <h1 class="my-4 text-lg">{$_('bookings.purchase.selectExistingPassenger', { locale: $lang })}</h1>
                    <Select.Root onSelectedChange={passengerChange}>
                        <Select.Trigger class="w-full lg:max-w-60">
                            <ArrowLeftRight class="mr-2 h-4 w-4"/>
                            <Select.Value placeholder={$_('bookings.purchase.passenger', { locale: $lang })}/>
                        </Select.Trigger>
                        <Select.Content>
                            <Select.Item value={emptyPassenger}>{$_('bookings.purchase.none', { locale: $lang })}</Select.Item>
                            {#each ps as p}
                                <Select.Item value={p}>{p.fullName}</Select.Item>
                            {/each}
                        </Select.Content>
                    </Select.Root>
                </div>
            {/if}

            <div class="flex flex-col gap-1.5">
                <h1 class="my-4 text-lg">{$_('bookings.purchase.passengerDetails', { locale: $lang })}</h1>
                <Validation {errors} {taints} path="fullName">
                    <Input
                            placeholder={$_('bookings.purchase.fullNamePlaceholder', { locale: $lang })}
                            bind:value={passenger.fullName}
                            on:input={onChange("fullName")}
                    />
                </Validation>
                <Validation {errors} {taints} path="passportNumber">
                    <Input
                            placeholder={$_('bookings.purchase.passportNumberPlaceholder', { locale: $lang })}
                            bind:value={passenger.passportNumber}
                            on:input={onChange("passportNumber")}
                    />
                </Validation>
                <div class="flex gap-2 justify-between">
                    <Validation classNames="flex-1" {errors} {taints} path="passportExpiry">

                        <Popover.Root>
                            <Popover.Trigger asChild let:builder>
                                <Button
                                        variant="outline"
                                        class={cn(
        "w-full justify-start text-center font-normal",!bindDate && "text-muted-foreground")}
                                        builders={[builder]}
                                >
                                    <CalendarIcon class="mr-2 h-4 w-4"/>
                                    {bindDate ? formatCalendarDate(bindDate.toDate(getLocalTimeZone()), $lang) : $_('bookings.purchase.passportExpiry', { locale: $lang })}
                                </Button>
                            </Popover.Trigger>
                            <Popover.Content class="w-auto p-0" align="start">
                                <AdvanceCalendar years={50} after={true} bind:value={bindDate}
                                                 onValueChange={onDateChange}/>
                            </Popover.Content>
                        </Popover.Root>
                    </Validation>
                    <Validation {errors} {taints} path="gender">
                        <ToggleGroup.Root type="single" bind:value={passenger.gender}
                                          onValueChange={onChange("gender")}>
                            <ToggleGroup.Item value='M' aria-label={$_('bookings.purchase.male', { locale: $lang })}>M</ToggleGroup.Item>
                            <ToggleGroup.Item value='F' aria-label={$_('bookings.purchase.female', { locale: $lang })}>F</ToggleGroup.Item>
                        </ToggleGroup.Root>
                    </Validation>
                </div>
                {#if allowSavePassenger(ps, passenger)}
                    <div class="flex items-center space-x-2">
                        <Checkbox id="terms" bind:checked/>
                        <Label
                                for="terms"
                                class="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                        >
                            {$_('bookings.purchase.savePassenger', { locale: $lang })}
                        </Label>
                    </div>
                {/if}
                <Separator class="my-8"/>
                <!-- itemized breakdown from GET Cost/summary for THIS booking
                     spec — shown price always matches the charged price -->
                <div class="flex justify-between items-center">
                    <div class="font-bold text-lg">{$_('bookings.purchase.bookingCost', { locale: $lang })}</div>
                    <div class="font-bold text-lg">
                        {formatMoney(cost.baseCost, $lang)}
                    </div>
                </div>
                {#each cost.policyLines ?? [] as line}
                    <div class="flex justify-between items-center my-1 text-sm">
                        <div class="font-light">{line.name}</div>
                        <div class="font-light">{signedDelta(line.delta)}</div>
                    </div>
                {/each}
                {#if (cost.policyLines ?? []).length > 0}
                    <Separator class="my-2"/>
                    <div class="flex justify-between items-center">
                        <div class="font-semibold">{$_('bookings.purchase.subtotal', { locale: $lang })}</div>
                        <div class="font-semibold">{formatMoney(cost.subtotal, $lang)}</div>
                    </div>
                {/if}
                <Separator class="my-2"/>
                <!-- each discount shows the pre-discount amount struck out
                     next to the discounted result — the strikeout is the
                     DISCOUNT signature (policy lines above stay plain) -->
                {#each discountSteps(cost.subtotal, cost.final, cost.discounts) as step}
                    <div class="flex justify-between items-center my-2">
                        <div class="flex flex-col">
                            <div class="font-semibold">{step.discount.name}</div>
                            <div class="text-xs font-light">{step.discount.description}</div>
                        </div>
                        <div class="flex flex-col items-end">
                            <div class="font-light text-lg">
                                {#if step.discount.type === "Flat"}
                                    −{formatMoney(step.discount.amount, $lang)}
                                {:else}
                                    −{formatNumber(step.discount.amount * 100, $lang)}%
                                {/if}
                            </div>
                            <div class="text-sm">
                                <span class="line-through text-muted-foreground">{formatMoney(step.before, $lang)}</span>
                                {formatMoney(step.after, $lang)}
                            </div>
                        </div>
                    </div>
                {/each}
                {#if (cost.discounts ?? []).length > 0 }
                    <Separator class="my-4"/>
                {/if}
                <div class="flex justify-end items-center">
                    <div class="font-bold text-lg">
                        {formatMoney(cost.final, $lang)}
                    </div>
                </div>

                {#if priorityOffered}
                    <!-- priority queue opt-in -->
                    <Card.Root class="my-4">
                        <Card.Content class="pt-6">
                            <div class="flex items-center justify-between gap-4">
                                <div class="flex items-start gap-3">
                                    <Zap class="h-5 w-5 mt-0.5 text-amber-500 shrink-0"/>
                                    <div class="flex flex-col gap-1">
                                        <div class="font-semibold">{$_('bookings.purchase.priorityTitle', { locale: $lang })}</div>
                                        <div class="text-sm text-muted-foreground">
                                            {#if eligibility.free === true}
                                                {$_('bookings.purchase.priorityBodyFree', { locale: $lang })}
                                            {:else}
                                                {$_('bookings.purchase.priorityBody', { locale: $lang, values: { fee: formatMoney(eligibility.fee ?? 0, $lang) } })}
                                            {/if}
                                        </div>
                                        {#if eligibility.slotsLeft != null && eligibility.slotCap != null}
                                            <div class="text-sm text-muted-foreground">
                                                {$_('bookingActions.priority.slotsLeft', { locale: $lang, values: { left: eligibility.slotsLeft, cap: eligibility.slotCap } })}
                                            </div>
                                        {/if}
                                    </div>
                                </div>
                                <Switch bind:checked={priorityOptIn}
                                        aria-label={$_('bookings.purchase.priorityTitle', { locale: $lang })}/>
                            </div>
                            {#if priorityOptIn}
                                <div class="flex justify-between items-center mt-4 text-sm">
                                    <div>{$_('bookings.purchase.priorityLine', { locale: $lang })}</div>
                                    <!-- free boost (zinc PR #37): show "Free" instead of "+S$0.00" -->
                                    {#if eligibility.free === true}
                                        <div>{$_('bookings.purchase.priorityFree', { locale: $lang })}</div>
                                    {:else}
                                        <div>+{formatMoney(eligibility.fee ?? 0, $lang)}</div>
                                    {/if}
                                </div>
                                <div class="flex justify-between items-center mt-1 font-semibold">
                                    <div>{$_('bookings.purchase.totalWithPriority', { locale: $lang })}</div>
                                    <div>{formatMoney(cost.final + (eligibility.fee ?? 0), $lang)}</div>
                                </div>
                            {/if}
                        </Card.Content>
                    </Card.Root>
                {/if}

                <div class="my-6 w-full flex justify-between ">
                    <div class="flex flex-col gap-2">
                        {#if existing}
                            <div role="status" class="flex flex-col items-start gap-2 max-w-md mr-4">
                                <div class="font-semibold">{$_('bookings.purchase.alreadyBookedTitle', { locale: $lang })}</div>
                                <div class="text-sm text-muted-foreground">{$_('bookings.purchase.alreadyBookedBody', { locale: $lang })}</div>
                                <Button href="/bookings/{existing.id}">{$_('bookings.purchase.alreadyBookedView', { locale: $lang })}</Button>
                            </div>
                        {:else if !(notRunning || notSold)}
                        <PurchaseBooking
                                {errors}
                                {taints}
                                {checked} {passenger} {direction} {userId} {date} {time}
                                wallet={$page.data.user?.wallet?.usable ?? 0}
                                cost={cost.final}
                                quote={priceQuote(cost)}
                                priority={priorityOptIn && priorityOffered}
                                priorityFee={priorityFee}
                        />
                        {/if}
                        <div class="{($page.data.user?.wallet?.usable ?? 0) >= cost.final + priorityFee ? 'opacity-0': '' } text-left">
                            <div class="text-sm text-red-500">{$_('bookings.purchase.insufficientBalance', { locale: $lang })}</div>
                        </div>
                    </div>

                    <div class="flex flex-col items-center">
                        <div class="text-lg font-semibold">
                            {formatMoney($page.data.user?.wallet?.usable ?? 0, $lang)}</div>
                        <div class="text-sm font-light">{$_('bookings.purchase.yourBalance', { locale: $lang })}</div>
                        <div class="text-sm font-light {($page.data.user?.wallet?.usable ?? 0) >= cost.final + priorityFee ? 'hidden': '' }">

                            <a id="deposit-link" class="underline text-blue-500 hover:text-sky-500"
                               href="/wallets/deposit">{$_('bookings.purchase.depositNow', { locale: $lang })}</a>
                            <script>
                                window.addEventListener('load', (event) => {
                                    document.getElementById('deposit-link').addEventListener('click', () => {
                                        window?.fathom?.trackEvent('Deposit');
                                    });
                                });
                            </script>
                        </div>
                    </div>
                </div>

            </div>
        {/if}
    </div>
</div>
