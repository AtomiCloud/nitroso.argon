<script lang="ts">
    import FilterBar from "$lib/components/complex/FilterBar.svelte";
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    import Page from "$lib/components/complex/page.svelte";
    import type {TransactionPrincipalRes} from "$lib/api/core/data-contracts";
    import type {ProblemDetails} from "../../errors/problem_details";
    import {Res} from "$lib/core/result";
    import {problem} from "../../store";
    import Loader from "$lib/components/complex/loader.svelte";
    import {Input} from "$lib/components/ui/input";
    import {page} from "$app/stores";
    import {goto} from "$app/navigation";
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatEventDateTime} from "$lib/i18n";

    //@ts-ignore
    import * as Card from "$lib/components/ui/card";
    //@ts-ignore
    import * as Table from "$lib/components/ui/table";

    //@ts-ignore
    import * as Select from "$lib/components/ui/select";

    //@ts-ignore
    import * as Popover from "$lib/components/ui/popover";
    import DateRangePicker from "$lib/components/complex/DateRangePicker.svelte";
    import type {DateRange, Selected} from "bits-ui";
    import {CalendarDate, type DateValue} from "@internationalized/date";
    import {TRANSACTION_TYPES} from "./transaction_type.js";
    import {ArrowLeftRight} from "lucide-svelte";
    import type {PageData} from "./$types";
    import {format, parse} from "date-fns";
    import {transactionPageHref} from './pagination';

    export let data: PageData;
    const session: any = $page.data.session;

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

    $: searchTerm = $page.url.searchParams.get('search') || "";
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
        for (const [key, value] of Object.entries({transactionType: transactionType?.value ?? '', search: searchTerm, userId, before: toZincDate(dateFilter.end), after: toZincDate(dateFilter.start)})) {
            if (value) params.set(key, value);
            else params.delete(key);
        }
        goto(`${$page.url.pathname}?${params}`,
            {
                keepFocus: true,
                noScroll: true,
            }
        );
    }

</script>

<div class="flex flex-col">
    <div class="border-b bg-muted ">
        <div class="flex justify-center sm:justify-between gap-4 flex-wrap py-8 items-center text-foreground max-w-[1200px] w-11/12 mx-auto">

            <div class="text-3xl lg:text-4xl">
                {$_('transactions.list.title', { locale: $lang })}

            </div>
            {#if showOwnBalance}
            <div class="flex flex-col justify-center items-center font-light" data-testid="transaction-balance">
                <div class="text-2xl">{formatMoney($page.data.user?.wallet?.usable ?? 0, $lang)}</div>
                <div>{$_('fields.balance', { locale: $lang })}</div>
            </div>
            {/if}
        </div>

    </div>
    <div class="flex flex-col gap-4 w-11/12 max-w-[1200px] mx-auto my-12">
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

                <div class="flex flex-col gap-4 my-4">
                    <Table.Root>
                        <Table.Header>
                            <Table.Row>
                                <Table.Head>{$_('fields.name', { locale: $lang })}</Table.Head>
                                <Table.Head>{$_('transactions.list.colType', { locale: $lang })}</Table.Head>
                                <Table.Head>{$_('fields.date', { locale: $lang })}</Table.Head>
                                <Table.Head>{$_('fields.amount', { locale: $lang })}</Table.Head>
                                <Table.Head>{$_('transactions.list.colFrom', { locale: $lang })}</Table.Head>
                                <Table.Head>{$_('transactions.list.colTo', { locale: $lang })}</Table.Head>

                            </Table.Row>
                        </Table.Header>
                        <Table.Body>
                            {#each txs as tx}


                                <Table.Row on:click={() => goto(`/transactions/${tx.id}`)}>
                                    <Table.Cell>{tx.name}</Table.Cell>
                                    <Table.Cell>{$_(`status.transactionType.${tx.transactionType}`, { locale: $lang })}</Table.Cell>
                                    <Table.Cell><EventTime value={tx.createdAt} reserve={reserveEventTime(formatEventDateTime(tx.createdAt, $lang, null))}>{formatEventDateTime(tx.createdAt, $lang, $viewerTz)}</EventTime></Table.Cell>
                                    <Table.Cell>{formatMoney(tx.amount, $lang)}</Table.Cell>
                                    <Table.Cell>{tx.from}</Table.Cell>
                                    <Table.Cell>{tx.to}</Table.Cell>

                                </Table.Row>
                            {/each}
                        </Table.Body>
                    </Table.Root>
                </div>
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
