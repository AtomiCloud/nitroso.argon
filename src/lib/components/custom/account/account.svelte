<script lang="ts">
    import {Button} from "$lib/components/ui/button";
    import {signIn, signOut} from "@auth/sveltekit/client";
    import {page} from "$app/stores";

    //@ts-ignore
    import * as DropdownMenu from "$lib/components/ui/dropdown-menu";

    //@ts-ignore
    import * as Avatar from "$lib/components/ui/avatar";
    import {LucideLoader, User} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang, formatMoney} from "$lib/i18n";
    import {accountMenuGroups} from "./account-menu";


    let loading = false;

    function login() {
        loading = true;
        signIn('descope');
    }

    async function logout() {
        await fetch("https://api.descope.com/oauth2/v1/logout", {
            method: "POST",
            body: new URLSearchParams({id_token_hint: session.id_token}),
        });
        await signOut({ callbackUrl: '/' });
    }

    const session: any = $page.data.session;
    $: groups = accountMenuGroups(session, $page.data.user);
</script>

{#if session}
    <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild let:builder>
            <Button
                    variant="ghost"
                    builders={[builder]}
                    class="relative h-8 w-8 rounded-full">
                <Avatar.Root class="h-8 w-8">
                    <Avatar.Image src="{session?.user?.image}"
                                  alt="@{session?.user?.email}"/>
                    <Avatar.Fallback>{session?.user?.email?.slice(0, 2)?.toUpperCase()}</Avatar.Fallback>
                </Avatar.Root>
            </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Content class="max-h-[calc(100dvh-4rem)] w-56 max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain">
            <DropdownMenu.Label class="font-normal">
                <div class="flex flex-col space-y-1">
                    <p class="text-sm font-medium leading-none">
                        @{$page.data.user?.principal?.username}
                    </p>
                    <p class="text-xs leading-none text-muted-foreground">
                        {session?.user?.email}
                    </p>
                </div>
            </DropdownMenu.Label>
            {#each groups as group (group.id)}
                <DropdownMenu.Separator/>
                {#if group.heading}
                    <DropdownMenu.Label data-testid="account-heading-{group.id}"
                                        class="px-2 pb-0.5 pt-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        {$_('account.' + group.heading, { locale: $lang })}
                    </DropdownMenu.Label>
                {/if}
                {#each group.links as l (l.id)}
                    <a href={l.href} data-testid="account-link-{l.id}">
                        <DropdownMenu.Item class="min-h-11 md:min-h-8 md:py-1">
                            {#if l.balance}
                                {$_('account.balance', { locale: $lang, values: { amount: formatMoney($page.data.user?.wallet?.usable ?? 0, $lang) } })}
                            {:else}
                                {$_('account.' + l.label, { locale: $lang })}
                            {/if}
                        </DropdownMenu.Item>
                    </a>
                {/each}
            {/each}
            <DropdownMenu.Item class="min-h-11 md:min-h-8 md:py-1" data-testid="account-logout" on:click={logout}>
                {$_('account.logout', { locale: $lang })}
            </DropdownMenu.Item>
        </DropdownMenu.Content>
    </DropdownMenu.Root>
{:else}
    <Button on:click={login} disabled={loading}>
        {#if loading}
            <LucideLoader class="mr-2 h-4 w-4 animate-spin"/>
        {:else}
            <User class="mr-2 h-4 w-4"/>
        {/if}
        {$_('account.signIn', { locale: $lang })}
    </Button>
{/if}
