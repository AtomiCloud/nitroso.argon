<script lang="ts">
    import Page from "$lib/components/complex/page.svelte";
    //@ts-ignore
    import Icon from 'svelte-icons-pack/Icon.svelte';
    import {Res} from "$lib/core/result";
    import type {WithdrawalRes} from "$lib/api/core/data-contracts";
    import type {ProblemDetails} from "../../../errors/problem_details";
    import {problem} from "../../../store";
    import Loader from "$lib/components/complex/loader.svelte";
    import Withdrawal from "$lib/components/entities/Withdrawals/Withdrawal.svelte";
    import {page} from "$app/stores";
    import type {PageData} from "./$types";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    import {isOwner} from "$lib/roles/roles";
    import {auditHref} from "../../audit/audit";

    export let data: PageData;

    // The first load shows the loader; every later load (an action's invalidateAll) swaps the data in place, so
    // the page never flashes back to the loader and the open dialogs / scroll position survive.
    let withdrawal: WithdrawalRes | null = null;
    let loaded = false;
    let loadSeq = 0;
    $: void adopt(data.result);
    async function adopt(result: PageData['result']) {
        const seq = ++loadSeq;
        // another withdrawal: never keep showing the previous one (and its admin actions) under the new URL
        if (withdrawal && withdrawal.principal.id !== $page.params.withdrawal_id) {
            withdrawal = null;
            loaded = false;
        }
        const w = await (Res.fromSerial<WithdrawalRes, ProblemDetails>(result)
            .match({
                ok: (a: WithdrawalRes): WithdrawalRes | null => {
                    problem.set(null)
                    return a;
                },
                err: (e): WithdrawalRes | null => {
                    problem.set(e);
                    return null;
                }
            }) satisfies Promise<WithdrawalRes | null>);
        if (seq !== loadSeq) return;
        // a failed load clears it too
        withdrawal = w;
        loaded = true;
    }
    const session: any = $page.data.session;
</script>

<Page notFoundMessage={$_('withdrawals.detail.notFound', { locale: $lang })}>
    <div class="border-b border-b-muted">
        <h2 class="py-10 text-3xl lg:text-4xl text-foreground max-w-[1200px] w-11/12 mx-auto">
            {$_('withdrawals.detail.title', { locale: $lang })}
        </h2>
        {#if isOwner($page.data.session)}
            <div class="max-w-[1200px] w-11/12 mx-auto pb-4 -mt-6 text-sm">
                <a class="text-muted-foreground hover:text-foreground underline underline-offset-2" href={auditHref({ withdrawalId: $page.params.withdrawal_id })} data-testid="audit-link">{$_('audit.link', { locale: $lang })} →</a>
            </div>
        {/if}
    </div>
    <div class="w-full min-h-[80vh] bg-muted dark:bg-background">
        <div class="flex flex-col w-11/12 max-w-[1200px] mx-auto py-8">
            {#if !loaded}
                <Loader/>
            {:else if withdrawal}
                <div class="flex flex-col gap-4">
                    <Withdrawal {withdrawal} admin={session?.roles?.includes("admin") ?? false}/>
                </div>
            {/if}
        </div>
    </div>

</Page>
