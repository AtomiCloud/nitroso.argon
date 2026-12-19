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
    import {ArrowLeft} from "lucide-svelte";
    import {auditHref} from "../../audit/audit";
    import {
        canSwitchToCustomerView,
        CUSTOMER_VIEW_PARAM,
        CUSTOMER_VIEW_VALUE,
        isOwnWithdrawal,
        withdrawalViewMode,
    } from "./customer-view";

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
    const isAdmin: boolean = session?.roles?.includes("admin") ?? false;
    // an admin on their OWN withdrawal can flip to the customer page with ?view=customer (linkable)
    $: own = isOwnWithdrawal(withdrawal?.user?.id, $page.data.user?.principal?.id);
    $: viewMode = withdrawalViewMode({isAdmin, own, viewParam: $page.url.searchParams.get(CUSTOMER_VIEW_PARAM)});
    $: canSwitch = canSwitchToCustomerView(isAdmin, own);
    $: customerHref = `${$page.url.pathname}?${CUSTOMER_VIEW_PARAM}=${CUSTOMER_VIEW_VALUE}`;
    $: adminHref = $page.url.pathname;
</script>

<Page notFoundMessage={$_('withdrawals.detail.notFound', { locale: $lang })}>
    {#if viewMode === 'customer'}
        <!-- the customer: one full page per withdrawal (title bar, amount, timeline), no admin header -->
        <div class="w-full min-h-[80vh] bg-background">
            <div class="mx-auto flex w-full max-w-md flex-col px-5 pb-10" data-testid="customer-withdrawal-page">
                <div class="relative flex h-16 items-center justify-center">
                    <a href="/withdrawals" class="absolute -left-3 flex h-11 w-11 items-center justify-center rounded-full text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                       aria-label={$_('withdrawals.timeline.back', { locale: $lang })} data-testid="status-back">
                        <ArrowLeft class="h-6 w-6" aria-hidden="true"/>
                    </a>
                    <h1 class="text-lg font-semibold text-foreground">{$_('withdrawals.timeline.pageTitle', { locale: $lang })}</h1>
                </div>
                {#if canSwitch}
                    <a class="mb-3 self-center text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground" href={adminHref} data-testid="back-to-admin-view">← {$_('withdrawals.detail.backToAdminView', { locale: $lang })}</a>
                {/if}
                {#if isOwner($page.data.session)}
                    <a class="mb-3 self-center text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground" href={auditHref({ withdrawalId: $page.params.withdrawal_id })} data-testid="audit-link">{$_('audit.link', { locale: $lang })} →</a>
                {/if}
                {#if !loaded}
                    <Loader/>
                {:else if withdrawal}
                    <Withdrawal {withdrawal} admin={false}/>
                {/if}
            </div>
        </div>
    {:else}
        <div class="border-b border-b-muted">
            <h2 class="py-10 text-3xl lg:text-4xl text-foreground max-w-[1200px] w-11/12 mx-auto">
                {$_('withdrawals.detail.title', { locale: $lang })}
            </h2>
            {#if isOwner($page.data.session) || canSwitch}
                <div class="max-w-[1200px] w-11/12 mx-auto pb-4 -mt-6 text-sm flex flex-wrap gap-x-6 gap-y-1">
                    {#if isOwner($page.data.session)}
                        <a class="text-muted-foreground hover:text-foreground underline underline-offset-2" href={auditHref({ withdrawalId: $page.params.withdrawal_id })} data-testid="audit-link">{$_('audit.link', { locale: $lang })} →</a>
                    {/if}
                    {#if canSwitch}
                        <a class="text-muted-foreground hover:text-foreground underline underline-offset-2" href={customerHref} data-testid="see-customer-view">{$_('withdrawals.detail.seeCustomerView', { locale: $lang })} →</a>
                    {/if}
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

    {/if}

</Page>
