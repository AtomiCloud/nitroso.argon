<script lang="ts">
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    /**
     * The customer's full-page status of ONE withdrawal: the big amount, a vertical timeline, the money rows, the
     * receipt and (after a refused card refund) "Withdraw by PayNow". Everything it shows comes from
     * buildStatusView() (status-view.ts), which never carries admin diagnostics. Legacy and Pieces both land here.
     *
     * It does not read the server by itself: Withdrawal.svelte re-reads the withdrawal while money is moving
     * (the live poller from #416) and passes the fresh value in. The only actions a customer has on this page are
     * the ones they already had: Cancel (while nothing started) and entering their PayNow details.
     */
    import {Button, buttonVariants} from "$lib/components/ui/button";
    import {AlertTriangle, Check, Clock, Loader2, Wallet, X} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {keepLink} from "$lib/keep-link";
    import {lang, formatEventDate, formatEventDateTime} from "$lib/i18n";
    import type {WithdrawalRes} from "$lib/api/core/data-contracts";
    import {buildStatusView, type Msg, type RefundState, type StepState, type Tone} from "./status-view";
    import {refundCardTitle} from "./pieces/sheet";
    import {formatSgd} from "../Wallets/keypad/amount";
    import {LINE_AMOUNT} from "../Wallets/money-type";
    import {sgdNumber} from "./status-money";
    import PayoutReceiptLink from "./PayoutReceiptLink.svelte";
    import DownloadWithdrawalReceipt from "./DownloadWithdrawalReceipt.svelte";
    import CancelWithdrawal from "./CancelWithdrawal.svelte";
    import PayNowDetailsForm from "./pieces/PayNowDetailsForm.svelte";
    import {approvalStateFor, approvalStates, isPiecesFlow, pendingNonPaymentActionsAllowed} from "./approval";
    import {canCancelPieces, needsPayNowDetailsForm} from "./pieces/legs";

    import {createWaitingClock} from "./waiting-clock";
    import WaitingStatus from "./WaitingStatus.svelte";
    import {createWaitingObserver} from "./waiting";
    const clock = createWaitingClock();
    const now = clock.now;
    $: clock.active(['Processing', 'RequireManualIntervention'].includes(withdrawal.principal.status.status ?? ''));
    const observe = createWaitingObserver(clock.observations);
    $: waits = observe(withdrawal, $now);
    $: summaryWaits = [...new Set(waits.map(w => w.rail))].map(rail => waits.find(w => w.rail === rail && w.overdue) ?? waits.find(w => w.rail === rail)!);
    $: payNowWait = view.rail === 'paynow' && view.outcome === 'inFlight' ? waits.find(w => w.rail === 'paynow') : null;
    $: preSendTitle = payNowWait?.phase === 'awaitingApproval' ? 'withdrawals.payout.stage.awaitingApproval' : payNowWait?.phase === 'preparing' ? 'withdrawals.waiting.payNowPreparingTitle' : null;
    $: calm = view.outcome === 'inFlight' && waits.length > 0 && !waits.some(w => w.spinning);

    // a hand-paid receipt that is not a picture (a PDF) cannot be drawn: it is shown as a link
    let brokenReceipts: Record<string, boolean> = {};
    export let withdrawal: WithdrawalRes;
    /** the signed-in user: Cancel is the owner's own action */
    export let currentUserId: string | null = null;
    /** the live poller gave up: the page is no longer updating by itself, so it must not say it is */
    export let stalled = false;

    $: view = buildStatusView(withdrawal);
    $: p = withdrawal.principal;
    $: status = p.status?.status ?? '';

    // one translator for every Msg: money amounts are formatted as S$ here, nothing else is touched
    $: tr = (msg: Msg): string =>
        $_(msg.key, {
            locale: $lang,
            values: {
                ...msg.text,
                ...Object.fromEntries(Object.entries(msg.money ?? {}).map(([k, v]) => [k, formatSgd(v, $lang)])),
            },
        });
    $: when = (at: string | null): string => (at ? formatEventDateTime(at, $lang, $viewerTz) : '');

    // the buttons below the timeline (the same gates as before the redesign)
    $: pieces = isPiecesFlow(p);
    $: showDetailsForm = needsPayNowDetailsForm(withdrawal, false);
    $: showCancel = pieces
        ? canCancelPieces(withdrawal, currentUserId)
        : status === 'Pending' && pendingNonPaymentActionsAllowed(p, approvalStateFor(p.id, $approvalStates));

    // "Back to card" over several payments: each refund's own card and state
    $: cardTitle = (l: Parameters<typeof refundCardTitle>[0]): string =>
        refundCardTitle(l, (key, values) => $_(key, {locale: $lang, values}));
    const REFUND_TEXT: Record<RefundState, string> = {
        pending: 'text-muted-foreground',
        sending: 'text-blue-600 dark:text-blue-300',
        done: 'text-green-700 dark:text-green-400',
        failed: 'text-red-600 dark:text-red-400',
        back: 'text-amber-700 dark:text-amber-300',
    };

    const TONE_ICON: Record<Tone, string> = {
        info: 'bg-blue-100 text-blue-600 dark:bg-blue-950 dark:text-blue-300',
        ok: 'bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300',
        bad: 'bg-red-100 text-red-600 dark:bg-red-950 dark:text-red-300',
        warn: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
        neutral: 'bg-muted text-muted-foreground',
    };
    const LINE_TEXT: Record<string, string> = {
        live: 'text-blue-600 dark:text-blue-300',
        done: 'text-green-700 dark:text-green-400',
        choice: 'text-red-600 dark:text-red-400',
        details: 'text-amber-700 dark:text-amber-300',
        waiting: 'text-muted-foreground',
        checking: 'text-muted-foreground',
        wallet: 'text-muted-foreground',
    };
    const MARK: Record<StepState, string> = {
        done: 'bg-primary text-primary-foreground',
        now: 'border-2 border-blue-600 text-blue-600 dark:border-blue-300 dark:text-blue-300',
        todo: 'border-2 border-border text-transparent',
        fail: 'bg-red-600 text-white dark:bg-red-500',
        back: 'bg-green-600 text-white dark:bg-green-500',
        stop: 'bg-muted-foreground text-background',
        warn: 'bg-amber-500 text-white dark:bg-amber-400 dark:text-black',
    };
    const TITLE_TEXT: Record<StepState, string> = {
        done: 'text-foreground',
        now: 'text-blue-600 dark:text-blue-300',
        todo: 'text-muted-foreground',
        fail: 'text-red-600 dark:text-red-400',
        back: 'text-foreground',
        stop: 'text-foreground',
        warn: 'text-amber-700 dark:text-amber-300',
    };
