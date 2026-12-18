<script lang="ts">
    /**
     * A create whose answer was lost (or whose key belongs to a committed withdrawal). Shown on the
     * withdrawals page as well as in the dialog, whatever the current create mode: the customer can
     * always settle it. "Try again" re-sends the SAME request (same clientRequestId, same body), which
     * the server answers with the original withdrawal or handles exactly once.
     */
    import {createEventDispatcher, onMount} from "svelte";
    import {Button} from "$lib/components/ui/button";
    import {api} from "../../../../../store";
    import {toast} from "svelte-sonner";
    import {invalidateAll} from "$app/navigation";
    import {LucideLoader} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    import {callPieces} from "./call";
    import {classifyCreateCall} from "./create-send";
    import {createLock, isSourceCreateReq, retryUnresolvedCreate, syncCreateLock} from "./create-lock";
    import {parseSourceQuote} from "./sources";

    /** the signed-in user's id: the marker belongs to them alone */
    export let owner: string;

    const dispatch = createEventDispatcher<{created: void; refused: void}>();
    let conflictId: string | null = null;

    onMount(() => syncCreateLock(owner));

    async function retry() {
        conflictId = null;
        const failed = $_('withdrawals.create.failed', {locale: $lang});
        const out = await retryUnresolvedCreate(owner, async (req, pending) => {
            // v2.0 single-source body, or a v1 picks body kept from before the upgrade: re-sent exactly as stored
            if (isSourceCreateReq(req)) {
                const r = await callPieces(() => $api.vWithdrawalSourceCreate("1.0", req), failed);
                return classifyCreateCall(r, req, pending.totalGross, (v) => parseSourceQuote(v, {source: req.source, amount: req.amount}), failed);
            }
            const r = await callPieces(() => $api.vWithdrawalPiecesCreate("1.0", req), failed);
            return classifyCreateCall(r, req, pending.totalGross, req.picks, failed);
        });
        if (out.kind === 'created') {
            toast.info($_('withdrawals.pieces.reconcile.created', {locale: $lang}));
            invalidateAll();
            dispatch('created');
        } else if (out.kind === 'conflict') {
            conflictId = out.withdrawalId;
            toast.error($_('withdrawals.pieces.problem.idempotency_conflict', {locale: $lang}));
        } else if (out.kind === 'ambiguous') {
            toast.error($_('withdrawals.pieces.reconcile.failed', {locale: $lang}));
        } else if (out.kind !== 'locked' && out.kind !== 'nothing') {
            // refused for real: nothing was reserved, start again
            toast.info($_('withdrawals.pieces.reconcile.none', {locale: $lang}));
            dispatch('refused');
        }
    }
</script>

{#if $createLock === 'busy'}
    <div class="flex items-center gap-2 text-sm text-muted-foreground" data-testid="create-busy">
        <LucideLoader class="h-4 w-4 animate-spin"/>
        {$_('withdrawals.pieces.creating', {locale: $lang})}
    </div>
{:else if $createLock === 'unknown' || $createLock === 'resolving'}
    <div class="flex flex-col gap-2" data-testid="create-locked">
        {#if !conflictId}
            <!-- the answer was lost (5xx, network, empty body): a withdrawal MAY exist, so never say "nothing was withdrawn" here -->
            <p class="text-sm text-destructive" role="alert" data-testid="create-unsure">{$_('withdrawals.sources.unsure', {locale: $lang})}</p>
            <p class="text-xs text-muted-foreground">{$_('withdrawals.pieces.ambiguous', {locale: $lang})}</p>
        {/if}
        {#if conflictId}
            <p class="text-sm" data-testid="create-conflict">
                {$_('withdrawals.pieces.conflictNote', {locale: $lang})}
                <a class="underline" href="/withdrawals/{conflictId}">{$_('withdrawals.card.viewDetails', {locale: $lang})}</a>
            </p>
        {/if}
        <div class="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" href="/withdrawals" data-testid="view-list">{$_('withdrawals.pieces.viewList', {locale: $lang})}</Button>
            <Button variant="outline" size="sm" on:click={retry} disabled={$createLock === 'resolving'} data-testid="retry-lost">
                {#if $createLock === 'resolving'}<LucideLoader class="mr-2 h-4 w-4 animate-spin"/>{/if}
                {$_('withdrawals.pieces.retryLost', {locale: $lang})}
            </Button>
        </div>
    </div>
{/if}
