<script lang="ts">
    import FilterBar from "$lib/components/complex/FilterBar.svelte";
    import Page from "$lib/components/complex/page.svelte";
    import type {UserPrincipalRes} from "$lib/api/core/data-contracts";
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
    import {Button} from "$lib/components/ui/button";
    import InfoTip from "$lib/components/core/InfoTip.svelte";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";

    import type {PageData, Snapshot} from "./$types";

    export let data: PageData;

    $: users = (Res.fromSerial<UserPrincipalRes[], ProblemDetails>(data.result)
        .match({
            ok: (a: UserPrincipalRes[]): UserPrincipalRes[] => {
                problem.set(null)
                return a;
            },
            err: (e) => {
                console.error(e);
                problem.set(e);
                return null as never;
            }
        }) satisfies Promise<UserPrincipalRes[]>)
    let usernameSearch = "";
    let userIdSearch = $page.url.searchParams.get('userId') || "";
    let emailSearch = "";

    // a person's name and e-mail are never part of the address
    $: typed = {username: usernameSearch, email: emailSearch};
    export const snapshot: Snapshot<{username: string; email: string}> = {
        capture: () => typed,
        restore: (kept) => {
            usernameSearch = kept.username;
            emailSearch = kept.email;
            restoreTypedFilters(kept);
        },
    };
    onDestroy(() => setTypedFilters({username: "", email: ""}));

    function triggerSearch() {
        const params = new URLSearchParams();
        if (userIdSearch) params.set('userId', userIdSearch);
        applyFilters($page.url, params.toString(), {username: usernameSearch, email: emailSearch});
    }

</script>

<div class="flex flex-col">
    <div class="flex flex-col w-11/12 max-w-[1200px] mx-auto my-12">
        <div class="mb-6"><FilterBar>
            <div>
                <label for="username-search" class="block text-sm font-medium mb-2">{$_("admin.users.searchByUsername", {locale: $lang})}</label>
                <Input id="username-search" placeholder={$_("admin.users.usernamePlaceholder", {locale: $lang})} bind:value={usernameSearch} on:input={triggerSearch}/>
            </div>
            <div>
                <label for="userid-search" class="block text-sm font-medium mb-2">{$_("admin.users.searchByUserId", {locale: $lang})}</label>
                <Input id="userid-search" placeholder={$_("admin.users.userIdPlaceholder", {locale: $lang})} bind:value={userIdSearch} on:input={triggerSearch}/>
            </div>
            <div>
                <label for="email-search" class="block text-sm font-medium mb-2">{$_("admin.users.searchByEmail", {locale: $lang})}</label>
                <Input id="email-search" placeholder={$_("admin.users.emailPlaceholder", {locale: $lang})} bind:value={emailSearch} on:input={triggerSearch}/>
            </div>
        </FilterBar></div>
        {#await users}
            <Loader/>
        {:then u}
            <Page notFoundMessage={$_("admin.users.noUsersFound", {locale: $lang})} empty={u.length === 0}>

                <div class="grid gap-6 my-6">
                    {#each u as user}
                        <Card.Root class="hover:shadow-md transition-shadow duration-200">
                            <Card.Header class="pb-4">
                                <div class="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                                    <div class="flex-1 space-y-3">
                                        <div class="flex items-center gap-3">
                                            <div class="w-10 h-10 bg-primary/10 rounded-full flex items-center justify-center">
                                                <span class="text-primary font-semibold text-sm">
                                                    {user.username?.charAt(0)?.toUpperCase() || 'U'}
                                                </span>
                                            </div>
                                            <div>
                                                <Card.Title class="text-lg">{user.username}</Card.Title>
                                                <Card.Description class="text-xs font-mono">{user.id}</Card.Description>
                                            </div>
                                        </div>
                                        
                                        <div class="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
                                            <div class="flex items-center gap-2">
                                                <div class="w-2 h-2 bg-blue-500 rounded-full"></div>
                                                <div class="text-sm">
                                                    <span class="text-muted-foreground">{$_("fields.email", {locale: $lang})}:</span>
                                                    <span class="ml-1 font-medium">{user.email || $_("admin.users.notAvailable", {locale: $lang})}</span>
                                                </div>
                                            </div>
                                            
                                            <div class="flex items-center gap-2">
                                                <div class="w-2 h-2 {user.emailVerified ? 'bg-green-500' : 'bg-red-500'} rounded-full"></div>
                                                <div class="text-sm">
                                                    <span class="text-muted-foreground">{$_("fields.status", {locale: $lang})}:</span>
                                                    <span class="ml-1 font-medium {user.emailVerified ? 'text-green-600' : 'text-red-600'}">
                                                        {user.emailVerified ? $_("admin.users.verified", {locale: $lang}) : $_("admin.users.unverified", {locale: $lang})}
                                                    </span>
                                                </div>
                                            </div>
                                            
                                            <div class="flex items-center gap-2">
                                                <div class="w-2 h-2 bg-purple-500 rounded-full"></div>
                                                <div class="text-sm">
                                                    <span class="text-muted-foreground">{$_("admin.users.roles", {locale: $lang})}:</span>
                                                    <InfoTip label={$_("admin.users.roles", {locale: $lang})}>
                                                        {$_("admin.users.extraRolesTip", {locale: $lang})}
                                                    </InfoTip>
                                                    <span class="ml-1 font-medium">
                                                        <!-- filled = token roles (permissions); outlined =
                                                             admin-granted extra roles (pricing targeting only) -->
                                                        {#each user.roles ?? [] as role}
                                                            <span class="inline-block bg-purple-100 text-purple-800 px-2 py-0.5 rounded-full text-xs mr-1">
                                                                {role}
                                                            </span>
                                                        {/each}
                                                        {#each user.extraRoles ?? [] as role}
                                                            <span class="inline-block border border-purple-400 text-purple-700 dark:text-purple-300 px-2 py-0.5 rounded-full text-xs mr-1">
                                                                {role}
                                                            </span>
                                                        {/each}
                                                        {#if (user.roles ?? []).length === 0 && (user.extraRoles ?? []).length === 0}
                                                            <span class="text-muted-foreground">{$_("admin.users.noRoles", {locale: $lang})}</span>
                                                        {/if}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                    
                                    <div class="lg:ml-4">
                                        <Button 
                                            class="w-full lg:w-auto min-w-[120px]" 
                                            href="/users/{user.id}"
                                            variant="outline"
                                        >
                                            {$_("admin.users.viewDetails", {locale: $lang})}
                                        </Button>
                                    </div>
                                </div>
                            </Card.Header>
                        </Card.Root>
                    {/each}
                </div>
            </Page>
        {/await}
    </div>
</div>
