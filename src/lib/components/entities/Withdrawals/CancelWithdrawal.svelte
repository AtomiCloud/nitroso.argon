<script lang="ts">
    import {Button, buttonVariants} from "$lib/components/ui/button";

    //@ts-ignore
    import * as Dialog from "$lib/components/ui/dialog";
    //@ts-ignore
    import * as Alert from "$lib/components/ui/alert";
    import {toResult} from "$lib/utility";
    import {describeProblem} from "$lib/components/entities/Withdrawals/pieces/problem";
    import {api} from "../../../../store";
    import {toast} from "svelte-sonner";
    import {invalidateAll} from "$app/navigation";
    import type {CancelWithdrawalReq, WithdrawalPrincipalRes} from "$lib/api/core/data-contracts";
    import {type SafeParseError, z, type ZodIssue} from "zod";
    import {LucideLoader} from "lucide-svelte";
    import {tick} from "svelte";
    import {Textarea} from "$lib/components/ui/textarea";
    import Validation from "$lib/components/core/Validation.svelte";
    import {isCardRefund} from "./withdrawal";
    import {isPiecesFlow} from "./approval";
    import {callPieces} from "./pieces/call";
    import {parseCreated} from "./pieces/problem";
    import {_} from "svelte-i18n";
    import {noteAction} from "./live-status";
    import {lang, formatMoney} from "$lib/i18n";

    export let withdrawal: WithdrawalPrincipalRes;
    export let userId: string;
    /** admin panel: a quiet full-width secondary button instead of the solid red one; same dialog */
    export let secondary = false;
    /** the words on the button that opens the dialog; the default is "Cancel" */
    export let triggerLabel: string | null = null;
    /** a plain-words reason this action cannot be used now (a part is held for a hand payment): the button is disabled and says why */
    export let blockedReason: string | null = null;

    let dialogOpen = false;
    let submitting = false;
    let errors: ZodIssue[] = [];
    let taints: Record<string, boolean> = {}

    $: cancelWithdrawalSchema = z.object({
        note: z
            .string()
            .min(2, {message: $_('withdrawals.cancel.noteRequired', { locale: $lang })})
            .max(4096, {message: $_('withdrawals.cancel.noteTooLong', { locale: $lang })})
    });

    type CancelWithdrawal = { note: string };
    const val: CancelWithdrawal = {
        note: "",
    }

    const onChange = (path: string) => async () => {
        await tick();
        taints[path] = true;
        const r = cancelWithdrawalSchema.safeParse(val);
        if (!r.success) {
            const e = r as SafeParseError<CancelWithdrawalReq>;
            errors = e.error.errors;
        } else {
            errors = [];
        }
    }

    async function submit() {
        onChange("");
        if (errors.length === 0) {
            await cancelWithdrawal(val.note);
        }
    }

    async function cancelWithdrawal(note: string) {
        submitting = true;
        noteAction();
        if (isPiecesFlow(withdrawal)) {
            // a Pieces withdrawal is cancelled on its own endpoint (the slices go back to the same pieces)
            const r = await callPieces(() => $api.vWithdrawalPiecesCancelCreate(withdrawal.id, "1.0", {note}), $_('withdrawals.cancel.failed', { locale: $lang }));
            if (r.kind === 'ok' && parseCreated(r.data, {id: withdrawal.id, status: 'Cancel'})) {
                toast.info($_('withdrawals.cancel.success', { locale: $lang, values: { amount: formatMoney(withdrawal.record?.amount ?? 0, $lang) } }));
                dialogOpen = false;
                invalidateAll();
            } else {
                if (r.kind === 'problem') console.error(r.problem);
                toast.error(r.kind === 'problem' ? (r.problem.detail ?? $_('withdrawals.cancel.failed', { locale: $lang })) : $_('withdrawals.cancel.failed', { locale: $lang }));
                // the answer is unclear or refused: show the true state
                invalidateAll();
            }
            submitting = false;
            noteAction();
            return;
        }
        await toResult(() => $api.vWithdrawalCancelCreate(withdrawal.id, userId, "1.0", {note}
        ), $_('withdrawals.cancel.failed', { locale: $lang })).match({
            ok: () => {
                toast.info($_('withdrawals.cancel.success', { locale: $lang, values: { amount: formatMoney(withdrawal.record?.amount ?? 0, $lang) } }));
                dialogOpen = false;
                invalidateAll();
            },
            err: (e) => {
                console.error(e);
                toast.error(describeProblem(e, (k, v) => $_(k, { locale: $lang, values: v }), $_('withdrawals.cancel.failed', { locale: $lang })));
            }
        })
        submitting = false;
        noteAction();
    }
    $: isValid = errors.length === 0 && Object.entries(taints).length > 0;

</script>
<Dialog.Root bind:open={dialogOpen}>
    <Dialog.Trigger class={secondary ? `w-full min-h-[48px] ${buttonVariants({ variant: 'outline' })}` : `w-full lg:max-w-40  ${buttonVariants({ variant: 'destructive' })}`} data-testid="cancel-trigger" disabled={blockedReason != null} aria-describedby={blockedReason != null ? "cancel-blocked-why" : undefined}>
        {triggerLabel ?? $_('actions.cancel', { locale: $lang })}
    </Dialog.Trigger>
    {#if blockedReason != null}
        <p id="cancel-blocked-why" class="mt-1 text-xs text-muted-foreground" data-testid="cancel-blocked-why">{blockedReason}</p>
    {/if}
    <Dialog.Content>
        <Dialog.Header>
            <Dialog.Title>{$_('withdrawals.cancel.title', { locale: $lang })}</Dialog.Title>
            <Dialog.Description>
                <div class="flex flex-col gap-4">
                    <p class="text-justify py-2">
                        {#if isPiecesFlow(withdrawal)}
                            {$_('withdrawals.cancel.confirmPieces', { locale: $lang, values: { amount: formatMoney(withdrawal.record.amount, $lang) } })}
                        {:else if isCardRefund(withdrawal.record)}
                            {$_('withdrawals.cancel.confirmCard', { locale: $lang, values: { amount: formatMoney(withdrawal.record.amount, $lang) } })}
                        {:else}
                            {$_('withdrawals.cancel.confirm', { locale: $lang, values: { amount: formatMoney(withdrawal.record.amount, $lang), payNowNumber: withdrawal.record.payNowNumber } })}
                        {/if}
                    </p>
                    <Validation {errors} {taints} path="note">
                        <Textarea
                                placeholder={$_('fields.notes', { locale: $lang })}
                                bind:value={val.note}
                                on:input={onChange("note")}
                        />
                    </Validation>
                    <Button class="my-2" on:click={submit} disabled={submitting || !isValid}>
                        {#if submitting}
                            <LucideLoader class="mr-2 h-4 w-4 animate-spin"/>
                        {/if}
                        {$_(submitting ? 'actions.cancelling' : 'actions.cancel', { locale: $lang })}
                    </Button>
                </div>
            </Dialog.Description>
        </Dialog.Header>
    </Dialog.Content>
</Dialog.Root>
