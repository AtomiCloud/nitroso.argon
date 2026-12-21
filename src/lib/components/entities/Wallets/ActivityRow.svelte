<script lang="ts">
    import {ArrowDownLeft, ArrowUpRight, ChevronRight, CircleDot, CreditCard, ReceiptText, RotateCcw, SmartphoneNfc, Ticket, TrainFront, WalletCards} from 'lucide-svelte';
    import {lang, formatEventDateTime} from '$lib/i18n';
    import EventTime from '$lib/time/EventTime.svelte';
    import {viewerTz, reserveEventTime} from '$lib/time/viewer-store';
    import {activityAmount, activityLabel, type ActivityRow} from './recent-activity';
    import {ROW_AMOUNT} from './money-type';

    export let row: ActivityRow;
    export let rowTestId = 'activity-row';
    export let showName = false;
    const icons = {topup: ArrowDownLeft, card: CreditCard, wallet: WalletCards, paynow: SmartphoneNfc,
        withdrawal: ArrowUpRight, train: TrainFront, ticket: Ticket, refund: RotateCcw, fee: ReceiptText, unknown: CircleDot};
</script>

<a href={row.href} class="movement-row grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-3 border-t px-4 py-4 transition-colors hover:bg-amber-50/60 dark:hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f5b324] sm:px-5"
   data-testid={rowTestId} data-transaction-id={row.id}>
    <span class="row-span-2 flex h-10 w-10 items-center justify-center rounded-2xl {row.balanceEffect === 'info' ? 'bg-muted text-muted-foreground' : 'bg-[#f5b324]/15 text-[#0f172a] dark:text-[#f5b324]'}"
          aria-hidden="true" data-activity-icon={row.icon}>
        <svelte:component this={icons[row.icon]} class="h-5 w-5" strokeWidth={1.8}/>
    </span>
    <div class="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3">
        <span class="min-w-0 break-words text-sm font-medium leading-6 {row.balanceEffect === 'info' ? 'text-muted-foreground' : ''}" data-testid="activity-label">{activityLabel(row, $lang)}</span>
        <span class="shrink-0 whitespace-nowrap text-right {ROW_AMOUNT} {row.amountClass}" data-testid="activity-amount">{activityAmount(row, $lang)}</span>
    </div>
    <div class="col-start-2 mt-1 min-w-0 text-xs leading-5 text-muted-foreground">
        {#if showName && row.name}
            <p class="break-words" data-testid="activity-raw-name">{row.name}</p>
        {/if}
        <div class="flex items-center justify-between gap-2">
            <EventTime value={row.createdAt} reserve={reserveEventTime(formatEventDateTime(row.createdAt, $lang, null))}>{formatEventDateTime(row.createdAt, $lang, $viewerTz)}</EventTime>
            <ChevronRight class="h-4 w-4 shrink-0" aria-hidden="true" data-testid="activity-tap-cue"/>
        </div>
    </div>
</a>

<style>
    .movement-row { min-height: 6rem; }
</style>
