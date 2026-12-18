<script lang="ts">
    /** Admin panel of a Pieces withdrawal: Approve, Re-sync, sync time + diff, link to the user's pieces ledger. */
    import {createEventDispatcher} from "svelte";
    import {Button} from "$lib/components/ui/button";
    //@ts-ignore
    import * as Card from "$lib/components/ui/card";
    //@ts-ignore
    import * as Table from "$lib/components/ui/table";
    import {Badge} from "$lib/components/ui/badge";
    import {toResult} from "$lib/utility";
    import {api} from "../../../../../store";
    import {toast} from "svelte-sonner";
    import {invalidateAll} from "$app/navigation";
    import type {WithdrawalRes} from "$lib/api/core/data-contracts";
    import {LucideLoader} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang, formatDateTime, formatNumber} from "$lib/i18n";
    import {approvalStates, approvalStateFor} from "../approval";
    import ApprovePiecesWithdrawal from "./ApprovePiecesWithdrawal.svelte";
    import {parsePiecesWithdrawal, piecesWithdrawalView, resyncAllowed} from "./legs";

    export let withdrawal: WithdrawalRes;

    const dispatch = createEventDispatcher<{updated: WithdrawalRes}>();
    let syncing = false;

    $: state = approvalStateFor(withdrawal.principal.id, $approvalStates);
    $: view = piecesWithdrawalView(withdrawal, {admin: true});
    $: canResync = resyncAllowed(withdrawal, state) && !syncing;
    $: pending = withdrawal.principal.status.status === 'Pending';

    async function resync() {
        if (!canResync) return;
        syncing = true;
        await toResult(() => $api.vWithdrawalSyncCreate(withdrawal.principal.id, "1.0"), $_('withdrawals.pieces.admin.resyncFailed', {locale: $lang}))
            .match({
                ok: async (res) => {
                    // only a fully valid payload may replace what Approve is gated on
                    const fresh = parsePiecesWithdrawal(res);
                    if (fresh && fresh.principal.id === withdrawal.principal.id) {
                        withdrawal = fresh;
                        dispatch('updated', fresh);
                    }
                    toast.info($_('withdrawals.pieces.admin.resynced', {locale: $lang}));
                    invalidateAll();
                },
                err: (e) => {
                    console.error(e);
                    toast.error(e.detail ?? e.type);
                },
            });
        syncing = false;
    }
</script>

<Card.Root data-testid="pieces-admin">
    <Card.Header>
        <Card.Title>{$_('withdrawals.pieces.admin.title', {locale: $lang})}</Card.Title>
        <Card.Description class="flex flex-wrap items-center gap-2">
            {#if view.sync?.syncedAt}
                {$_('withdrawals.pieces.admin.syncedAt', {locale: $lang, values: {at: formatDateTime(view.sync.syncedAt, $lang)}})}
            {:else}
                {$_('withdrawals.pieces.admin.neverSynced', {locale: $lang})}
            {/if}
            {#if view.sync?.verified === false}
                <Badge variant="destructive" data-testid="unverified-badge">{$_('withdrawals.pieces.admin.unverified', {locale: $lang})}</Badge>
            {:else if view.sync?.verified === true}
                <Badge variant="outline">{$_('withdrawals.pieces.admin.verified', {locale: $lang})}</Badge>
            {/if}
        </Card.Description>
    </Card.Header>
    <Card.Content class="flex flex-col gap-4">
        <div class="flex flex-wrap items-start gap-4">
            {#if pending}
                {#key withdrawal.principal.id}
                    <ApprovePiecesWithdrawal {withdrawal} on:updated={(e) => { withdrawal = e.detail; dispatch('updated', e.detail); }}/>
                {/key}
            {/if}
            <Button variant="outline" on:click={resync} disabled={!canResync} data-testid="resync">
                {#if syncing}<LucideLoader class="mr-2 h-4 w-4 animate-spin"/>{/if}
                {$_('withdrawals.pieces.admin.resync', {locale: $lang})}
            </Button>
            <Button variant="ghost" href="/wallets/{withdrawal.wallet.id}/pieces" data-testid="pieces-link">
                {$_('withdrawals.pieces.admin.viewPieces', {locale: $lang})}
            </Button>
        </div>
        {#if view.sync && view.sync.diff.length > 0}
            <div data-testid="sync-diff">
                <p class="text-sm font-medium mb-1">{$_('withdrawals.pieces.admin.diffTitle', {locale: $lang})}</p>
                <Table.Root>
                    <Table.Header>
                        <Table.Row>
                            <Table.Head>{$_('withdrawals.pieces.admin.diffPiece', {locale: $lang})}</Table.Head>
                            <Table.Head>{$_('withdrawals.pieces.admin.diffField', {locale: $lang})}</Table.Head>
                            <Table.Head class="text-right">{$_('withdrawals.pieces.admin.diffBefore', {locale: $lang})}</Table.Head>
                            <Table.Head class="text-right">{$_('withdrawals.pieces.admin.diffAfter', {locale: $lang})}</Table.Head>
                        </Table.Row>
                    </Table.Header>
                    <Table.Body>
                        {#each view.sync.diff as d}
                            <Table.Row>
                                <Table.Cell class="font-mono text-xs">{d.lotId.slice(0, 8)}…</Table.Cell>
                                <Table.Cell>{d.field}</Table.Cell>
                                <Table.Cell class="text-right tabular-nums">{formatNumber(d.before, $lang, {minimumFractionDigits: 2, maximumFractionDigits: 2})}</Table.Cell>
                                <Table.Cell class="text-right tabular-nums">{formatNumber(d.after, $lang, {minimumFractionDigits: 2, maximumFractionDigits: 2})}</Table.Cell>
                            </Table.Row>
                        {/each}
                    </Table.Body>
                </Table.Root>
            </div>
        {/if}
    </Card.Content>
</Card.Root>
