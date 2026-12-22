<script lang="ts">
    /**
     * The "Withdraw" entry on the withdrawals page. It asks zinc whether the
     * pieces flow is live (GET /Withdrawal/sources, contract v2.0):
     *  - 400 pieces_not_enabled or 404 (endpoint not deployed yet) → the
     *    EXISTING withdraw form, untouched, so this can ship before the flag;
     *  - 409 pieces_unavailable with data.legacyWithdrawal (zinc #133) → the same classic form;
     *  - success → the single-source screen (one row per card + PayNow);
     *  - anything else (5xx, network, 401) → an error with Retry. Never the
     *    legacy form: zinc rejects it with withdrawal_flow_upgraded once pieces
     *    are on, and we must not guess which flow is live.
     */
    import {onMount} from "svelte";
    import {Button} from "$lib/components/ui/button";
    import {api} from "../../../../store";
    import type {WalletPrincipalRes, WithdrawalSourcesRes} from "$lib/api/core/data-contracts";
    import {LucideLoader} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    import CreateWithdrawal from "./CreateWithdrawal.svelte";
    import CreateSourceWithdrawal from "./pieces/CreateSourceWithdrawal.svelte";
    import UnresolvedCreate from "./pieces/UnresolvedCreate.svelte";
    import BottomSheet from "$lib/components/core/BottomSheet.svelte";
    import {createLock, syncCreateLock} from "./pieces/create-lock";
    import {callPieces} from "./pieces/call";
    import {isLegacyWithdrawalFallback, problemI18nKey, shouldUseLegacyForm, type ProblemLike} from "./pieces/problem";
    import {parseSources} from "./pieces/sources";

    export let userId: string;
    export let wallet: WalletPrincipalRes;
    /** the withdraw sheet is open (bindable: the wallet header opens it) */
    export let open = false;
    /** show the "Make a Withdrawal" button (withdrawals page); the wallet home has its own Withdraw button */
    export let showTrigger = true;

    type Mode = "loading" | "legacy" | "pieces" | "error";
    let mode: Mode = "loading";
    let initial: WithdrawalSourcesRes | null = null;
    let failure: ProblemLike | null = null;

    async function probe() {
        mode = "loading";
        failure = null;
        // decided on the REAL http status: a body's own status field is never trusted here
        const r = await callPieces(() => $api.vWithdrawalSourcesDetail("1.0"), $_('withdrawals.pieces.loadFailed', {locale: $lang}));
        if (r.kind === "ok") {
            const parsed = parseSources(r.data);
            if (parsed) {
                initial = parsed;
                mode = "pieces";
            } else {
                mode = "error";
            }
            return;
        }
        if (shouldUseLegacyForm(r.problem) || isLegacyWithdrawalFallback(r.problem)) {
            mode = "legacy";
            return;
        }
        failure = r.problem;
        console.error(r.problem);
        mode = "error";
    }

    // this user's unresolved Pieces create must be settled before ANY other create (legacy included) can start
    syncCreateLock(userId);
    onMount(probe);
</script>

<!-- recovery of a lost create is available whatever the create mode is (even if the flag was turned off meanwhile) -->
<UnresolvedCreate owner={userId}/>
{#if !showTrigger && open && (mode === "loading" || mode === "error" || (mode === "legacy" && $createLock !== null))}
    <!-- opened from the wallet header before the flow is known (or while it cannot start): say why, in the sheet -->
    <BottomSheet open title={$_('withdrawals.sheet.title', {locale: $lang})} testid="withdraw-sheet" on:close={() => (open = false)}>
        {#if mode === "loading"}
            <div class="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
                <LucideLoader class="h-4 w-4 animate-spin" aria-hidden="true"/>
                {$_('withdrawals.pieces.loading', {locale: $lang})}
            </div>
        {:else if mode === "error"}
            <div class="flex flex-col gap-2" role="alert">
                <p class="text-sm text-destructive">{$_(problemI18nKey(failure) ?? 'withdrawals.pieces.loadFailed', {locale: $lang})}</p>
                <Button variant="outline" class="min-h-11" on:click={probe}>{$_('actions.retry', {locale: $lang})}</Button>
            </div>
        {:else}
            <p class="text-sm" data-testid="legacy-blocked-sheet">{$_('withdrawals.sheet.blocked', {locale: $lang})}</p>
        {/if}
    </BottomSheet>
{/if}
{#if mode === "legacy" && $createLock !== null}
    {#if showTrigger}
    <Button class="w-full max-w-80" disabled data-testid="legacy-blocked">{$_('withdrawals.create.trigger', {locale: $lang})}</Button>
    {/if}
{:else if mode === "legacy"}
    <CreateWithdrawal {userId} {wallet} bind:open {showTrigger}/>
{:else if mode === "pieces" && initial}
    <CreateSourceWithdrawal {initial} owner={userId} bind:open {showTrigger} on:legacy={() => (mode = "legacy")}/>
{:else if mode === "error" && showTrigger}
    <div class="flex flex-col gap-2 w-full max-w-80" role="alert">
        <p class="text-sm text-destructive">{$_(problemI18nKey(failure) ?? 'withdrawals.pieces.loadFailed', {locale: $lang})}</p>
        <Button variant="outline" size="sm" on:click={probe}>{$_('actions.retry', {locale: $lang})}</Button>
    </div>
{:else if showTrigger}
    <Button class="w-full max-w-80" disabled>
        <LucideLoader class="mr-2 h-4 w-4 animate-spin"/>
        {$_('withdrawals.create.trigger', {locale: $lang})}
    </Button>
{/if}
