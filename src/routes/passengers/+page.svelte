<script lang="ts">
    import FilterBar from "$lib/components/complex/FilterBar.svelte";
    import Page from "$lib/components/complex/page.svelte";
    import type {PassengerPrincipalRes} from "$lib/api/core/data-contracts";
    import type {ProblemDetails} from "../../errors/problem_details";
    import {Res} from "$lib/core/result";
    import {problem} from "../../store";
    import Loader from "$lib/components/complex/loader.svelte";
    import {Input} from "$lib/components/ui/input";
    import {page} from "$app/stores";
    import {onDestroy} from "svelte";
    import {applyFilters, restoreTypedFilters, setTypedFilters} from "$lib/typed-filters";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";

    //@ts-ignore
    import * as Card from "$lib/components/ui/card";


    import {CalendarDate, type DateValue} from "@internationalized/date";
    import type {PageData, Snapshot} from "./$types";
    import {Badge} from "$lib/components/ui/badge";
    import CreatePassengers from "$lib/components/entities/Passengers/CreatePassengers.svelte";
    import UpdatePassengers from "$lib/components/entities/Passengers/UpdatePassengers.svelte";
    import DeletePassengers from "$lib/components/entities/Passengers/DeletePassengers.svelte";

    export let data: PageData;

    // Util
    $: passengers = (Res.fromSerial<PassengerPrincipalRes[], ProblemDetails>(data.result)
        .match({
            ok: (a: PassengerPrincipalRes[]): PassengerPrincipalRes[] => {
                problem.set(null)
                return a;
            },
            err: (e) => {
                console.error(e);
                problem.set(e);
                return null as never;
            }
        }) satisfies Promise<PassengerPrincipalRes[]>)

    // a passenger's name is never part of the address
    let search = "";
    export const snapshot: Snapshot<string> = {
        capture: () => search,
        restore: (kept) => {
            search = kept;
            restoreTypedFilters({passenger: kept});
        },
    };
    onDestroy(() => setTypedFilters({passenger: ""}));
    let userId = $page.url.searchParams.get('userId') || "";

    function triggerSearch() {
        applyFilters($page.url, new URLSearchParams({userId}).toString(), {passenger: search});
    }

    const session: any = $page.data.session;
    const isAdmin: boolean = session?.roles?.includes("admin") ?? false;
</script>

<div class="flex flex-col">
    <div class="border-b bg-muted ">
        <div class="flex justify-center text-3xl lg:text-4xl sm:justify-between gap-4 flex-wrap py-8 items-center text-foreground max-w-[1200px] w-11/12 mx-auto">
            {$_('passengers.list.pageTitle', { locale: $lang })}
        </div>

    </div>
    <div class="flex flex-col gap-4 w-11/12 max-w-[1200px] mx-auto my-12">
        <FilterBar>
            <Input slot="search" placeholder={$_('passengers.list.searchPlaceholder', { locale: $lang })} bind:value={search} on:input={triggerSearch}/>
            {#if session?.roles?.includes("admin")}
                <Input placeholder={$_('passengers.list.filterByUserIdPlaceholder', { locale: $lang })} bind:value={userId} on:input={triggerSearch}/>
            {/if}
            <svelte:fragment slot="actions">
                <CreatePassengers userId={userId === "" ? $page.data.user.principal.id : userId}/>
            </svelte:fragment>
        </FilterBar>

        {#await passengers}
            <Loader/>
        {:then ps}
            <Page notFoundMessage={$_('passengers.list.emptyState', { locale: $lang })} empty={ps.length === 0}>
                {#each ps as p}
                    <Card.Root>
                        <Card.Header>
                            <div class="flex justify-between">
                                <div class="flex items-center gap-4">
                                    <div>
                                        {#if isAdmin && p.userId}
                                            <a href="/users/{p.userId}" class="hover:underline">
                                                <Card.Title>{p.fullName}</Card.Title>
                                            </a>
                                        {:else}
                                            <Card.Title>{p.fullName}</Card.Title>
                                        {/if}
                                        <Card.Description>{p.passportNumber}</Card.Description>
                                    </div>
                                    <Badge>{p.gender}</Badge>
                                </div>
                                <div class="flex items-center gap-4">
                                    <UpdatePassengers passenger={p} userId={userId} />
                                    <DeletePassengers passenger={p} userId={userId}/>
                                </div>
                            </div>
                        </Card.Header>
                    </Card.Root>
                {/each}
            </Page>
        {/await}
    </div>
</div>
