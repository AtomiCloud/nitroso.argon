<script lang="ts">
    //@ts-ignore
    import * as Card from "$lib/components/ui/card";
    //@ts-ignore
    import * as Table from "$lib/components/ui/table";
    //@ts-ignore
    import * as Dialog from "$lib/components/ui/dialog";
    //@ts-ignore
    import * as Alert from "$lib/components/ui/alert";
    import {Badge} from "$lib/components/ui/badge";
    import {Button} from "$lib/components/ui/button";
    import {AlertTriangle, ArrowRight, Copy, LucideLoader, RotateCw} from "lucide-svelte";
    import {onDestroy, onMount} from "svelte";
    import {api} from "../../../../store";
    import {toResult} from "$lib/utility";
    import {toast} from "svelte-sonner";
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatNumber} from "$lib/i18n";
    import type {ProblemDetails} from "../../../../errors/problem_details";
    import type {ResyncPaymentsReq} from "$lib/api/core/data-contracts";
    import {shortenId} from "../Withdrawals/withdrawal";
    import {
        REPAIR_PAGE_SIZE,
        applyEnabled,
        createRepairFlow,
        dryRunEnabled,
        isExpired,
        summarizePage,
        type Outcome,
    } from "./repair";

    // Admin "Repair payments": restore payments whose stored status went
    // backwards after the wallet was already credited (zinc resync, scope
    // "credited"). Dry run first; Apply sends that dry run's confirm token for
    // the same page. Status only — no money moves, no balance changes.

    async function outcome<T>(f: () => Promise<any>, msg: string): Promise<Outcome<T>> {
        return toResult<T>(f, msg).match({
            ok: (data: T) => ({ok: true, data}) as Outcome<T>,
            err: (problem: ProblemDetails) => {
                console.error(problem);
                return {ok: false, problem} as Outcome<T>;
            },
        });
    }

    const flow = createRepairFlow({
        count: () => outcome(() => $api.vAdminPaymentsResyncCreditedCountList("1"),
            $_('admin.repairPayments.countFailed', {locale: $lang})),
        resync: (req: ResyncPaymentsReq) => outcome(() => $api.vAdminPaymentsResyncCreate("1", req),
            $_('admin.repairPayments.requestFailed', {locale: $lang})),
        now: () => Date.now(),
    });

    let confirmOpen = false;

    // re-evaluate token age while the page sits open
    let now = Date.now();
    let ticker: ReturnType<typeof setInterval> | undefined;
    onMount(() => {
        flow.loadCount();
        ticker = setInterval(() => (now = Date.now()), 15_000);
    });
    onDestroy(() => {
        if (ticker) clearInterval(ticker);
    });

    $: dry = $flow.dryRun;
    $: plan = dry ? summarizePage(dry.res) : null;
    $: result = $flow.applied ? summarizePage($flow.applied) : null;
    // rows shown in the table: the apply result once applied, else the plan
    $: shown = result ?? plan;
    $: stale = dry != null && $flow.canApply && isExpired(dry, now);
    $: canApply = applyEnabled($flow) && !stale;
    $: canCheck = dryRunEnabled($flow);
    // after an Apply its answer wins, even a null "no more pages"
    $: nextCursor = ($flow.applied != null ? $flow.applied.nextCursor : dry?.res.nextCursor) || null;

    function problemText(p: ProblemDetails): string {
        return p?.detail || p?.title || p?.type || $_('admin.repairPayments.requestFailed', {locale: $lang});
    }

    function money(v: number | null): string {
        return v == null ? '—' : formatMoney(v, $lang);
    }

    async function copy(text: string) {
        try {
            await navigator.clipboard.writeText(text);
            toast.info($_('admin.repairPayments.copied', {locale: $lang}));
        } catch (e) {
            console.error(e);
        }
    }

    async function confirmApply() {
        confirmOpen = false;
        await flow.apply();
    }

    const OUTCOME_BADGE: Record<string, string> = {
        planned: 'bg-blue-500',
        applied: 'bg-green-500',
        skipped: 'bg-yellow-500',
    };
</script>

