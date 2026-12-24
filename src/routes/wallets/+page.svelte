<script lang="ts">
    import Page from "$lib/components/complex/page.svelte";
    import type {WalletPrincipalRes} from "$lib/api/core/data-contracts";
    import type {ProblemDetails} from "../../errors/problem_details";
    import {Res} from "$lib/core/result";
    import {problem} from "../../store";
    import Loader from "$lib/components/complex/loader.svelte";
    import {Input} from "$lib/components/ui/input";
    import {page} from "$app/stores";
    import {onDestroy} from "svelte";
    import {applyFilters, restoreTypedFilters, setTypedFilters} from "$lib/typed-filters";

    //@ts-ignore
    import * as Card from "$lib/components/ui/card";
    import WalletHeader from "$lib/components/entities/Wallets/WalletHeader.svelte";
    import type {PageData, Snapshot} from "./$types";
    import {Button} from "$lib/components/ui/button";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";


    export let data: PageData;

    $: wallets = (Res.fromSerial<WalletPrincipalRes[], ProblemDetails>(data.result)
        .match({
            ok: (a: WalletPrincipalRes[]): WalletPrincipalRes[] => {
                problem.set(null)
                return a;
            },
            err: (e) => {
                console.error(e);
                problem.set(e);
                return null as never;
            }
        }) satisfies Promise<WalletPrincipalRes[]>)
    // what is typed here is never part of the address
    let searchTerm = "";
    export const snapshot: Snapshot<string> = {
        capture: () => searchTerm,
        restore: (kept) => {
            searchTerm = kept;
            restoreTypedFilters({wallet: kept});
        },
    };
    onDestroy(() => setTypedFilters({wallet: ""}));

    function triggerSearch() {
        applyFilters($page.url, "", {wallet: searchTerm});
    }

</script>

<div class="flex flex-col">
    <div class="flex flex-col w-11/12 max-w-[1200px] mx-auto my-12">
        <Input placeholder={$_('wallets.list.searchPlaceholder', { locale: $lang })} bind:value={searchTerm} on:input={triggerSearch}/>
        {#await wallets}
            <Loader/>
        {:then w}
            <Page notFoundMessage={$_('wallets.list.notFound', { locale: $lang })} empty={w.length === 0}>
                <div class="flex flex-col gap-4 my-4">
                    {#each w as wallet}
                        <div>
                            <Card.Root>
                                <Card.Header>
                                    <Card.Title>{wallet.id}</Card.Title>
                                    <Card.Description><a class="hover:underline hover:text-amber-500"
                                                         href="/users/{wallet.userId}"> {wallet.userId} </a>
                                    </Card.Description>
                                </Card.Header>
                                <Card.Content>
                                    <div class="flex gap-8 justify-between items-center flex-wrap">

                                        <div class="w-full">
                                            <WalletHeader {wallet} userId={wallet.userId} showActions={false} resolveSingleWithdrawal={false}/>
                                        </div>
                                        <Button href="/wallets/{wallet.id}"
                                                class="max-w-80 lg:max-w-40 w-full">
                                            {$_('wallets.list.viewDetails', { locale: $lang })}
                                        </Button>
                                    </div>
                                </Card.Content>
                            </Card.Root>
                        </div>
                    {/each}
                </div>
            </Page>
        {/await}
    </div>
</div>
