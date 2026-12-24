<script lang="ts">
    import {Button, buttonVariants} from "$lib/components/ui/button";
    import {LucideLoader, RotateCcw, LucideTrash2, LucideCheck, AlertTriangle} from "lucide-svelte";
    // @ts-ignore
    import * as Dialog from "$lib/components/ui/dialog";
    import {Input} from "$lib/components/ui/input";
    import type {BookingPrincipalRes} from "$lib/api/core/data-contracts";
    import {toResult} from "$lib/utility";
    import {api} from "../../../../store";
    import {toast} from "svelte-sonner";
    import {invalidateAll} from "$app/navigation";
    import {page} from "$app/stores";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    // @ts-ignore
    import * as Alert from "$lib/components/ui/alert";
    import {
        adminCancelNotice,
        isKtmbCheckRequired,
        isValidOverrideReason,
        lastCheckOf,
        trimmedReason,
        OVERRIDE_REASON_MAX
    } from "$lib/ktmb_cancel";

    export let b: BookingPrincipalRes;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    $: session = $page.data.session as any;
    $: isAdmin = session?.roles?.includes("admin") ?? false;

    let busy = false;
    let completeOpen = false;
    let bookingNo = "";
    let ticketNo = "";
    let files: FileList | null = null;
    $: file = files?.[0] ?? null;
    $: formValid = !!file && bookingNo.trim().length > 0 && ticketNo.trim().length > 0;

    let overrideOpen = false;
    let reason = "";
    $: reasonValid = isValidOverrideReason(reason);

    async function run(action: () => Promise<any>, okMsg: string, errMsg: string) {
        busy = true;
        await toResult(action, errMsg).match({
            ok: () => {
                toast.info(okMsg);
                completeOpen = false;
                overrideOpen = false;
                invalidateAll();
            },
            err: (e) => {
                if (isKtmbCheckRequired(e)) {
                    // KTMB is being asked now; nothing was refunded
                    toast.info($_(`bookingActions.ktmbCancel.admin${adminKey(adminCancelNotice(lastCheckOf(e)))}`, {locale: $lang}));
                    invalidateAll();
                    busy = false;
                    return;
                }
                console.error(e);
                toast.error(e.detail ?? e.type);
            }
        });
        busy = false;
    }

    const adminKey = (n: string) => n.charAt(0).toUpperCase() + n.slice(1);

    const cancelOverride = () =>
        run(() => $api.vBookingCancelOverrideCreate(b.id, "1.0", {reason: trimmedReason(reason)}),
            $_('bookingActions.ktmbCancel.overrideSuccess', {locale: $lang}),
            $_('bookingActions.ktmbCancel.overrideError', {locale: $lang}));

    const cancel = () =>
        run(() => $api.vBookingCancelCreate(b.id, "1.0", {}),
            "Booking cancelled and refunded", "Failed to cancel booking");

    const revert = () =>
        run(() => $api.vBookingRevertCreate(b.id, "1.0", {force: true}),
            "Booking reverted to pending", "Failed to revert booking");

    const completeConsume = () =>
        run(() => $api.vBookingCompleteCreate(b.id, "1.0", {file: file!}, {bookingNo, ticketNo}),
            "Booking completed (reserve collected)", "Failed to complete booking");

    const completeNoCollect = () =>
        run(() => $api.vBookingCompleteNoCollectCreate(b.id, "1.0", {file: file!}, {bookingNo, ticketNo}),
            "Booking completed (reserve left held)", "Failed to complete booking");
</script>