<Card.Root>
    <Card.Header>
        <Card.Title>{$_('admin.repairPayments.title', {locale: $lang})}</Card.Title>
        <Card.Description>{$_('admin.repairPayments.description', {locale: $lang})}</Card.Description>
    </Card.Header>
    <Card.Content class="flex flex-col gap-4">
        <div class="flex flex-wrap items-center gap-4">
            <div class="text-lg">
                {#if $flow.countLoading && $flow.count == null}
                    <LucideLoader class="inline h-4 w-4 animate-spin"/>
                {:else if $flow.count != null}
                    {$_('admin.repairPayments.count', {locale: $lang, values: {count: formatNumber($flow.count, $lang)}})}
                {:else if $flow.countFailed}
                    <span class="text-destructive">{$_('admin.repairPayments.countFailed', {locale: $lang})}</span>
                {/if}
            </div>
            <Button variant="ghost" size="sm" on:click={() => flow.loadCount()} disabled={$flow.countLoading}
                    aria-label={$_('admin.repairPayments.refreshCount', {locale: $lang})}>
                <RotateCw class="h-4 w-4 {$flow.countLoading ? 'animate-spin' : ''}"/>
            </Button>
            <Button on:click={() => flow.checkDryRun()} disabled={!canCheck}>
                {#if $flow.busy === 'dryRun'}
                    <LucideLoader class="mr-2 h-4 w-4 animate-spin"/>
                {/if}
                {$_('admin.repairPayments.check', {locale: $lang})}
            </Button>
        </div>

        <p class="text-sm text-muted-foreground">{$_('admin.repairPayments.noMoneyMoves', {locale: $lang})}</p>

        {#if $flow.error?.kind === 'expired' || stale}
            <Alert.Root variant="destructive">
                <AlertTriangle class="h-4 w-4"/>
                <Alert.Title>{$_('admin.repairPayments.expiredTitle', {locale: $lang})}</Alert.Title>
                <Alert.Description>{$_('admin.repairPayments.expired', {locale: $lang})}</Alert.Description>
            </Alert.Root>
        {:else if $flow.error?.kind === 'problem'}
            <Alert.Root variant="destructive">
                <AlertTriangle class="h-4 w-4"/>
                <Alert.Title>{$_('admin.repairPayments.errorTitle', {locale: $lang})}</Alert.Title>
                <Alert.Description>
                    {problemText($flow.error.problem)}
                    {#if $flow.error.action === 'apply'}
                        <div class="mt-1">{$_('admin.repairPayments.applyUnknown', {locale: $lang})}</div>
                    {/if}
                </Alert.Description>
            </Alert.Root>
        {/if}

        {#if shown && dry}
            <div class="rounded-md border p-4 flex flex-col gap-1">
                <div class="text-xs uppercase tracking-wide text-muted-foreground">
                    {$_('admin.repairPayments.pageLabel', {locale: $lang, values: {page: formatNumber($flow.pageNumber, $lang), size: formatNumber(REPAIR_PAGE_SIZE, $lang)}})}
                </div>
                {#if result}
                    <div class="font-semibold">
                        {$_('admin.repairPayments.appliedSummary', {locale: $lang, values: {applied: formatNumber(result.appliedCount, $lang), skipped: formatNumber(result.skippedCount, $lang)}})}
                    </div>
                {:else}
                    <div class="font-semibold">
                        {$_('admin.repairPayments.planSummary', {locale: $lang, values: {count: formatNumber(shown.restoreCount, $lang), total: formatMoney(shown.restoreTotal, $lang)}})}
                    </div>
                {/if}
                {#if shown.humanLook.length > 0}
                    <div class="text-sm">
                        {$_('admin.repairPayments.humanLookSummary', {locale: $lang, values: {count: formatNumber(shown.humanLook.length, $lang)}})}
                    </div>
                {/if}
            </div>

            {#if shown.restore.length > 0}
                <div class="overflow-x-auto">
                    <Table.Root>
                        <Table.Header>
                            <Table.Row>
                                <Table.Head>{$_('admin.repairPayments.colPaymentId', {locale: $lang})}</Table.Head>
                                <Table.Head>{$_('admin.repairPayments.colIntent', {locale: $lang})}</Table.Head>
                                <Table.Head class="text-right">{$_('admin.repairPayments.colAmount', {locale: $lang})}</Table.Head>
                                <Table.Head>{$_('admin.repairPayments.colStatus', {locale: $lang})}</Table.Head>
                                <Table.Head>{$_('admin.repairPayments.colOutcome', {locale: $lang})}</Table.Head>
                            </Table.Row>
                        </Table.Header>
                        <Table.Body>
                            {#each shown.restore as r (r.paymentId)}
                                <Table.Row>
                                    <Table.Cell><code class="text-xs" title={r.paymentId}>{shortenId(r.paymentId)}</code></Table.Cell>
                                    <Table.Cell>
                                        <button type="button" class="inline-flex items-center gap-1 font-mono text-xs hover:underline"
                                                title={$_('admin.repairPayments.copy', {locale: $lang})} on:click={() => copy(r.intentId)}>
                                            {r.intentId}<Copy class="h-3 w-3"/>
                                        </button>
                                    </Table.Cell>
                                    <Table.Cell class="text-right">{formatMoney(r.amount, $lang)}</Table.Cell>
                                    <Table.Cell class="whitespace-nowrap">{r.fromStatus} → {r.toStatus}</Table.Cell>
                                    <Table.Cell>
                                        <Badge class={OUTCOME_BADGE[r.outcome]}>{$_(`admin.repairPayments.outcome.${r.outcome}`, {locale: $lang})}</Badge>
                                        {#if r.skipReason}
                                            <div class="text-xs text-muted-foreground">{r.skipReason}</div>
                                        {/if}
                                    </Table.Cell>
                                </Table.Row>
                            {/each}
                        </Table.Body>
                    </Table.Root>
                </div>
            {:else}
                <div class="text-sm text-muted-foreground">{$_('admin.repairPayments.nothingToRestore', {locale: $lang})}</div>
            {/if}

            {#if shown.humanLook.length > 0}
                <div class="flex flex-col gap-2">
                    <h3 class="font-semibold">{$_('admin.repairPayments.humanLookTitle', {locale: $lang})}</h3>
                    <p class="text-sm text-muted-foreground">{$_('admin.repairPayments.humanLookDescription', {locale: $lang})}</p>
                    <div class="overflow-x-auto">
                        <Table.Root>
                            <Table.Header>
                                <Table.Row>
                                    <Table.Head>{$_('admin.repairPayments.colIntent', {locale: $lang})}</Table.Head>
                                    <Table.Head>{$_('admin.repairPayments.colReason', {locale: $lang})}</Table.Head>
                                    <Table.Head class="text-right">{$_('admin.repairPayments.colDeposit', {locale: $lang})}</Table.Head>
                                    <Table.Head class="text-right">{$_('admin.repairPayments.colGatewayCaptured', {locale: $lang})}</Table.Head>
                                    <Table.Head>{$_('admin.repairPayments.colCurrentStatus', {locale: $lang})}</Table.Head>
                                </Table.Row>
                            </Table.Header>
                            <Table.Body>
                                {#each shown.humanLook as h (h.paymentId)}
                                    {@const mismatch = h.reason === 'amount_mismatch'}
                                    <Table.Row>
                                        <Table.Cell class="align-top">
                                            <button type="button" class="inline-flex items-center gap-1 font-mono text-xs hover:underline"
                                                    title={$_('admin.repairPayments.copy', {locale: $lang})} on:click={() => copy(h.intentId)}>
                                                {h.intentId}<Copy class="h-3 w-3"/>
                                            </button>
                                            <div class="text-xs text-muted-foreground">
                                                {$_('admin.repairPayments.paymentLabel', {locale: $lang})} <code title={h.paymentId}>{shortenId(h.paymentId)}</code>
                                            </div>
                                        </Table.Cell>
                                        <Table.Cell class="align-top">
                                            <div>{$_(`admin.repairPayments.reasons.${h.reason}`, {locale: $lang})}</div>
                                            {#if h.evidence}
                                                <div class="mt-1 font-mono text-xs text-muted-foreground break-all">{h.evidence}</div>
                                            {/if}
                                        </Table.Cell>
                                        <Table.Cell class="align-top text-right whitespace-nowrap {mismatch ? 'font-semibold' : ''}">{money(h.deposit)}</Table.Cell>
                                        <Table.Cell class="align-top text-right whitespace-nowrap {mismatch ? 'font-semibold text-destructive' : ''}">{money(h.gatewayCaptured)}</Table.Cell>
                                        <Table.Cell class="align-top whitespace-nowrap">
                                            {h.status}
                                            {#if h.gatewayStatus}
                                                <div class="text-xs text-muted-foreground">{$_('admin.repairPayments.airwallexStatus', {locale: $lang, values: {status: h.gatewayStatus}})}</div>
                                            {/if}
                                        </Table.Cell>
                                    </Table.Row>
                                {/each}
                            </Table.Body>
                        </Table.Root>
                    </div>
                </div>
            {/if}

            {#if !result}
                <div class="flex flex-wrap gap-2">
                    <Button on:click={() => (confirmOpen = true)} disabled={!canApply}>
                        {#if $flow.busy === 'apply'}
                            <LucideLoader class="mr-2 h-4 w-4 animate-spin"/>
                        {/if}
                        {$_('admin.repairPayments.apply', {locale: $lang, values: {count: formatNumber(shown.restoreCount, $lang)}})}
                    </Button>
                    {#if nextCursor}
                        <Button variant="outline" on:click={() => flow.nextPage()} disabled={!canCheck}>
                            {$_('admin.repairPayments.skipToNextPage', {locale: $lang})}
                        </Button>
                    {/if}
                </div>
                {#if nextCursor}
                    <p class="text-xs text-muted-foreground">{$_('admin.repairPayments.nextPageHint', {locale: $lang})}</p>
                {/if}
            {:else if nextCursor}
                <div class="rounded-md border-2 border-primary p-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                        <div class="font-semibold">{$_('admin.repairPayments.moreTitle', {locale: $lang})}</div>
                        <div class="text-sm text-muted-foreground">
                            {$_('admin.repairPayments.moreBody', {locale: $lang, values: {page: formatNumber($flow.pageNumber, $lang), size: formatNumber(REPAIR_PAGE_SIZE, $lang)}})}
                        </div>
                    </div>
                    <Button size="lg" on:click={() => flow.nextPage()} disabled={!canCheck}>
                        {#if $flow.busy === 'dryRun'}
                            <LucideLoader class="mr-2 h-4 w-4 animate-spin"/>
                        {/if}
                        {$_('admin.repairPayments.checkNextPage', {locale: $lang})}
                        <ArrowRight class="ml-2 h-4 w-4"/>
                    </Button>
                </div>
            {:else}
                <p class="text-sm text-muted-foreground">{$_('admin.repairPayments.lastPage', {locale: $lang})}</p>
            {/if}
        {/if}
    </Card.Content>
</Card.Root>

<Dialog.Root bind:open={confirmOpen}>
    <Dialog.Content>
        <Dialog.Header>
            <Dialog.Title>{$_('admin.repairPayments.confirmTitle', {locale: $lang})}</Dialog.Title>
            <Dialog.Description>
                <div class="flex flex-col gap-3">
                    {#if plan}
                        <p>{$_('admin.repairPayments.confirmBody', {locale: $lang, values: {count: formatNumber(plan.restoreCount, $lang), total: formatMoney(plan.restoreTotal, $lang)}})}</p>
                    {/if}
                    <p>{$_('admin.repairPayments.noMoneyMoves', {locale: $lang})}</p>
                    <div class="flex justify-end gap-2">
                        <Button variant="outline" on:click={() => (confirmOpen = false)}>
                            {$_('actions.cancel', {locale: $lang})}
                        </Button>
                        <Button on:click={confirmApply} disabled={!canApply}>
                            {$_('admin.repairPayments.confirmApply', {locale: $lang})}
                        </Button>
                    </div>
                </div>
            </Dialog.Description>
        </Dialog.Header>
    </Dialog.Content>
</Dialog.Root>
