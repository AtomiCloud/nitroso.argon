<script lang="ts">
    import FilterBar from "$lib/components/complex/FilterBar.svelte";
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    import Page from "$lib/components/complex/page.svelte";
    import type {DiscountPrincipalRes, DiscountRecordRes} from "$lib/api/core/data-contracts";
    import type {ProblemDetails} from "../../errors/problem_details";
    import {Res} from "$lib/core/result";
    import {api, problem} from "../../store";
    import Loader from "$lib/components/complex/loader.svelte";
    import {page} from "$app/stores";
    import {invalidateAll} from "$app/navigation";
    import {onDestroy} from "svelte";
    import {applyFilters, restoreTypedFilters, setTypedFilters} from "$lib/typed-filters";

    //@ts-ignore
    import * as Card from "$lib/components/ui/card";

    //@ts-ignore
    import * as Select from "$lib/components/ui/select";
    import type {Selected} from "bits-ui";
    import {FilePieChart, LucideTicket, Puzzle} from "lucide-svelte";
    import type {PageData, Snapshot} from "./$types";
    import {DISCOUNT_MATCH_MODE, DISCOUNT_STATUS, DISCOUNT_TYPE} from "./status";
    import {Input} from "$lib/components/ui/input";
    import {Badge} from "$lib/components/ui/badge";
    import CreateDiscounts from "$lib/components/entities/Discounts/CreateDiscounts.svelte";
    import {Switch} from "$lib/components/ui/switch";
    import {toResult} from "$lib/utility";
    import {toast} from "svelte-sonner";
    import UpdateDiscounts from "$lib/components/entities/Discounts/UpdateDiscounts.svelte";
    import DeleteDiscounts from "$lib/components/entities/Discounts/DeleteDiscounts.svelte";
    import {parse} from "date-fns";
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatNumber, formatCalendarDate, formatClockTime, formatEventDateTime} from "$lib/i18n";

    export let data: PageData;

    $: discounts = (Res.fromSerial<DiscountPrincipalRes[], ProblemDetails>(data.result)
        .match({
            ok: (a: DiscountPrincipalRes[]): DiscountPrincipalRes[] => {
                problem.set(null)
                return a.reverse();
            },
            err: (e) => {
                console.error(e);
                problem.set(e);
                return null as never;
            }
        }) as Promise<DiscountPrincipalRes[]>);


    // what is typed here is never part of the address
    let search = "";
    export const snapshot: Snapshot<string> = {
        capture: () => search,
        restore: (kept) => {
            search = kept;
            restoreTypedFilters({discount: kept});
        },
    };
    onDestroy(() => setTypedFilters({discount: ""}));
    let discountType = $page.url.searchParams.get("discountType") ?? "";
    let matchMode = $page.url.searchParams.get("matchMode") ?? "";
    let disabled = $page.url.searchParams.get("disabled") ?? "";

    let discountTypeSelect: Selected<string> | undefined = DISCOUNT_TYPE[discountType];
    let matchModeSelect: Selected<string> | undefined = DISCOUNT_MATCH_MODE[matchMode];
    let disabledSelect: Selected<string> | undefined = DISCOUNT_STATUS[disabled];

    // Keep the closed-trigger labels localized for deep-linked / language-switched
    // state; the menu items are already translated but `Selected.label` defaults
    // to the English constant.
    $: if (discountTypeSelect?.value) {
        const translated = $_(`status.discountType.${discountTypeSelect.value}`, { locale: $lang });
        if (discountTypeSelect.label !== translated) discountTypeSelect = { ...discountTypeSelect, label: translated };
    }
    $: if (matchModeSelect?.value) {
        const translated = $_(`status.discountMode.${matchModeSelect.value}`, { locale: $lang });
        if (matchModeSelect.label !== translated) matchModeSelect = { ...matchModeSelect, label: translated };
    }
    $: if (disabledSelect?.value) {
        const translated = $_(`status.discountEnabled.${disabledSelect.value}`, { locale: $lang });
        if (disabledSelect.label !== translated) disabledSelect = { ...disabledSelect, label: translated };
    }

    function discountTypeChange(s: Selected<string> | undefined) {
        discountTypeSelect = s;
        triggerSearch();
    }

    function matchModeChange(s: Selected<string> | undefined) {
        matchModeSelect = s;
        triggerSearch();
    }

    function disableChange(s: Selected<string> | undefined) {
        disabledSelect = s;
        triggerSearch();
    }


    function triggerSearch() {
        const mm = matchModeSelect?.value ?? ""
        const dt = discountTypeSelect?.value ?? ""
        const ds = disabledSelect?.value ?? ""
        applyFilters($page.url, new URLSearchParams({discountType: dt, matchMode: mm, disabled: ds}).toString(), {discount: search});
    }

    // compact chips for the slot matchers a discount carries, mirroring the
    // /costs policy rows; empty = the discount applies to every slot
    function matcherChips(r: DiscountRecordRes, zone: string | null): {text: string; at?: string; reserve?: string}[] {
        const chips: string[] = [];
        let eventChip: {text: string; at?: string; reserve?: string} | undefined;
        if (r.matchDate) chips.push(formatCalendarDate(parse(r.matchDate, "dd-MM-yyyy", new Date()), $lang));
        if (r.matchTime) chips.push(formatClockTime(r.matchTime, $lang));
        if (r.matchDayOfWeek) chips.push($_(`stats.days.${r.matchDayOfWeek.toLowerCase()}`, { locale: $lang }));
        if (r.matchDirection) {
            chips.push($_(r.matchDirection === "WToJ" ? 'bookings.list.woodlandsToJb' : 'bookings.list.jbToWoodlands', { locale: $lang }));
        }
        if (r.leadTimeAtLeastHours != null) {
            chips.push($_('discounts.matchers.leadAtLeast', { locale: $lang, values: { hours: r.leadTimeAtLeastHours } }));
        }
        const count = chips.length;
        if (r.effectiveAt != null || r.expiresAt != null) {
            const from = r.effectiveAt == null ? "" : formatEventDateTime(r.effectiveAt, $lang, zone);
            const to = r.expiresAt == null ? "" : formatEventDateTime(r.expiresAt, $lang, zone);
            if (from !== "" && to !== "") chips.push(`${from} → ${to}`);
            else if (from !== "") chips.push($_('admin.costs.policies.fromDate', { locale: $lang, values: { date: from } }));
            else chips.push($_('admin.costs.policies.untilDate', { locale: $lang, values: { date: to } }));
        }
        if (chips.length > count) eventChip = {
            text: chips.pop()!, at: r.effectiveAt ?? r.expiresAt ?? undefined,
            reserve: reserveEventTime([
                r.effectiveAt ? formatEventDateTime(r.effectiveAt, $lang, null) : '',
                r.expiresAt ? formatEventDateTime(r.expiresAt, $lang, null) : '',
            ].filter(Boolean).join(' → '), 2),
        };
        return [...chips.map(text => ({text})), ...(eventChip ? [eventChip] : [])];
    }

    function displayDiscount(record: DiscountRecordRes): string {
        if (record.type === "Percentage") {
            return `${formatNumber(record.amount * 100, $lang, {maximumFractionDigits: 1})}%`
        }
        return formatMoney(record.amount, $lang)
    }

    const loadingTracker: Record<string, boolean> = {}

    const onChange = (current: DiscountPrincipalRes) => async (e: boolean) => {

        loadingTracker[current!.id] = true;

        await toResult(() => $api.vDiscountUpdate(current.id, "1.0", {
            record: {
                ...current.record
            },
            target: {
                ...current.target
            },
            status: {
                ...current.status,
                disabled: !e
            }
        }), $_('discounts.list.updateError', { locale: $lang })).match({
            ok: ok => {
                toast.info(ok.status.disabled
                    ? $_('discounts.list.disabledToast', { locale: $lang })
                    : $_('discounts.list.enabledToast', { locale: $lang }));
                invalidateAll();
            },
            err: (e) => {
                console.error(e);
                toast.error(e.detail ?? e.type);
            }
        })
        loadingTracker[current.id] = false;
    }

