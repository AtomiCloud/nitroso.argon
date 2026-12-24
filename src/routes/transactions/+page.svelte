<script lang="ts">
    import FilterBar from "$lib/components/complex/FilterBar.svelte";
    import Page from "$lib/components/complex/page.svelte";
    import type {TransactionPrincipalRes} from "$lib/api/core/data-contracts";
    import type {ProblemDetails} from "../../errors/problem_details";
    import {Res} from "$lib/core/result";
    import {problem} from "../../store";
    import Loader from "$lib/components/complex/loader.svelte";
    import {Input} from "$lib/components/ui/input";
    import {page} from "$app/stores";
    import {onDestroy} from "svelte";
    import {applyFilters, restoreTypedFilters, setTypedFilters} from "$lib/typed-filters";
    import {_} from "svelte-i18n";
    import {lang, formatMoney} from "$lib/i18n";
    import MovementRow from '$lib/components/entities/Wallets/ActivityRow.svelte';
    import {activityRow} from '$lib/components/entities/Wallets/recent-activity';

    //@ts-ignore
    import * as Select from "$lib/components/ui/select";

    import DateRangePicker from "$lib/components/complex/DateRangePicker.svelte";
    import type {DateRange, Selected} from "bits-ui";
    import {CalendarDate, type DateValue} from "@internationalized/date";
    import {TRANSACTION_TYPES} from "./transaction_type.js";
    import {ArrowLeftRight} from "lucide-svelte";
    import type {PageData, Snapshot} from "./$types";
    import {format, parse} from "date-fns";
    import {transactionPageHref} from './pagination';

    export let data: PageData;
    const session: any = $page.data.session;
    $: adminView = session?.roles?.includes('admin') ?? false;

    // Util
    function toCalDate(s: string): DateValue | undefined {
        if (s == "") return undefined;
        const [d, m, y] = s.split("-");
        return new CalendarDate(parseInt(y), parseInt(m), parseInt(d));
    }

    function toZincDate(s?: DateValue): string {
        if (s == null) return "";
        const t = parse(s.toString(), "yyyy-MM-dd", new Date())
        return format(t, "dd-MM-yyyy");
    }

    $: transactions = (Res.fromSerial<TransactionPrincipalRes[], ProblemDetails>(data.result)
        .match({
            ok: (a: TransactionPrincipalRes[]): TransactionPrincipalRes[] => {
                problem.set(null)
                return a;
            },
            err: (e) => {
                console.error(e);
                problem.set(e);
                return null as never;
            }
        }) satisfies Promise<TransactionPrincipalRes[]>)

    // what is typed here is never part of the address
    let searchTerm = "";
    export const snapshot: Snapshot<string> = {
        capture: () => searchTerm,
        restore: (kept) => {
            searchTerm = kept;
            restoreTypedFilters({transaction: kept});
        },
    };
    onDestroy(() => setTypedFilters({transaction: ""}));
    $: userId = $page.url.searchParams.get('userId') || "";
    // Staff history can be another person's wallet or all users. Only show a balance for its owner.
    $: showOwnBalance = userId === $page.data.user?.principal?.id || (!userId && !session?.roles?.some((role: string) => role === 'admin' || role === 'field'));

    $: dateFilter = {
        start: toCalDate($page.url.searchParams.get("after") || ""),
        end: toCalDate($page.url.searchParams.get("before") || ""),
    } satisfies DateRange;

    $: transactionType = TRANSACTION_TYPES[$page.url.searchParams.get('transactionType') || ""] as Selected<string> | undefined;

    // Keep the closed-trigger label localized for deep-linked / language-switched
    // state; the menu items are already translated but `Selected.label` defaults
    // to the English constant.
    $: if (transactionType?.value) {
        const translated = $_(`status.transactionType.${transactionType.value}`, { locale: $lang });
        if (transactionType.label !== translated) transactionType = { ...transactionType, label: translated };
    }

    function dateFilterChange(d: DateRange) {
        dateFilter = d;
        triggerSearch();
    }

    function transactionTypeChange(t: Selected<string> | undefined) {
        transactionType = t;
        triggerSearch();
    }


    function triggerSearch() {
        const params = new URLSearchParams($page.url.searchParams);
        params.delete('page');
        for (const [key, value] of Object.entries({transactionType: transactionType?.value ?? '', userId, before: toZincDate(dateFilter.end), after: toZincDate(dateFilter.start)})) {
            if (value) params.set(key, value);
            else params.delete(key);
        }
        applyFilters($page.url, params.toString(), {transaction: searchTerm});
    }

</script>

