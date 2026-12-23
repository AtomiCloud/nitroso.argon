<script lang="ts">
    import {Button, buttonVariants} from "$lib/components/ui/button";

    //@ts-ignore
    import * as Dialog from "$lib/components/ui/dialog";
    import {toResult} from "$lib/utility";
    import {describeProblem} from "$lib/components/entities/Withdrawals/pieces/problem";
    import {calcFee, loadFee} from "$lib/api/fee";
    import {api} from "../../../../store";
    import {toast} from "svelte-sonner";
    import {invalidateAll} from "$app/navigation";
    import type {FeeRes, WithdrawalPrincipalRes} from "$lib/api/core/data-contracts";
    import {LucideLoader, AlertTriangle} from "lucide-svelte";
    import {page} from "$app/stores";
    import {isOwner} from "$lib/roles/roles";
    import {CASH_OUT_NOTE_MIN, NOTE_MAX} from "./pieces/pay-by-hand";
    import {completeManualI18nPrefix, isCardRefund, isParkedCardRefund, withdrawalNet} from "./withdrawal";
    import {_} from "svelte-i18n";
    import {noteAction} from "./live-status";
    import {lang, formatMoney} from "$lib/i18n";

    export let withdrawal: WithdrawalPrincipalRes;
    /** the viewer is an owner; null = read it from the signed-in session */
    export let viewerIsOwner: boolean | null = null;

    let dialogOpen = false;

    let files: FileList | null = null;

    let submitting = false;

    // A back-to-card withdrawal holds CARD money: paying it out by hand is a cash-out of card money. Owner only, with the red
    // warning, the tick and a typed reason (zinc answers 403 to anyone else).
    let ack = false;
    let note = "";
    $: cardMoney = isCardRefund(withdrawal.record);
    $: owner = viewerIsOwner ?? isOwner($page.data.session);
    $: cardOk = !cardMoney || (owner && ack && note.trim().length >= CASH_OUT_NOTE_MIN);

    // The backend books every completion as net + fee (net paid out, fee kept),
    // so the admin must PayNow the NET amount — never the gross record amount.
    // Prefer the exact fee snapshotted on the withdrawal by a prior approval;
    // otherwise compute it from the live fee (flat SGD + percentage). If
    // neither is available the net is unknown and submission is blocked to
    // prevent overpaying the user.
    let feeInfo: FeeRes | null = null;
    let feeRequested = false;
    let feeLoadFailed = false;

    $: file = files?.[0] ?? null;

    $: snapshotFee = withdrawal.payout?.fee ?? null;

    $: if (dialogOpen && !feeRequested && snapshotFee == null) {
        feeRequested = true;
        loadFeeInfo();
    }

    async function loadFeeInfo() {
        feeLoadFailed = false;
        feeInfo = await loadFee($api, "Withdrawal", $_('withdrawals.completeManual.feeLoadFailed', { locale: $lang }));
        feeLoadFailed = feeInfo == null;
    }

    // flat + percentage with banker's rounding to match zinc's FeeCalculator
    // cent-for-cent — a half-up fee could differ by one cent and overpay the user
    $: amount = withdrawal.record.amount;
    $: fee = snapshotFee ?? (feeInfo != null ? calcFee(feeInfo, amount) : null);
    $: net = withdrawalNet(amount, fee);

    // A parked card refund was already paid by hand: the dialog asks the
    // admin to confirm the net reached the user, not to send a transfer now
    $: handPaid = isParkedCardRefund(withdrawal);
    // a PayNow payout parked for manual intervention may still have left
    // Airwallex: the admin must confirm it was already paid, not be told to
    // send money from here
    $: parkedPayNow = withdrawal.status.status === 'RequireManualIntervention' && !isCardRefund(withdrawal.record);
    $: copy = parkedPayNow ? 'withdrawals.completeManual.handPaidPayNow' : completeManualI18nPrefix(withdrawal);

    // Manual fallback when Airwallex payouts are unavailable: the admin
    // transfers via PayNow themselves and uploads the receipt screenshot.
    async function completeWithdrawal(file: File) {
        submitting = true;
        noteAction();
        await toResult(() => $api.vWithdrawalCompleteCreate(withdrawal.id, "1.0",
            cardMoney ? {file, note: note.trim(), acknowledgeCardCashOut: ack} : {file}
        ), $_('withdrawals.completeManual.failed', { locale: $lang })).match({
            ok: () => {
                toast.info($_('withdrawals.completeManual.success', { locale: $lang, values: { amount: formatMoney(withdrawal.record?.amount ?? 0, $lang) } }));
                dialogOpen = false;
                invalidateAll();
            },
            err: (e) => {
                console.error(e);
                toast.error(describeProblem(e, (k, v) => $_(k, { locale: $lang, values: v }), $_('withdrawals.completeManual.failed', { locale: $lang })));
            }
        })
        submitting = false;
        noteAction();
    }
