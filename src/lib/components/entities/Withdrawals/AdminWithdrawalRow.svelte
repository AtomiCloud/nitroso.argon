<script lang="ts">
    /**
     * ONE withdrawal of the admin list, as a compact row (desktop: one line of columns; phone: 3 short lines):
     *   @username + two copy buttons (user id / withdrawal id, never shown as text) | amount (fee / net small) |
     *   part chips | age | card-window badge | Approve (where it applies).
     * Everything else (links, every leg with its top-up dates, exact time, payee, warnings, the other actions) is in the
     * expanded view. The row only shows what zinc's one-call list returned; nothing is decided here.
     */
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    import {Badge} from "$lib/components/ui/badge";
    import {Button} from "$lib/components/ui/button";
    import {ChevronDown, Hash, User} from "lucide-svelte";
    import {CreditCard, Landmark} from "lucide-svelte";
    import {toast} from "svelte-sonner";
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatSgd, formatEventDate, formatEventDateTime} from "$lib/i18n";
    import type {AdminWithdrawalListRowRes, WithdrawalRes} from "$lib/api/core/data-contracts";
    import {api} from "../../../../store";
    import {WITHDRAWAL_STATUS_BADGE} from "../../../../routes/withdrawals/withdrawal_status";
    import {approvalStates, approvalStateFor, isPiecesFlow, pendingActionsAllowed, pendingNonPaymentActionsAllowed} from "./approval";
    import {hasCardMoney} from "./paynow-card-check";
    import {loadListDetail, type ListDetail} from "./list-detail";
    import {deadlineView, rowActions, rowAsWithdrawal, rowChips, rowLines} from "./admin-list";
    import {relativeAge} from "./list-card";
    import {readablePhone} from "./pieces/where-money";
    import {isCardRefund} from "./withdrawal";
    import ListLegLine from "./ListLegLine.svelte";
    import ApproveWithdrawal from "./ApproveWithdrawal.svelte";
    import ApprovePiecesWithdrawal from "./pieces/ApprovePiecesWithdrawal.svelte";
    import CompleteWithdrawalManual from "./CompleteWithdrawalManual.svelte";
    import RejectWithdrawal from "./RejectWithdrawal.svelte";
    import {heldBlocksActions, HELD_BLOCKS_KEY} from "./pieces/pay-by-hand";
    import CancelWithdrawal from "./CancelWithdrawal.svelte";
    import PayoutStatus from "./PayoutStatus.svelte";
    import WithdrawalPayoutDetails from "./WithdrawalPayoutDetails.svelte";

    export let row: AdminWithdrawalListRowRes;
    /** the minute clock of the page, so "3 h ago" and the card-window days move */
    export let now: Date;
    export let isAdmin = true;
    /** the signed-in user: Cancel is the owner's own action */
    export let currentUserId: string | null = null;
    export let onUpdated: (principal: AdminWithdrawalListRowRes['principal']) => void = () => {};
    /** the whole fresh read an Approve answered with: the row is updated from it, not kept stale until a reload */
    export let onFresh: (fresh: WithdrawalRes) => void = () => {};
    export let open = false;

    const MAX_CHIPS = 4;
    $: p = row.principal;
    $: status = p.status?.status ?? '';
    $: chips = rowChips(row, now);
    $: shown = chips.slice(0, MAX_CHIPS);
    $: hidden = chips.length - shown.length;
    $: lines = rowLines(row);
    $: asWithdrawal = rowAsWithdrawal(row);
    $: deadline = deadlineView(row.deadline, now);
    $: age = relativeAge(p.createAt, now);
    $: actions = rowActions(row, isAdmin);
    $: pieces = isPiecesFlow(p);
    $: estimate = !pieces && isCardRefund(p.record) && row.plannedCards.length > 0 && row.refunds.length === 0;
    $: state = approvalStateFor(p.id, $approvalStates);
    $: username = (row.user.username ?? '').trim();
    $: needsCheck = !pieces && !isCardRefund(p.record) && status === 'Pending';
    const AGO = {justNow: 'withdrawals.listCard.ago.justNow', minutes: 'withdrawals.listCard.ago.minutes', hours: 'withdrawals.listCard.ago.hours', days: 'withdrawals.listCard.ago.days'} as const;
    const aria = (key: string) => $_(key, {locale: $lang});

    async function copy(text: string, doneKey: string) {
        try {
            await navigator.clipboard.writeText(text);
            toast.info($_(doneKey, {locale: $lang}));
        } catch (e) {
            console.error(e);
            toast.error($_('withdrawals.listCard.copyFailed', {locale: $lang}));
        }
    }

    // the one read an expanded old-style PayNow row needs: could part of it have gone to a card? (needs the gateway on
    // zinc's side, so it is NOT in the list)
    let detail: ListDetail | null = null;
    let checking = false;
    let checked = false;
    $: if (open && needsCheck && !checked) {
        checked = true;
        void runCheck();
    }
    async function runCheck() {
        checking = true;
        try {
            detail = await loadListDetail({
                detail: id => $api.vWithdrawalDetail2(id, "1.0", undefined, {cache: 'no-store'}),
                refundable: uid => $api.vWithdrawalRefundableDetail(uid, "1.0", {cache: 'no-store'}),
                preview: id => $api.vAdminWithdrawalCardRefundPreview(id, "1.0", {cache: 'no-store'}),
            }, p.id);
        } catch {
            detail = null;
        }
        checking = false;
    }

    // a click on the row (not on a link, button or dialog inside it) opens / closes it
    function rowClick(e: MouseEvent) {
        if ((e.target as HTMLElement).closest('a,button,input,[role="dialog"],[data-no-toggle]')) return;
        open = !open;
    }
    // the full sentence; a window zinc closed while its date is still ahead has no date (it would read as "open")
    const deadlineText = (d: NonNullable<typeof deadline>) =>
        $_(d.closedEarly ? 'withdrawals.listCard.windowClosedEarly' : d.closed ? 'withdrawals.listCard.windowClosed' : 'withdrawals.listCard.windowCloses', {locale: $lang, values: {date: formatEventDate(d.at, $lang, $viewerTz), days: d.days}});
    const badge = (s: string) => WITHDRAWAL_STATUS_BADGE[s]?.color ?? '';