</script>

<div class="flex flex-col gap-6" data-testid="withdrawal-status" data-outcome={view.outcome} data-rail={view.rail}>
    <div class="flex flex-col items-center gap-2 text-center">
        <div class="flex h-16 w-16 items-center justify-center rounded-full {TONE_ICON[view.tone]}" aria-hidden="true">
            {#if calm}
                <Clock class="h-7 w-7"/>
            {:else if (view.live && view.outcome !== 'review' && view.outcome !== 'needsDetails') || view.outcome === 'inFlight'}
                <Loader2 class="h-7 w-7 animate-spin motion-reduce:animate-none"/>
            {:else if view.tone === 'ok'}
                <Check class="h-8 w-8"/>
            {:else if view.outcome === 'refused' || view.outcome === 'returning'}
                <Wallet class="h-7 w-7"/>
            {:else if view.outcome === 'rejected' || view.outcome === 'cancelled'}
                <X class="h-8 w-8"/>
            {:else if view.outcome === 'pending'}
                <Clock class="h-7 w-7"/>
            {:else}
                <AlertTriangle class="h-7 w-7"/>
            {/if}
        </div>
        <p class="mt-2 flex items-start font-bold leading-none tracking-tight tabular-nums text-foreground" data-testid="status-amount">
            <span class="sr-only">{formatSgd(view.hero, $lang)}</span>
            <span class="mr-1 mt-1 text-xl font-semibold text-muted-foreground" aria-hidden="true">S$</span>
            <span class="text-5xl sm:text-6xl" aria-hidden="true">{sgdNumber(view.hero, $lang)}</span>
        </p>
        <h2 class="mt-1 text-lg font-semibold text-foreground" data-testid="status-title">{preSendTitle ? $_(preSendTitle, {locale: $lang}) : tr(view.title)}</h2>
        <div class="min-h-6 text-sm font-medium {LINE_TEXT[view.line]}" role="status" aria-live="polite" data-testid="status-line"
           data-line={view.line}>
            {#if view.outcome === 'inFlight' && waits.length > 0}
                <div data-testid={stalled ? "waiting-hint" : "live-hint"}>
                    {#each summaryWaits as wait (wait.id)}<WaitingStatus {wait} dates={false} prompt={false}/>{/each}
                </div>
            {:else if view.line === 'live' && stalled}
                <span data-testid="live-stalled-hint">{$_('withdrawals.timeline.line.stalled', {locale: $lang})}</span>
            {:else if view.line === 'live'}
                <span class="inline-flex items-center gap-2" data-testid="live-hint">
                    <span class="h-2 w-2 animate-pulse rounded-full bg-blue-600 motion-reduce:animate-none dark:bg-blue-300" aria-hidden="true"></span>
                    {$_('withdrawals.timeline.line.live', {locale: $lang})}
                </span>
            {:else}
                {$_(`withdrawals.timeline.line.${view.line}`, {locale: $lang})}
            {/if}
        </div>
    </div>

    <ol class="flex flex-col" aria-label={$_('withdrawals.timeline.stepsLabel', {locale: $lang})} data-testid="status-timeline">
        {#each view.steps as s, i (s.id)}
            <li class="relative flex gap-4 pb-6 last:pb-0" data-state={s.state} data-step={s.id} aria-current={s.state === 'now' ? 'step' : undefined}>
                {#if i < view.steps.length - 1}
                    <span class="absolute left-[13px] top-8 -ml-px h-[calc(100%-2rem)] w-0.5 {s.state === 'done' || s.state === 'back' ? 'bg-primary' : 'bg-border'}" aria-hidden="true"></span>
                {/if}
                <span class="relative z-[1] flex h-7 w-7 shrink-0 items-center justify-center rounded-full {MARK[s.state]}" aria-hidden="true">
                    {#if s.state === 'done'}<Check class="h-4 w-4"/>
                    {:else if s.state === 'now' && (calm || (s.id === 'back' && waits.some(w => w.rail === 'card')) || waits.some(w => w.id === s.id.slice(4) && !w.spinning))}<Clock class="h-3.5 w-3.5"/>
                    {:else if s.state === 'now'}<Loader2 class="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"/>
                    {:else if s.state === 'fail' || s.state === 'stop'}<X class="h-4 w-4"/>
                    {:else if s.state === 'back'}<Wallet class="h-4 w-4"/>
                    {:else if s.state === 'warn'}<AlertTriangle class="h-4 w-4"/>
                    {/if}
                </span>
                <div class="min-w-0 flex-1 pt-0.5">
                    <p class="break-words text-base font-semibold leading-snug {TITLE_TEXT[s.state]}">
                        <span class="sr-only">{$_(`withdrawals.timeline.state.${s.state}`, {locale: $lang})}: </span>{s.id === 'sending' && preSendTitle ? $_(preSendTitle, {locale: $lang}) : tr(s.title)}
                    </p>
                    {#if s.at || s.detail}
                        <p class="mt-0.5 break-words text-sm leading-snug text-muted-foreground">
                            {#if s.at}<span class="block"><EventTime value={s.at} reserve={reserveEventTime(formatEventDateTime(s.at, $lang, null))}>{when(s.at)}</EventTime></span>{/if}
                            {#if s.detail}<span class="block">{tr(s.detail)}</span>{/if}
                        </p>
                    {/if}
                </div>
            </li>
        {/each}
    </ol>

    {#each waits.filter(w => !view.refunds.some(r => r.id === w.id)) as wait (wait.id)}
        <WaitingStatus {wait} message={view.outcome !== 'inFlight' || view.rail === 'mixed'}/>
    {/each}

    {#if view.refunds.length > 0}
        <section class="flex flex-col gap-2 border-t border-border pt-5" data-testid="status-refunds" aria-labelledby="status-refunds-title">
            <h3 id="status-refunds-title" class="text-base font-semibold text-foreground">
                {$_('withdrawals.timeline.refunds.title', {locale: $lang, values: {count: view.refunds.length}})}
            </h3>
            <ul class="flex flex-col gap-3">
                {#each view.refunds as r (r.id)}
                    {@const wait = waits.find(w => w.id === r.id)}
                    <li class="flex items-start justify-between gap-3" data-testid="status-refund" data-state={r.state}>
                        <div class="min-w-0 flex-1">
                            <p class="{LINE_AMOUNT} text-foreground">{formatSgd(r.amount, $lang)}</p>
                            <p class="break-words text-sm text-foreground">{cardTitle(r)}{#if r.topUpAt}{" "}<span class="block"><EventTime value={r.topUpAt} reserve={formatEventDate(r.topUpAt, $lang, null)}>{formatEventDate(r.topUpAt, $lang, $viewerTz)}</EventTime></span>{/if}</p>
                            {#if wait}<div class="mt-2"><WaitingStatus {wait} message={view.outcome !== 'inFlight'}/></div>{/if}
                            {#if r.paymentRef}
                                <p class="text-xs text-muted-foreground">{$_('withdrawals.timeline.refunds.ref', {locale: $lang, values: {ref: r.paymentRef}})}</p>
                            {/if}
                        </div>
                        <span class="shrink-0 pt-1 text-sm font-semibold {REFUND_TEXT[r.state]}" data-testid="status-refund-state">
                            {$_(wait ? 'withdrawals.waiting.sent' : `withdrawals.timeline.refunds.state.${r.state}`, {locale: $lang})}
                        </span>
                    </li>
                {/each}
            </ul>
        </section>
    {/if}

    {#if view.arns.length > 0}
        <!-- the bank reference of every card refund: the number the customer's bank traces the refund with -->
        <section class="flex flex-col gap-3 border-t border-border pt-5" data-testid="status-arns">
            {#each view.arns as a (a.id)}
                <div class="flex flex-col gap-0.5" data-testid="status-arn" data-known={a.arn ? 'yes' : 'no'}>
                    {#if view.arns.length > 1}
                        <p class="break-words text-sm text-muted-foreground">{formatSgd(a.amount, $lang)}{#if a.card}{" · "}{cardTitle(a.card)}{/if}</p>
                    {/if}
                    <p class="break-words text-base font-medium text-foreground">
                        {a.arn ? $_('withdrawals.timeline.arn.line', {locale: $lang, values: {arn: a.arn}}) : $_('withdrawals.timeline.arn.pending', {locale: $lang})}
                    </p>
                    {#if a.arn}
                        <p class="text-xs text-muted-foreground">{$_('withdrawals.timeline.arn.hint', {locale: $lang})}</p>
                    {/if}
                </div>
            {/each}
        </section>
    {/if}

    <div class="flex flex-col gap-3 border-t border-border pt-5">
        <dl class="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-base" data-testid="status-rows">
            {#each view.rows as r}
                <dt class={r.total ? 'font-semibold text-foreground' : 'text-muted-foreground'}>{$_(r.label, {locale: $lang})}</dt>
                <dd class="text-right tabular-nums text-foreground {r.total ? (r.money != null ? LINE_AMOUNT : 'font-semibold') : ''}">
                    {#if r.money != null}{r.negative ? '−' : ''}{formatSgd(r.money, $lang)}{:else if r.textKey}{$_(r.textKey, {locale: $lang})}{/if}
                </dd>
            {/each}
        </dl>
        <p class="text-xs text-muted-foreground" data-testid="status-ref">{$_('withdrawals.timeline.ref', {locale: $lang, values: {ref: p.id.slice(0, 8).toUpperCase()}})}</p>
    </div>

    {#if !pieces && (p.complete?.note || p.complete?.receipt)}
        <!-- a legacy withdrawal completed by hand: the proof the team uploaded, as before the redesign -->
        <div class="flex flex-col gap-3" data-testid="status-manual-proof">
            {#if p.complete.note}<p class="break-words text-sm text-muted-foreground">{p.complete.note}</p>{/if}
            {#if p.complete.receipt}
                <img src={p.complete.receipt} alt={$_('withdrawals.card.receiptAlt', {locale: $lang})} class="w-full rounded-lg border border-border">
            {/if}
        </div>
    {/if}

    {#if showDetailsForm}
        <div class="rounded-2xl border border-border p-4 [&_button]:h-11" data-testid="pending-details">
            <h3 class="mb-3 text-base font-semibold text-foreground">{$_('withdrawals.pieces.details.title', {locale: $lang})}</h3>
            <PayNowDetailsForm withdrawalId={p.id}
                               initialName={status === 'Pending' ? (p.payNowFullName ?? "") : ""}
                               initialPhone={status === 'Pending' ? (p.payNowPhone ?? "") : ""}
                               on:updated={(e) => (withdrawal = e.detail)}/>
        </div>
    {/if}

    <div class="flex flex-col gap-3">
        {#if view.withdrawByPayNow != null}
            <a href="/withdrawals" class="{buttonVariants({variant: 'default'})} h-14 w-full rounded-2xl text-base font-semibold" data-testid="withdraw-by-paynow">
                {$_('withdrawals.timeline.withdrawByPayNow', {locale: $lang, values: {amount: formatSgd(view.withdrawByPayNow, $lang)}})}
            </a>
        {/if}
        {#if view.receiptDownload}
            <!-- the receipt of the WHOLE withdrawal (every card refund with its ARN, every PayNow payout, money back in the wallet) -->
            <DownloadWithdrawalReceipt withdrawalId={p.id} large/>
        {/if}
        {#each view.receipts as url, i}
            <PayoutReceiptLink {url} large
                               label={view.receiptDownload
                                   ? (view.receipts.length > 1 ? $_('withdrawals.timeline.payNowTransferReceiptNumbered', {locale: $lang, values: {n: i + 1}}) : $_('withdrawals.timeline.payNowTransferReceipt', {locale: $lang}))
                                   : (view.receipts.length > 1 ? $_('withdrawals.timeline.receiptNumbered', {locale: $lang, values: {n: i + 1}}) : null)}/>
        {/each}
        {#each view.handPaid as h (h.id)}
            <!-- the team paid this part by hand: the receipt they uploaded, on the page -->
            <div class="flex flex-col gap-2 rounded-2xl border border-border p-4" data-testid="hand-paid-receipt">
                <p class="text-sm font-semibold text-foreground">{$_('withdrawals.payByHand.customer.title', {locale: $lang})}</p>
                <!-- a photo shows on the page; a PDF (or anything the browser cannot draw) is an open-it link instead -->
                {#if brokenReceipts[h.id]}
                    <a href={h.url} on:click={keepLink} target="_blank" rel="noopener noreferrer" class="{buttonVariants({variant: 'outline'})} h-12 w-full rounded-2xl" data-testid="hand-paid-receipt-link">
                        {$_('withdrawals.payByHand.customer.open', {locale: $lang})}
                    </a>
                {:else}
                    <a href={h.url} on:click={keepLink} target="_blank" rel="noopener noreferrer">
                        <img src={h.url} alt={$_('withdrawals.payByHand.customer.alt', {locale: $lang})} class="w-full rounded-lg border border-border" loading="lazy"
                             on:error={() => (brokenReceipts[h.id] = true)}>
                    </a>
                {/if}
            </div>
        {/each}
        {#if view.receiptPending}
            <Button variant="outline" disabled class="h-14 w-full gap-2 rounded-2xl text-base font-semibold" data-testid="receipt-pending">
                {$_('withdrawals.timeline.receiptPending', {locale: $lang})}
            </Button>
        {/if}
        {#if showCancel}
            <div class="flex flex-col [&_button]:h-12 [&_button]:max-w-none [&_button]:rounded-2xl" data-testid="status-cancel">
                <CancelWithdrawal withdrawal={p} userId={withdrawal.user?.id ?? ''} triggerLabel={$_('withdrawals.cancel.title', {locale: $lang})}/>
            </div>
        {/if}
    </div>
</div>