</script>
<Dialog.Root bind:open={dialogOpen}>
    <Dialog.Trigger class="w-full lg:max-w-72  {buttonVariants({ variant: 'outline' })}">
        {$_(`${copy}.trigger`, { locale: $lang })}
    </Dialog.Trigger>
    <Dialog.Content>
        <Dialog.Header>
            <Dialog.Title>{$_(`${copy}.title`, { locale: $lang })}</Dialog.Title>
            <Dialog.Description>
                <div class="flex flex-col gap-4">
                    <p class="text-justify py-2">
                        {$_(`${copy}.instructions`, { locale: $lang })}
                    </p>
                    <div class="flex flex-col gap-1 text-sm">
                        <div>{$_('withdrawals.completeManual.amountLine', { locale: $lang, values: { amount: formatMoney(amount, $lang) } })}</div>
                        {#if fee != null && net != null}
                            <!-- a resolved fee of exactly 0 (snapshot 0 or rate 0) means the
                                 fee is disabled: net == gross, so the fee line is skipped and
                                 the admin transfers the full amount; submission stays enabled
                                 because the net IS known -->
                            {#if fee !== 0}
                                <div>{$_('withdrawals.completeManual.feeLine', { locale: $lang, values: { fee: formatMoney(fee, $lang) } })}</div>
                            {/if}
                            <div class="font-bold">
                                {#if handPaid || parkedPayNow}
                                    {$_(`${copy}.netLine`, { locale: $lang, values: { net: formatMoney(net, $lang) } })}
                                {:else if isCardRefund(withdrawal.record)}
                                    {$_('withdrawals.completeManual.transferExactlyCard', { locale: $lang, values: { net: formatMoney(net, $lang) } })}
                                {:else}
                                    {$_('withdrawals.completeManual.transferExactly', { locale: $lang, values: { net: formatMoney(net, $lang), payNowNumber: withdrawal.record.payNowNumber } })}
                                {/if}
                            </div>
                        {:else if feeLoadFailed}
                            <div class="text-destructive">{$_('withdrawals.completeManual.feeUnavailable', { locale: $lang })}</div>
                            <Button variant="outline" size="sm" class="self-start" on:click={loadFeeInfo}>
                                {$_('actions.retry', { locale: $lang })}
                            </Button>
                        {:else}
                            <div class="flex items-center gap-2 text-muted-foreground">
                                <LucideLoader class="h-4 w-4 animate-spin"/>
                                {$_('withdrawals.completeManual.feeLoading', { locale: $lang })}
                            </div>
                        {/if}
                    </div>
                    {#if cardMoney}
                        {#if owner}
                            <div class="flex flex-col gap-2 rounded-lg border border-destructive p-3 text-sm" role="alert" data-testid="complete-cashout-warning">
                                <p class="flex items-start gap-2 font-medium text-destructive"><AlertTriangle class="mt-0.5 h-4 w-4 shrink-0"/>{$_('withdrawals.payByHand.cashOutWarning', {locale: $lang, values: {amount: formatMoney(net ?? amount, $lang)}})}</p>
                                <label class="flex min-h-[44px] items-start gap-2"><input type="checkbox" class="mt-1 h-4 w-4" bind:checked={ack} data-testid="complete-ack"/><span>{$_('withdrawals.payByHand.cashOutAck', {locale: $lang})}</span></label>
                                <label class="flex flex-col gap-1"><span class="font-medium">{$_('withdrawals.payByHand.noteRequired', {locale: $lang, values: {min: CASH_OUT_NOTE_MIN}})}</span>
                                    <textarea class="min-h-[44px] w-full rounded-md border bg-background px-3 py-2 text-sm" rows="2" maxlength={NOTE_MAX} bind:value={note} data-testid="complete-note"></textarea></label>
                            </div>
                        {:else}
                            <p class="text-sm text-muted-foreground" data-testid="complete-owner-only">{$_('withdrawals.payByHand.ownerOnlyNote', {locale: $lang})}</p>
                        {/if}
                    {/if}
                    <Button variant="outline">
                        <input  bind:files type="file"/>
                    </Button>
                    <Button on:click={() => file && completeWithdrawal(file)} disabled={submitting || net == null || !file || !cardOk} data-testid="complete-submit">
                        {#if submitting}
                            <LucideLoader class="mr-2 h-4 w-4 animate-spin" />
                        {/if}
                        {$_(submitting ? 'actions.completing' : `${copy}.complete`, { locale: $lang })}
                    </Button>
                </div>
            </Dialog.Description>
        </Dialog.Header>
    </Dialog.Content>
</Dialog.Root>