</script>

<div class="rounded-xl border bg-card text-card-foreground" data-testid="admin-row" data-open={open} data-status={status}>
    <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
    <div class="grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-3 py-2.5 xl:grid-cols-[minmax(15rem,1.4fr)_10rem_minmax(11rem,2.2fr)_9.5rem_8.5rem_12.5rem] xl:gap-y-0" on:click={rowClick}>
        <!-- customer -->
        <div class="flex min-w-0 items-center gap-1" data-testid="admin-row-user">
            <button type="button" class="inline-flex h-9 w-8 shrink-0 items-center justify-center rounded-md hover:bg-muted" aria-expanded={open} aria-controls="row-{p.id}" aria-label={aria(open ? 'withdrawals.listCard.collapse' : 'withdrawals.listCard.expand')} title={aria(open ? 'withdrawals.listCard.collapse' : 'withdrawals.listCard.expand')} on:click={() => (open = !open)} data-testid="admin-row-toggle">
                <ChevronDown class="h-4 w-4 transition-transform {open ? 'rotate-180' : ''}"/>
            </button>
            <span class="min-w-0 truncate font-semibold" data-testid="admin-row-username">@{username}</span>
            <button type="button" class="inline-flex h-9 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted" aria-label={aria('withdrawals.listCard.copyUserId')} title={aria('withdrawals.listCard.copyUserId')} on:click={() => copy(row.user.id, 'withdrawals.listCard.copied')} data-testid="copy-user-id">
                <User class="h-3.5 w-3.5"/>
            </button>
            <button type="button" class="inline-flex h-9 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted" aria-label={aria('withdrawals.listCard.copyWithdrawalId')} title={aria('withdrawals.listCard.copyWithdrawalId')} on:click={() => copy(p.id, 'withdrawals.listCard.copiedWithdrawal')} data-testid="copy-withdrawal-id">
                <Hash class="h-3.5 w-3.5"/>
            </button>
        </div>
        <!-- age + status (phone: top right; desktop: its own columns) -->
        <div class="flex items-center justify-end gap-2 text-xs text-muted-foreground xl:order-4 xl:justify-start" data-testid="admin-row-age" title={formatEventDateTime(p.createAt, $lang, $viewerTz)}>
            <span class="whitespace-nowrap">{#if age}{$_(AGO[age.unit], {locale: $lang, values: {count: 'value' in age ? age.value : 0}})}{/if}</span>
            {#if status && status !== 'Pending'}<Badge class="px-2 py-0 {badge(status)}" data-testid="admin-row-status">{$_(`withdrawals.status.${status}`, {locale: $lang})}</Badge>{/if}
        </div>
        <!-- amount -->
        <div class="min-w-0 xl:order-2" data-testid="admin-row-amount">
            <div class="font-semibold tabular-nums">{formatMoney(row.amount, $lang)}</div>
            <div class="hidden text-[11px] leading-tight text-muted-foreground tabular-nums xl:block">
                {#if row.fee != null && row.net != null}{$_('withdrawals.listCard.feeNet', {locale: $lang, values: {fee: formatMoney(row.fee, $lang), net: formatMoney(row.net, $lang)}})}{:else}{$_('withdrawals.listCard.feeAtApproval', {locale: $lang})}{/if}
            </div>
        </div>
        <!-- card window -->
        <div class="flex justify-end xl:order-5 xl:justify-start" data-testid="admin-row-window">
            {#if deadline}
                <span class="whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold {deadline.urgent ? 'border-destructive text-destructive' : 'text-muted-foreground'}" data-testid="admin-row-deadline" data-urgent={deadline.urgent} title={deadlineText(deadline)}>
                    {$_(deadline.closed ? 'withdrawals.listCard.windowClosedShort' : 'withdrawals.listCard.windowShort', {locale: $lang, values: {days: deadline.days}})}
                </span>
            {/if}
        </div>
        <!-- parts + actions: one phone line; two columns on desktop -->
        <div class="col-span-2 flex flex-wrap items-center gap-1.5 xl:contents">
            <div class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 xl:order-3" data-testid="admin-row-chips">
                {#each shown as c (c.key)}
                    <span class="inline-flex max-w-full items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] sm:px-2 sm:text-xs {c.held === 'stale' ? 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200' : c.held === 'held' ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200' : 'bg-muted'}" data-held={c.held} data-rail={c.rail} data-estimate={c.estimate ? 'true' : undefined} title={c.estimate ? aria('withdrawals.listCard.plannedEstimate') : undefined}>
                        {#if c.rail === 'Card'}<CreditCard class="hidden h-3 w-3 shrink-0 text-blue-700 dark:text-blue-300 sm:block"/>{:else}<Landmark class="hidden h-3 w-3 shrink-0 text-violet-700 dark:text-violet-300 sm:block"/>{/if}
                        <span class="truncate">{c.label}</span>
                        <span class="font-semibold tabular-nums">{c.estimate ? '~' : ''}{formatSgd(c.amount, $lang)}</span>
                        {#if c.held}<span class="whitespace-nowrap font-semibold" data-testid="admin-row-held">· {$_(c.held === 'stale' ? 'withdrawals.payByHand.heldChipStale' : 'withdrawals.payByHand.heldChip', {locale: $lang})}</span>{/if}
                    </span>
                {/each}
                {#if hidden > 0}<span class="text-xs text-muted-foreground">{$_('withdrawals.listCard.moreParts', {locale: $lang, values: {count: hidden}})}</span>{/if}
            </div>
            <!-- an approval that needs attention (unknown / blocked / sending) shows its notice: that takes its own line -->
            <div class="flex justify-end {state === 'ready' || state === 'complete' ? 'shrink-0 xl:order-6' : 'w-full xl:order-7 xl:col-span-6'}" data-testid="admin-row-actions">
                {#if actions.approve}
                    <div class="{state === 'ready' || state === 'complete' ? 'w-auto xl:w-48' : 'w-full max-w-md'}" data-no-toggle><ApproveWithdrawal withdrawal={p} refunds={row.refunds} customer={username} on:updated={e => onUpdated(e.detail)}/></div>
                {:else if actions.approvePieces}
                    <!-- the SAME dialog the detail page uses (preview, warnings, locks); it re-reads the list when it is done -->
                    <div class="{state === 'ready' || state === 'complete' ? 'w-auto xl:w-48' : 'w-full max-w-md'}" data-no-toggle data-testid="admin-row-approve-pieces">
                        {#key p.id}<ApprovePiecesWithdrawal withdrawal={asWithdrawal} on:updated={e => { onUpdated(e.detail.principal); onFresh(e.detail); }}/>{/key}
                    </div>
                {/if}
            </div>
        </div>
    </div>

    {#if open}
        <div id="row-{p.id}" class="grid gap-4 border-t px-3 py-3 text-sm lg:grid-cols-2" data-testid="admin-row-details">
            <div class="flex min-w-0 flex-col gap-2">
                <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <a href="/users/{row.user.id}" class="font-semibold underline underline-offset-4" data-testid="admin-row-user-link">@{username}</a>
                    <a href="/wallets/{row.walletId}" class="text-muted-foreground underline underline-offset-4" data-testid="admin-row-wallet-link">{$_('withdrawals.listCard.wallet', {locale: $lang})}</a>
                    <Badge variant="outline" data-testid="admin-row-flow">{$_(pieces ? 'withdrawals.listCard.flowPieces' : 'withdrawals.listCard.flowClassic', {locale: $lang})}</Badge>
                    {#if status}<Badge class="{badge(status)}">{$_(`withdrawals.status.${status}`, {locale: $lang})}</Badge>{/if}
                </div>
                <div class="text-xs text-muted-foreground">
                    {$_('withdrawals.listCard.createdAt', {locale: $lang})}
                    <EventTime value={p.createAt} reserve={reserveEventTime(formatEventDateTime(p.createAt, $lang, null))}>{formatEventDateTime(p.createAt, $lang, $viewerTz)}</EventTime>
                </div>
                <dl class="grid max-w-sm grid-cols-3 gap-2 tabular-nums">
                    <div><dt class="text-xs text-muted-foreground">{$_('withdrawals.listCard.amount', {locale: $lang})}</dt><dd>{formatMoney(row.amount, $lang)}</dd></div>
                    <div><dt class="text-xs text-muted-foreground">{$_('withdrawals.listCard.fee', {locale: $lang})}</dt><dd>{row.fee == null ? '—' : formatMoney(row.fee, $lang)}</dd></div>
                    <div class="font-semibold"><dt class="text-xs font-normal text-muted-foreground">{$_('withdrawals.listCard.net', {locale: $lang})}</dt><dd>{row.net == null ? '—' : formatMoney(row.net, $lang)}</dd></div>
                </dl>
                {#if deadline}
                    <div class="rounded-lg border px-3 py-2 font-medium {deadline.urgent ? 'border-destructive text-destructive' : ''}" role={deadline.urgent ? 'alert' : undefined} data-testid="admin-row-deadline-full">
                        {deadlineText(deadline)}
                    </div>
                {/if}
                {#if needsCheck}
                    {#if checking}
                        <p class="text-xs text-muted-foreground">{$_('withdrawals.listCard.checkLoading', {locale: $lang})}</p>
                    {:else if detail?.check && hasCardMoney(detail.check)}
                        <div class="rounded-lg border border-destructive p-3" role="alert" data-testid="admin-row-paynow-card-warning">
                            <p class="font-medium text-destructive">{$_('withdrawals.approve.cardCheck.warning', {locale: $lang, values: {amount: formatSgd(detail.check.cardShare, $lang)}})}</p>
                            <p class="text-xs text-muted-foreground">{$_(detail.check.windowDays > 0 ? 'withdrawals.approve.cardCheck.numbers' : 'withdrawals.approve.cardCheck.numbersNoWindow', {locale: $lang, values: {card: formatSgd(detail.check.pool, $lang), other: formatSgd(detail.check.nonCard, $lang), days: detail.check.windowDays}})}</p>
                        </div>
                    {:else if !detail}
                        <p class="text-xs text-muted-foreground">{$_('withdrawals.approve.cardCheck.unavailable', {locale: $lang})}</p>
                    {/if}
                {/if}
                {#if p.payout}<WithdrawalPayoutDetails payout={p.payout} compact/>{/if}
                {#if !pieces && !isCardRefund(p.record)}<PayoutStatus withdrawal={p} admin={isAdmin} compact/>{/if}
                <div class="flex flex-wrap items-center gap-2 pt-1" data-no-toggle>
                    {#if actions.approve}
                        {#if pendingActionsAllowed(p, state)}<CompleteWithdrawalManual withdrawal={p}/>{/if}
                        {#if pendingNonPaymentActionsAllowed(p, state)}<RejectWithdrawal withdrawal={p} blockedReason={heldBlocksActions(lines) ? $_(HELD_BLOCKS_KEY, {locale: $lang}) : null}/>{/if}
                    {/if}
                    {#if currentUserId && status.toLowerCase() === 'pending' && !pieces && pendingNonPaymentActionsAllowed(p, state)}<CancelWithdrawal withdrawal={p} userId={currentUserId}/>{/if}
                    <Button href="/withdrawals/{p.id}" variant="ghost" class="min-h-9">{$_('withdrawals.card.viewDetails', {locale: $lang})}</Button>
                </div>
            </div>
            <div class="flex min-w-0 flex-col gap-2">
                <div class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{$_('withdrawals.listCard.legs', {locale: $lang})}</div>
                {#if lines.length === 0}
                    <p class="text-muted-foreground">{$_('withdrawals.listCard.noLegs', {locale: $lang})}</p>
                {:else}
                    <ul class="flex flex-col gap-2" data-testid="admin-row-legs">
                        {#each lines as line (line.id)}<ListLegLine {line} {now}/>{/each}
                    </ul>
                    {#if estimate}<p class="text-xs text-muted-foreground">{$_('withdrawals.listCard.plannedEstimate', {locale: $lang})}</p>{/if}
                {/if}
            </div>
        </div>
    {/if}
</div>
