<script lang="ts">
    /**
     * The "Withdraw" entry on the withdrawals page. It asks zinc whether the
     * pieces flow is live (GET /Withdrawal/sources, contract v2.0):
     *  - 400 pieces_not_enabled or 404 (endpoint not deployed yet) → the
     *    EXISTING withdraw form, untouched, so this can ship before the flag;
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
    import {createLock, syncCreateLock} from "./pieces/create-lock";
    import {callPieces} from "./pieces/call";
    import {problemI18nKey, shouldUseLegacyForm, type ProblemLike} from "./pieces/problem";
    import {parseSources} from "./pieces/sources";

    export let userId: string;
    export let wallet: WalletPrincipalRes;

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
        if (shouldUseLegacyForm(r.problem)) {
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
{#if mode === "legacy" && $createLock !== null}
    <Button class="w-full max-w-80" disabled data-testid="legacy-blocked">{$_('withdrawals.create.trigger', {locale: $lang})}</Button>
{:else if mode === "legacy"}
    <CreateWithdrawal {userId} {wallet}/>
{:else if mode === "pieces" && initial}
    <CreateSourceWithdrawal {initial} owner={userId}/>
{:else if mode === "error"}
    <div class="flex flex-col gap-2 w-full max-w-80" role="alert">
        <p class="text-sm text-destructive">{$_(problemI18nKey(failure) ?? 'withdrawals.pieces.loadFailed', {locale: $lang})}</p>
        <Button variant="outline" size="sm" on:click={probe}>{$_('actions.retry', {locale: $lang})}</Button>
    </div>
{:else}
    <Button class="w-full max-w-80" disabled>
        <LucideLoader class="mr-2 h-4 w-4 animate-spin"/>
        {$_('withdrawals.create.trigger', {locale: $lang})}
    </Button>
{/if}
