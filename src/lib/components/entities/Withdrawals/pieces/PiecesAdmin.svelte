<script lang="ts">
    /** Admin panel of a Pieces withdrawal: Approve, Re-sync, sync time + diff, link to the user's pieces ledger. */
    import {createEventDispatcher} from "svelte";
    import {Button} from "$lib/components/ui/button";
    //@ts-ignore
    import * as Card from "$lib/components/ui/card";
    //@ts-ignore
    import * as Table from "$lib/components/ui/table";
    import {Badge} from "$lib/components/ui/badge";
    import {callPieces} from "./call";
    import {api} from "../../../../../store";
    import {toast} from "svelte-sonner";
    import {invalidateAll} from "$app/navigation";
    import type {WithdrawalRes} from "$lib/api/core/data-contracts";
    import {LucideLoader} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {noteAction} from "../live-status";
    import {lang, formatDateTime, formatNumber} from "$lib/i18n";
    import {approvalStates, approvalStateFor} from "../approval";
    import ApprovePiecesWithdrawal from "./ApprovePiecesWithdrawal.svelte";
    import RejectWithdrawal from "../RejectWithdrawal.svelte";
    import {canRejectPieces, parsePiecesWithdrawal, piecesWithdrawalView, reevaluatePiecesApproval, resyncAllowed} from "./legs";

    export let withdrawal: WithdrawalRes;

    const dispatch = createEventDispatcher<{updated: WithdrawalRes}>();
    let syncing = false;

    $: state = approvalStateFor(withdrawal.principal.id, $approvalStates);
    $: view = piecesWithdrawalView(withdrawal, {admin: true});
    $: canResync = resyncAllowed(withdrawal, state) && !syncing;
    // Approve also pays the remaining Pending legs of a Processing / parked withdrawal (e.g. a failover PayNow leg)
    $: showReject = canRejectPieces(withdrawal);
    $: showApprove =['Pending', 'Processing', 'RequireManualIntervention'].includes(withdrawal.principal.status.status ?? '');

    async function resync() {
        if (!canResync) return;
        syncing = true;
        noteAction();
        const id = withdrawal.principal.id;
        const r = await callPieces(() => $api.vWithdrawalSyncCreate(id, "1.0"), $_('withdrawals.pieces.admin.resyncFailed', {locale: $lang}));
        // a re-sync only counts when it answers with a valid withdrawal of THIS id
        const synced = r.kind === 'ok' ? parsePiecesWithdrawal(r.data) : null;
        if (r.kind === 'ok' && synced && synced.principal.id === id) {
            // the sync response only refreshes the screen; what unlocks Approve is a fresh GET
            const fresh = synced;
            if (fresh && fresh.principal.id === id) {
                withdrawal = fresh;
                dispatch('updated', fresh);
            }
            void reevaluatePiecesApproval(id, async () => {
                const res = await $api.vWithdrawalDetail2(id, "1.0", undefined, {cache: 'no-store'});
                if (!res.ok) throw new Error('reload failed');
                const reread = parsePiecesWithdrawal(res.data);
                if (reread && reread.principal.id === id) {
                    withdrawal = reread;
                    dispatch('updated', reread);
                }
                return res.data;
            });
            toast.info($_('withdrawals.pieces.admin.resynced', {locale: $lang}));
            invalidateAll();
        } else {
            if (r.kind === 'problem') console.error(r.problem);
            toast.error((r.kind === 'problem' ? r.problem.detail : null) ?? $_('withdrawals.pieces.admin.resyncFailed', {locale: $lang}));
        }
        syncing = false;
        noteAction();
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
            {#if showApprove}
                {#key withdrawal.principal.id}
                    <ApprovePiecesWithdrawal {withdrawal} on:updated={(e) => { withdrawal = e.detail; dispatch('updated', e.detail); }}/>
                {/key}
            {/if}
            <!-- a fallback: the server re-checks by itself and the page updates on its own -->
            <Button variant="link" class="px-0" on:click={resync} disabled={!canResync} data-testid="resync">
                {#if syncing}<LucideLoader class="mr-1 h-3 w-3 animate-spin"/>{/if}
                {$_(syncing ? 'actions.resyncing' : 'withdrawals.pieces.admin.resync', {locale: $lang})}
            </Button>
            <Button variant="ghost" href="/wallets/{withdrawal.wallet.id}/pieces" data-testid="pieces-link">
                {$_('withdrawals.pieces.admin.viewPieces', {locale: $lang})}
            </Button>
            {#if showReject}
                <!-- zinc's Reject (admin only) releases the reserve; same dialog + required note as the legacy screen -->
                <div data-testid="pieces-reject">
                    <RejectWithdrawal withdrawal={withdrawal.principal}/>
                </div>
            {/if}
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
