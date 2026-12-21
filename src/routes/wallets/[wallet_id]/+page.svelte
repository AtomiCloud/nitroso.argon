<script lang="ts">
    import Page from "$lib/components/complex/page.svelte";


    //@ts-ignore
    import Icon from 'svelte-icons-pack/Icon.svelte';
    import {Res} from "$lib/core/result";
    import type {WalletRes} from "$lib/api/core/data-contracts";
    import type {ProblemDetails} from "../../../errors/problem_details";
    import {problem} from "../../../store";
    import Loader from "$lib/components/complex/loader.svelte";
    import {page} from "$app/stores";
    import WalletPanel from "$lib/components/entities/Wallets/WalletPanel.svelte";
    import type {PageData} from "./$types";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    import {isOwner} from "$lib/roles/roles";
    import {auditHref} from "../../audit/audit";

    export let data: PageData;

    $: wallet = (Res.fromSerial<WalletRes, ProblemDetails>(data.result)
        .match({
            ok: (a: WalletRes): WalletRes => {
                problem.set(null)
                return a;
            },
            err: (e) => {
                console.error(e);
                problem.set(e);
                return null as never;
            }
        }) satisfies Promise<WalletRes>)
    const session: any = $page.data.session;
    const isAdmin: boolean = session?.roles?.includes("admin") ?? false;
    // the signed-in person looking at their own wallet gets the wallet home (balance, Top up, Withdraw)
    const isOwn = (w: WalletRes): boolean => w.user?.id != null && w.user.id === $page.data.user?.principal?.id;
</script>

<Page notFoundMessage={$_('wallets.detail.notFound', { locale: $lang })}>
    <div class="border-b border-b-muted">
        <h2 class="py-10 text-3xl lg:text-4xl text-foreground max-w-[1200px] w-11/12 mx-auto">
            {$_('wallets.detail.title', { locale: $lang })}
        </h2>
        {#if isOwner($page.data.session)}
            <div class="max-w-[1200px] w-11/12 mx-auto pb-4 -mt-6 text-sm">
                <a class="text-muted-foreground hover:text-foreground underline underline-offset-2" href={auditHref({ walletId: $page.params.wallet_id })} data-testid="audit-link">{$_('audit.link', { locale: $lang })} →</a>
            </div>
        {/if}
    </div>
    <div class="w-full min-h-[80vh] bg-muted dark:bg-background">
        <div class="flex flex-col w-11/12 max-w-[1200px] mx-auto py-8">
            {#await wallet}
                <Loader/>
            {:then w}
                <!-- own wallet: the wallet home (balance, Top up, Withdraw); someone else's (staff): read-only balance -->
                <WalletPanel wallet={w.principal} user={w.user} own={isOwn(w)} admin={isAdmin}/>
            {/await}
        </div>
    </div>

</Page>
