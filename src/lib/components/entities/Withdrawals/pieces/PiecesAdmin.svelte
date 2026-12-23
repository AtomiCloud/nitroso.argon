<script lang="ts">
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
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
    import {lang, formatEventDateTime, formatNumber} from "$lib/i18n";
    import {approvalStates, approvalStateFor} from "../approval";
    import ApprovePiecesWithdrawal from "./ApprovePiecesWithdrawal.svelte";
    import PayByHandDialog from "./PayByHandDialog.svelte";
    import RejectWithdrawal from "../RejectWithdrawal.svelte";
    import {heldBlocksActions, HELD_BLOCKS_KEY} from "./pay-by-hand";
    import {parsePiecesWithdrawal, piecesWithdrawalView, reevaluatePiecesApproval, resyncAllowed} from "./legs";
    import {adminActionPlan} from "./admin-panel";
    import CancelWithdrawal from "../CancelWithdrawal.svelte";
    import ApprovalNotice from "../ApprovalNotice.svelte";
    import {SENDING_NOTICE} from "../live-status";

    export let withdrawal: WithdrawalRes;
    /** the signed-in user: Cancel is the owner's own action (canCancelPieces), shown here as a secondary button */
    export let currentUserId: string | null = null;
    /** the page's live re-read (Withdrawal.svelte's poller); the in-flight note only shows where the page gives it */
    export let onRefreshLive: (() => void) | null = null;
    export let refreshingLive = false;
    /** the page's live updates gave up (Withdrawal.svelte): said once, here, next to the one Refresh link */
    export let stalled = false;

    const dispatch = createEventDispatcher<{updated: WithdrawalRes}>();
    let syncing = false;

    $: state = approvalStateFor(withdrawal.principal.id, $approvalStates);
    $: view = piecesWithdrawalView(withdrawal, {admin: true});
    $: canResync = resyncAllowed(withdrawal, state) && !syncing;
    // which ONE action leads; every "may it" answer comes from the existing gates (see admin-panel.ts). Approve also
    // pays the remaining Pending legs of a Processing / parked withdrawal (e.g. a failover PayNow leg)
    $: plan = adminActionPlan(withdrawal, state, currentUserId);
    $: showReject = plan.showReject;
    $: showApprove = plan.showApprove;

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

<Card.Root data-testid="pieces-admin" class="rounded-3xl">
    <Card.Header class="pb-3">
        <Card.Title class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{$_('withdrawals.admin.action', {locale: $lang})}</Card.Title>
        <Card.Description class="flex flex-wrap items-center gap-2">
            {#if view.sync?.syncedAt}
                <EventTime value={view.sync.syncedAt} reserve={reserveEventTime($_('withdrawals.pieces.admin.syncedAt', {locale: $lang, values: {at: formatEventDateTime(view.sync.syncedAt, $lang, null)}}))}>{$_('withdrawals.pieces.admin.syncedAt', {locale: $lang, values: {at: formatEventDateTime(view.sync.syncedAt, $lang, $viewerTz)}})}</EventTime>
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
    <Card.Content class="flex flex-col gap-3">
        {#if stalled}
            <!-- said whenever the page's live updates gave up, whichever Refresh link is on screen below -->
            <p class="order-first text-center text-xs text-muted-foreground" data-testid="live-stalled">{$_('withdrawals.approve.liveStalled', {locale: $lang})}</p>
        {/if}
        <!-- plan.primary decides what leads: Approve while it may be pressed, else the in-flight note above it -->
        {#if plan.showLiveNotice && onRefreshLive}
            <!-- the notice and live polling of #416, drawn by the same ApprovalNotice that locks Approve -->
            <div data-testid="live-hint" data-lead={plan.primary === 'sending'} class={plan.primary === 'approve' ? 'order-2' : 'order-1'}>
                <ApprovalNotice notice={SENDING_NOTICE} {withdrawal} refreshing={refreshingLive} on:refresh={() => onRefreshLive?.()}/>
            </div>
        {/if}
        {#if showApprove}
            <div class={plan.primary === 'approve' ? 'order-1' : 'order-2'} data-lead={plan.primary === 'approve'}>
                {#key withdrawal.principal.id}
                    <ApprovePiecesWithdrawal {withdrawal} wide on:updated={(e) => { withdrawal = e.detail; dispatch('updated', e.detail); }}/>
                {/key}
            </div>
        {/if}
        <!-- always on screen on a pending withdrawal: disabled with the reason when it cannot be used -->
        <div class="order-2 min-w-0" data-testid="pay-by-hand">
            <PayByHandDialog {withdrawal} {currentUserId} on:updated={(e) => { withdrawal = e.detail; dispatch('updated', e.detail); }}/>
        </div>
        {#if showReject || plan.showCancel}
            <div class="order-3 grid grid-cols-1 gap-2 {showReject && plan.showCancel ? 'min-[420px]:grid-cols-2' : ''}">
                {#if showReject}
                    <!-- zinc's Reject (admin only) releases the reserve; same dialog + required note as the legacy screen -->
                    <div data-testid="pieces-reject" class="min-w-0 [&>*]:w-full">
                        <RejectWithdrawal withdrawal={withdrawal.principal} secondary blockedReason={heldBlocksActions(withdrawal.legs) ? $_(HELD_BLOCKS_KEY, {locale: $lang}) : null}/>
                    </div>
                {/if}
                {#if plan.showCancel}
                    <div class="min-w-0 [&>*]:w-full">
                        <CancelWithdrawal withdrawal={withdrawal.principal} userId={withdrawal.user?.id ?? ''} secondary blockedReason={heldBlocksActions(withdrawal.legs) ? $_(HELD_BLOCKS_KEY, {locale: $lang}) : null}/>
                    </div>
                {/if}
            </div>
        {/if}
        <div class="order-4 flex flex-wrap items-center justify-center gap-x-2">
            <!-- a fallback: the server re-checks by itself and the page updates on its own -->
            <Button variant="link" class="min-h-[44px] px-2 text-muted-foreground" on:click={resync} disabled={!canResync} data-testid="resync">
                {#if syncing}<LucideLoader class="mr-1 h-3 w-3 animate-spin"/>{/if}
                {$_(syncing ? 'actions.resyncing' : 'withdrawals.pieces.admin.resync', {locale: $lang})}
            </Button>
            <Button variant="link" class="min-h-[44px] px-2 text-muted-foreground" href="/wallets/{withdrawal.wallet.id}/pieces" data-testid="pieces-link">
                {$_('withdrawals.pieces.admin.viewPieces', {locale: $lang})}
            </Button>
        </div>
        {#if view.sync && view.sync.diff.length > 0}
            <div data-testid="sync-diff" class="order-5">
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