{#if isAdmin}
    <Button variant="destructive" class="w-full sm:max-w-40" disabled={busy} on:click={cancel}>
        <LucideTrash2 class="mr-2 h-4 w-4"/>
        Cancel (Refund)
    </Button>

    <Dialog.Root bind:open={overrideOpen}>
        <Dialog.Trigger class="{buttonVariants({ variant: 'outline' })} w-full sm:max-w-40 !h-auto min-h-10 !whitespace-normal text-center py-2 border-destructive text-destructive" data-testid="override-open">
            <AlertTriangle class="mr-2 h-4 w-4"/>
            {$_('bookingActions.ktmbCancel.overrideButton', {locale: $lang})}
        </Dialog.Trigger>
        <Dialog.Content class="w-[95vw] max-w-lg">
            <Dialog.Header>
                <Dialog.Title>{$_('bookingActions.ktmbCancel.overrideTitle', {locale: $lang})}</Dialog.Title>
            </Dialog.Header>
            <Alert.Root variant="destructive">
                <AlertTriangle class="h-4 w-4"/>
                <Alert.Title>{$_('bookingActions.ktmbCancel.overrideWarningTitle', {locale: $lang})}</Alert.Title>
                <Alert.Description>{$_('bookingActions.ktmbCancel.overrideWarning', {locale: $lang})}</Alert.Description>
            </Alert.Root>
            <div class="flex flex-col gap-2 py-2">
                <label class="text-sm font-medium" for="override-reason">{$_('bookingActions.ktmbCancel.overrideReasonLabel', {locale: $lang})}</label>
                <textarea id="override-reason" rows="3" maxlength={OVERRIDE_REASON_MAX + 200} bind:value={reason}
                          placeholder={$_('bookingActions.ktmbCancel.overrideReasonPlaceholder', {locale: $lang})}
                          class="block w-full text-sm border rounded-md p-2 bg-background"></textarea>
                <div class="text-sm text-muted-foreground">{$_('bookingActions.ktmbCancel.overrideReasonHint', {locale: $lang})}</div>
            </div>
            <div class="flex flex-col sm:flex-row gap-2 justify-end">
                <Button variant="secondary" disabled={busy} on:click={() => overrideOpen = false}>
                    {$_('bookingActions.ktmbCancel.overrideClose', {locale: $lang})}
                </Button>
                <Button variant="destructive" disabled={busy || !reasonValid} on:click={cancelOverride}>
                    {#if busy}<LucideLoader class="mr-2 h-4 w-4 animate-spin"/>{/if}
                    {$_('bookingActions.ktmbCancel.overrideConfirm', {locale: $lang})}
                </Button>
            </div>
        </Dialog.Content>
    </Dialog.Root>

    <Button variant="outline" class="w-full sm:max-w-40" disabled={busy} on:click={revert}>
        <RotateCcw class="mr-2 h-4 w-4"/>
        Revert to Pending
    </Button>

    <Dialog.Root bind:open={completeOpen}>
        <Dialog.Trigger class="{buttonVariants({ variant: 'default' })} w-full sm:max-w-40">
            <LucideCheck class="mr-2 h-4 w-4"/>
            Complete…
        </Dialog.Trigger>
        <Dialog.Content class="w-[95vw] max-w-lg">
            <Dialog.Header>
                <Dialog.Title>Complete booking</Dialog.Title>
                <Dialog.Description>
                    Upload the KTMB ticket and enter its numbers, then choose whether to collect the held reserve.
                </Dialog.Description>
            </Dialog.Header>

            <div class="flex flex-col gap-3 py-2">
                <div class="text-sm font-medium">Ticket PDF</div>
                <input type="file" accept="application/pdf" bind:files
                       class="block w-full text-sm border rounded-md p-2"/>

                <div class="text-sm font-medium">Booking No</div>
                <Input placeholder="Booking No" bind:value={bookingNo}/>

                <div class="text-sm font-medium">Ticket No</div>
                <Input placeholder="Ticket No" bind:value={ticketNo}/>

                {#if !formValid}
                    <div class="text-sm text-muted-foreground">A ticket PDF, Booking No and Ticket No are all required.</div>
                {/if}
            </div>

            <div class="flex flex-col sm:flex-row gap-2 justify-end">
                <Button variant="default" disabled={busy || !formValid} on:click={completeConsume}>
                    {#if busy}<LucideLoader class="mr-2 h-4 w-4 animate-spin"/>{/if}
                    Complete &amp; Charge
                </Button>
                <Button variant="secondary" disabled={busy || !formValid} on:click={completeNoCollect}>
                    {#if busy}<LucideLoader class="mr-2 h-4 w-4 animate-spin"/>{/if}
                    Complete (No Charge)
                </Button>
            </div>
        </Dialog.Content>
    </Dialog.Root>
{/if}
