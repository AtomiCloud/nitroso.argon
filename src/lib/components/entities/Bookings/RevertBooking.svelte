<script lang="ts">
    import {createEventDispatcher} from "svelte";
    import {AlertTriangle, LucideLoader, RotateCcw} from "lucide-svelte";
    // @ts-ignore
    import * as Alert from "$lib/components/ui/alert";
    // @ts-ignore
    import * as Dialog from "$lib/components/ui/dialog";
    import {Button} from "$lib/components/ui/button";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    import type {BookingPrincipalRes} from "$lib/api/core/data-contracts";
    import {revertNeedsWarning} from "$lib/ktmb_cancel";

    // Admin-only "Revert to Pending". The booking is bought again after this, so when KTMB may
    // already have been paid for it, it asks first. The parent does the revert (on:revert).
    export let booking: BookingPrincipalRes;
    export let busy = false;

    const dispatch = createEventDispatcher<{revert: void}>();
    let open = false;

    function start() {
        if (revertNeedsWarning(booking)) open = true;
        else dispatch("revert");
    }

    function confirm() {
        open = false;
        dispatch("revert");
    }
</script>

<Button variant="outline" class="w-full sm:max-w-40" disabled={busy} on:click={start} data-testid="revert-open">
    {#if busy}
        <LucideLoader class="mr-2 h-4 w-4 animate-spin"/>
    {:else}
        <RotateCcw class="mr-2 h-4 w-4"/>
    {/if}
    {$_('bookingActions.row.revert', {locale: $lang})}
</Button>

<Dialog.Root bind:open>
    <Dialog.Content class="w-[95vw] max-w-lg">
        <Dialog.Header>
            <Dialog.Title>{$_('bookingActions.row.revert', {locale: $lang})}</Dialog.Title>
        </Dialog.Header>
        <Alert.Root variant="destructive">
            <AlertTriangle class="h-4 w-4"/>
            <Alert.Title>{$_('bookingActions.ktmbCancel.revertWarningTitle', {locale: $lang})}</Alert.Title>
            <Alert.Description>{$_('bookingActions.ktmbCancel.revertWarning', {locale: $lang})}</Alert.Description>
        </Alert.Root>
        <div class="flex flex-col sm:flex-row gap-2 justify-end">
            <Button variant="secondary" on:click={() => open = false}>{$_('bookingActions.ktmbCancel.overrideClose', {locale: $lang})}</Button>
            <Button variant="destructive" on:click={confirm}>{$_('bookingActions.ktmbCancel.revertConfirm', {locale: $lang})}</Button>
        </div>
    </Dialog.Content>
</Dialog.Root>