<div class="flex flex-col">
    <div class="relative mx-auto mt-6 w-11/12 max-w-[1200px] overflow-hidden rounded-3xl bg-[#0f172a] px-5 py-7 text-white shadow-sm sm:px-7">
        <div class="pointer-events-none absolute -right-16 -top-24 h-56 w-56 rounded-full bg-[#f5b324]/20" aria-hidden="true"></div>
        <div class="relative flex flex-wrap items-center justify-between gap-6">
            <div class="flex items-center gap-3">
                <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#f5b324] text-[#0f172a]" aria-hidden="true"><ArrowLeftRight class="h-5 w-5"/></span>
                <h1 class="text-2xl font-semibold tracking-tight sm:text-3xl">{$_('transactions.list.title', { locale: $lang })}</h1>
            </div>
            {#if showOwnBalance}
            <div class="flex flex-col sm:items-end" data-testid="transaction-balance">
                <div class="text-xs text-white/70">{$_('fields.balance', { locale: $lang })}</div>
                <div class="mt-1 text-3xl font-bold tracking-tight tabular-nums">{formatMoney($page.data.user?.wallet?.usable ?? 0, $lang)}</div>
            </div>
            {/if}
        </div>
    </div>
    <div class="flex flex-col gap-4 w-11/12 max-w-[1200px] mx-auto my-8">
        <Input class="h-11" placeholder={$_('transactions.list.searchPlaceholder', { locale: $lang })} bind:value={searchTerm} on:input={triggerSearch}/>
        {#if session?.roles?.includes("admin")}
            <Input class="h-11" placeholder={$_('transactions.list.userIdPlaceholder', { locale: $lang })} bind:value={userId} on:input={triggerSearch}/>
        {/if}
        <FilterBar>
            <DateRangePicker
                    id="transaction-date-range"
                    zoneNote={$_('time.singaporeDates', {locale: $lang})}
                    onValueChange={dateFilterChange}
                    bind:value={dateFilter}
                    placeholder={$_('time.singaporeDatePlaceholder', { locale: $lang })}
                    numberOfMonths={1}
            />
            <Select.Root bind:selected={transactionType} onSelectedChange={transactionTypeChange}>
                <Select.Trigger class="w-full">
                    <ArrowLeftRight class="mr-2 h-4 w-4"/>
                    <Select.Value placeholder={$_('transactions.list.typePlaceholder', { locale: $lang })}/>
                </Select.Trigger>
                <Select.Content>
                    <Select.Item value="">{$_('transactions.list.typeNone', { locale: $lang })}</Select.Item>
                    {#each Object.entries(TRANSACTION_TYPES) as [, val]}
                        <Select.Item value={val.value}>{$_(`status.transactionType.${val.value}`, { locale: $lang })}</Select.Item>
                    {/each}
                </Select.Content>
            </Select.Root>

        </FilterBar>

        {#await transactions}
            <Loader/>
        {:then txs}
            <Page notFoundMessage={$_('transactions.list.emptyState', { locale: $lang })} empty={txs.length === 0}>

                <ul class="my-2 overflow-hidden rounded-3xl border bg-card text-card-foreground shadow-sm" aria-label={$_('transactions.list.title', {locale: $lang})} data-testid="transaction-history">
                    {#each txs as tx (tx.id)}
                        <li><MovementRow row={activityRow(tx, adminView)} rowTestId="transaction-row" showName/></li>
                    {/each}
                </ul>
            </Page>
            {#if data.pageNumber > 1 || data.hasMore}
                <nav class="my-6 flex flex-wrap items-center justify-center gap-3" aria-label={$_('transactions.list.pagination', {locale: $lang})} data-testid="transaction-pagination">
                    {#if data.pageNumber > 1}
                        <a class="inline-flex min-h-11 items-center rounded-xl border px-4 text-sm font-medium hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-500" href={transactionPageHref($page.url, data.pageNumber - 1)} rel="prev">{$_('transactions.list.previous', {locale: $lang})}</a>
                    {:else}
                        <span class="inline-flex min-h-11 items-center rounded-xl border px-4 text-sm text-muted-foreground" aria-disabled="true">{$_('transactions.list.previous', {locale: $lang})}</span>
                    {/if}
                    <span class="text-sm text-muted-foreground">{$_('transactions.list.pageLabel', {locale: $lang, values: {page: data.pageNumber}})}</span>
                    {#if data.hasMore}
                        <a class="inline-flex min-h-11 items-center rounded-xl border px-4 text-sm font-medium hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-500" href={transactionPageHref($page.url, data.pageNumber + 1)} rel="next">{$_('transactions.list.next', {locale: $lang})}</a>
                    {:else}
                        <span class="inline-flex min-h-11 items-center rounded-xl border px-4 text-sm text-muted-foreground" aria-disabled="true">{$_('transactions.list.next', {locale: $lang})}</span>
                    {/if}
                </nav>
            {/if}
        {/await}
    </div>
</div>