</script>

<div class="flex flex-col">
    <div class="flex flex-col gap-4 w-11/12 max-w-[1200px] mx-auto my-12">
        <FilterBar>
            <Input slot="search" placeholder={$_('actions.search', { locale: $lang })} bind:value={search} on:input={triggerSearch}/>
            <Select.Root bind:selected={disabledSelect} onSelectedChange={disableChange}>
                <Select.Trigger class="w-full">
                    <FilePieChart class="mr-2 h-4 w-4"/>
                    <Select.Value placeholder={$_('fields.status', { locale: $lang })}/>
                </Select.Trigger>
                <Select.Content>
                    <Select.Item value="">{$_('discounts.list.none', { locale: $lang })}</Select.Item>
                    {#each Object.entries(DISCOUNT_STATUS) as [, val]}
                        <Select.Item value={val.value}>{$_(`status.discountEnabled.${val.value}`, { locale: $lang })}</Select.Item>
                    {/each}
                </Select.Content>
            </Select.Root>
            <Select.Root bind:selected={discountTypeSelect} onSelectedChange={discountTypeChange}>
                <Select.Trigger class="w-full">
                    <LucideTicket  class="mr-2 h-4 w-4"/>
                    <Select.Value placeholder={$_('discounts.list.discountType', { locale: $lang })}/>
                </Select.Trigger>
                <Select.Content>
                    <Select.Item value="">{$_('discounts.list.none', { locale: $lang })}</Select.Item>
                    {#each Object.entries(DISCOUNT_TYPE) as [, val]}
                        <Select.Item value={val.value}>{$_(`status.discountType.${val.value}`, { locale: $lang })}</Select.Item>
                    {/each}
                </Select.Content>
            </Select.Root>

            <Select.Root bind:selected={matchModeSelect} onSelectedChange={matchModeChange}>
                <Select.Trigger class="w-full">
                    <Puzzle class="mr-2 h-4 w-4"/>
                    <Select.Value placeholder={$_('discounts.list.matchMode', { locale: $lang })}/>
                </Select.Trigger>
                <Select.Content>
                    <Select.Item value="">{$_('discounts.list.none', { locale: $lang })}</Select.Item>
                    {#each Object.entries(DISCOUNT_MATCH_MODE) as [, val]}
                        <Select.Item value={val.value}>{$_(`status.discountMode.${val.value}`, { locale: $lang })}</Select.Item>
                    {/each}
                </Select.Content>
            </Select.Root>
            <svelte:fragment slot="actions"><CreateDiscounts/></svelte:fragment>
        </FilterBar>
        {#await discounts}
            <Loader/>
        {:then ds}
            <Page notFoundMessage={$_('discounts.list.notFound', { locale: $lang })} empty={ds.length === 0}>
                <div class="flex flex-col gap-4 my-4">
                    {#each ds as d}
                        <Card.Root>
                            <Card.Header class="bg-muted">
                                <div class="flex justify-between">
                                    <div>
                                        <Card.Title>{d.record.name}</Card.Title>
                                        <Card.Description>{d.record.description}</Card.Description>
                                    </div>
                                    <div class="flex items-center">
                                        <Badge>{d.record?.type ? $_(`status.discountType.${d.record.type}`, { locale: $lang }) : ''}</Badge>
                                    </div>
                                </div>
                            </Card.Header>
                            <Card.Content>
                                <div class="flex gap-8 justify-between mt-4">
                                    <div>
                                        <div class="text-lg my-4">
                                            {$_('discounts.list.providesDiscount', { locale: $lang, values: { amount: displayDiscount(d.record) } })}
                                        </div>

                                        {#if matcherChips(d.record, $viewerTz).length > 0}
                                            <div class="flex gap-2 items-center flex-wrap my-2">
                                                {#each matcherChips(d.record, $viewerTz) as chip}
                                                    <Badge variant="outline">{#if chip.at}<EventTime value={chip.at} reserve={chip.reserve ?? chip.text}>{chip.text}</EventTime>{:else}{chip.text}{/if}</Badge>
                                                {/each}
                                            </div>
                                        {/if}

                                        <div class="flex gap-4 items-center flex-wrap">
                                            {#each d.target.matches as m, i }
                                                <div class="flex gap-2 my-2 items-center border p-2 rounded-lg">
                                                    {m.matchType ? $_(`status.discountMatchType.${m.matchType}`, { locale: $lang }) : ''}
                                                    <Badge>{m.value}</Badge>
                                                </div>
                                                <div>
                                                    {#if i !== d.target.matches.length - 1}
                                                        {d.target.matchMode === "All" ? $_('discounts.list.and', { locale: $lang }) : $_('discounts.list.or', { locale: $lang })}
                                                    {/if}
                                                </div>
                                            {/each}
                                        </div>
                                    </div>
                                    <div class="flex flex-col justify-center gap-4">
                                        <div class="flex justify-center flex-col items-center">
                                            <Switch disabled={loadingTracker[d.id]} checked={!d.status.disabled}
                                                    onCheckedChange={onChange(d)}/>
                                        </div>
                                        <div>
                                            <UpdateDiscounts discount={d}/>
                                            <DeleteDiscounts discount={d}/>
                                        </div>
                                    </div>
                                </div>
                            </Card.Content>
                        </Card.Root>
                    {/each}
                </div>
            </Page>
        {/await}

    </div>
</div>
