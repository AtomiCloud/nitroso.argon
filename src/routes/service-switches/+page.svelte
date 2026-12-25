<script lang="ts">
    // "Service switches" (admins + owners): pause or resume customers' NEW top-ups and NEW bookings from here,
    // effective within seconds with no release. Every flip needs a reason (3-500 characters); zinc keeps who,
    // when and why, and answers the new state of both switches plus the last changes.
    import {onMount} from "svelte";
    import {api} from "../../store";
    import {toResult} from "$lib/utility";
    import {isServerRejection, problemMessage} from "$lib/problem-message";
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    import type {ServiceSwitchesAdminRes} from "$lib/api/core/data-contracts";
    import {Button} from "$lib/components/ui/button";
    import {Badge} from "$lib/components/ui/badge";
    import {Label} from "$lib/components/ui/label";
    import {Textarea} from "$lib/components/ui/textarea";
    import Loader from "$lib/components/complex/loader.svelte";
    import {toast} from "svelte-sonner";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    import {formatEventDateTime} from "$lib/i18n/format";
    //@ts-ignore
    import * as Card from "$lib/components/ui/card";
    //@ts-ignore
    import * as Dialog from "$lib/components/ui/dialog";
    //@ts-ignore
    import * as Alert from "$lib/components/ui/alert";
    import {
        CARDS, REASON_MAX, REASON_MIN, flipBody, flipErrorKey, reasonOk, reasonProblem, shownHistory, stateOf,
        type SwitchCard,
    } from "./service-switches";

    let data: ServiceSwitchesAdminRes | null = null;
    let loading = true;
    let failed = false;

    async function load() {
        loading = true;
        await toResult(() => $api.vServiceSwitchesHistoryList("1.0"), $_("serviceSwitches.loadError", {locale: $lang})).match({
            ok: (r: ServiceSwitchesAdminRes) => {
                data = r;
                failed = false;
            },
            err: (e) => {
                console.error(e);
                failed = true;
            },
        });
        loading = false;
    }

    onMount(load);

    const name = (c: SwitchCard) => $_(`serviceSwitches.${c.i18n}.title`, {locale: $lang});
    // inside a sentence ("Pause new bookings?") the name is lower case
    const midName = (c: SwitchCard) => name(c).toLocaleLowerCase($lang);
    const at = (v: string, zone: string | null) => formatEventDateTime(v, $lang, zone);

    // ---- the flip dialog: one reason, required ----
    let dialogOpen = false;
    let target: SwitchCard | null = null;
    // the state AFTER the flip: true = resume, false = pause
    let toEnabled = false;
    let reason = "";
    let submitting = false;
    // bumped per dialog: an answer arriving after its dialog was replaced only refreshes the cards
    let dialogGen = 0;

    $: problem = reasonProblem(reason);
    $: canConfirm = reasonOk(reason) && !submitting;

    function openFlip(card: SwitchCard) {
        target = card;
        toEnabled = !stateOf(data, card).enabled;
        reason = "";
        dialogGen++;
        dialogOpen = true;
    }

    async function confirm() {
        if (target == null || !reasonOk(reason)) return;
        const card = target;
        const enabled = toEnabled;
        const gen = dialogGen;
        submitting = true;
        await toResult(() => $api.vServiceSwitchesUpdate(card.key, "1.0", flipBody(enabled, reason)),
            $_("serviceSwitches.toast.error", {locale: $lang})).match({
            ok: (r: ServiceSwitchesAdminRes) => {
                data = r;
                failed = false;
                toast.success($_(enabled ? "serviceSwitches.toast.resumed" : "serviceSwitches.toast.paused", {locale: $lang, values: {name: name(card)}}));
                if (gen === dialogGen) dialogOpen = false;
            },
            err: (e) => {
                console.error(e);
                const key = flipErrorKey(e);
                if (key) {
                    toast.error($_(key, {locale: $lang}));
                } else if (isServerRejection(e)) {
                    // zinc said no: nothing was changed
                    toast.error(problemMessage(e, $_("serviceSwitches.toast.error", {locale: $lang})));
                } else {
                    // a lost answer or a server error: the flip may have been saved, so say so and show the truth
                    toast.error($_("serviceSwitches.toast.unknown", {locale: $lang}));
                }
                if (key || !isServerRejection(e)) {
                    if (gen === dialogGen) dialogOpen = false;
                    load();
                }
            },
        });
        submitting = false;
    }
</script>

<div class="flex flex-col">
    <div class="border-b bg-muted">
        <div class="flex justify-center sm:justify-between gap-4 flex-wrap py-8 items-center text-foreground max-w-[1200px] w-11/12 mx-auto">
            <div class="text-3xl lg:text-4xl" data-testid="switches-title">{$_("serviceSwitches.title", {locale: $lang})}</div>
        </div>
    </div>

    <div class="max-w-[1200px] w-11/12 mx-auto py-6 flex flex-col gap-4">
        <Alert.Root>
            <Alert.Title>{$_("serviceSwitches.explainTitle", {locale: $lang})}</Alert.Title>
            <Alert.Description>
                <ul class="list-disc pl-5 space-y-1 text-sm">
                    <li>{$_("serviceSwitches.explain.stop", {locale: $lang})}</li>
                    <li>{$_("serviceSwitches.explain.goes", {locale: $lang})}</li>
                    <li>{$_("serviceSwitches.explain.reason", {locale: $lang})}</li>
                </ul>
            </Alert.Description>
        </Alert.Root>

        {#if loading && data === null}
            <Loader/>
        {:else if failed && data === null}
            <div class="flex items-center gap-3">
                <p class="text-sm text-destructive">{$_("serviceSwitches.loadError", {locale: $lang})}</p>
                <Button variant="outline" size="sm" on:click={load}>{$_("serviceSwitches.reload", {locale: $lang})}</Button>
            </div>
        {:else}
            <div class="grid gap-4 md:grid-cols-2">
                {#each CARDS as card (card.key)}
                    {@const s = stateOf(data, card)}
                    <Card.Root data-testid="switch-{card.key}">
                        <Card.Header class="p-4 pb-2">
                            <div class="flex flex-wrap items-center justify-between gap-2">
                                <div class="flex flex-col">
                                    <span class="text-lg font-medium">{name(card)}</span>
                                    <span class="text-sm text-muted-foreground">{$_(`serviceSwitches.${card.i18n}.description`, {locale: $lang})}</span>
                                </div>
                                <Badge variant={s.enabled ? "secondary" : "destructive"} data-testid="switch-state-{card.key}">
                                    {$_(s.enabled ? "serviceSwitches.state.open" : "serviceSwitches.state.paused", {locale: $lang})}
                                </Badge>
                            </div>
                        </Card.Header>
                        <Card.Content class="p-4 pt-2 flex flex-col gap-3 text-sm">
                            {#if s.changedAt}
                                <div class="flex flex-col gap-0.5">
                                    <span>{$_("serviceSwitches.changedBy", {locale: $lang, values: {by: s.changedBy ?? "?"}})}
                                        <EventTime value={s.changedAt} reserve={reserveEventTime($_("serviceSwitches.changedAt", {locale: $lang, values: {at: at(s.changedAt, null)}}))}>{$_("serviceSwitches.changedAt", {locale: $lang, values: {at: at(s.changedAt, $viewerTz)}})}</EventTime></span>
                                    {#if s.reason}
                                        <span class="text-muted-foreground break-words">{$_("serviceSwitches.why", {locale: $lang, values: {reason: s.reason}})}</span>
                                    {/if}
                                </div>
                            {:else}
                                <span class="text-muted-foreground">{$_("serviceSwitches.neverChanged", {locale: $lang})}</span>
                            {/if}
                            <div>
                                <Button variant={s.enabled ? "destructive" : "default"} data-testid="switch-flip-{card.key}"
                                        on:click={() => openFlip(card)}>
                                    {$_(s.enabled ? "serviceSwitches.pause" : "serviceSwitches.resume", {locale: $lang})}
                                </Button>
                            </div>
                        </Card.Content>
                    </Card.Root>
                {/each}
            </div>

            <div class="flex flex-col gap-2" data-testid="switch-history">
                <h2 class="text-lg font-medium">{$_("serviceSwitches.history.title", {locale: $lang})}</h2>
                {#each shownHistory(data) as h, i (h.changedAt + h.key + i)}
                    {@const card = CARDS.find(c => c.key === h.key)}
                    <div class="flex flex-col gap-0.5 border rounded-md px-3 py-2 text-sm" data-testid="switch-history-row">
                        <span>
                            <EventTime value={h.changedAt} reserve={reserveEventTime($_("serviceSwitches.history.line", {locale: $lang, values: {name: card ? name(card) : h.key, action: $_(`serviceSwitches.history.${h.action}`, {locale: $lang}), by: h.changedBy, at: at(h.changedAt, null)}}))}>{$_("serviceSwitches.history.line", {locale: $lang, values: {name: card ? name(card) : h.key, action: $_(`serviceSwitches.history.${h.action}`, {locale: $lang}), by: h.changedBy, at: at(h.changedAt, $viewerTz)}})}</EventTime>
                        </span>
                        <span class="text-xs text-muted-foreground break-words">{h.reason}</span>
                    </div>
                {:else}
                    <p class="text-sm text-muted-foreground">{$_("serviceSwitches.history.empty", {locale: $lang})}</p>
                {/each}
            </div>
        {/if}
    </div>
</div>

<Dialog.Root bind:open={dialogOpen}>
    <Dialog.Content class="max-w-md">
        {#if target}
            <Dialog.Header>
                <Dialog.Title>{$_(toEnabled ? "serviceSwitches.dialog.resumeTitle" : "serviceSwitches.dialog.pauseTitle", {locale: $lang, values: {name: midName(target)}})}</Dialog.Title>
                <Dialog.Description>{$_(toEnabled ? "serviceSwitches.dialog.resumeDescription" : "serviceSwitches.dialog.pauseDescription", {locale: $lang})}</Dialog.Description>
            </Dialog.Header>
            <div class="flex flex-col gap-1">
                <Label for="switch-reason">{$_("serviceSwitches.dialog.reason", {locale: $lang, values: {min: REASON_MIN, max: REASON_MAX}})}</Label>
                <Textarea id="switch-reason" bind:value={reason} rows={3} data-testid="switch-reason" aria-required="true"/>
                <div class="flex justify-between gap-2 text-xs">
                    <span class="text-destructive" data-testid="switch-reason-problem">
                        {#if reason !== "" && problem === "short"}{$_("serviceSwitches.dialog.reasonShort", {locale: $lang, values: {min: REASON_MIN}})}{/if}
                        {#if problem === "long"}{$_("serviceSwitches.dialog.reasonLong", {locale: $lang, values: {max: REASON_MAX}})}{/if}
                    </span>
                    <span class="text-muted-foreground">{$_("serviceSwitches.dialog.count", {locale: $lang, values: {count: reason.trim().length, max: REASON_MAX}})}</span>
                </div>
            </div>
            <Dialog.Footer>
                <Button variant="outline" on:click={() => (dialogOpen = false)}>{$_("serviceSwitches.dialog.cancel", {locale: $lang})}</Button>
                <Button variant={toEnabled ? "default" : "destructive"} disabled={!canConfirm} data-testid="switch-confirm" on:click={confirm}>
                    {$_(toEnabled ? "serviceSwitches.dialog.confirmResume" : "serviceSwitches.dialog.confirmPause", {locale: $lang, values: {name: midName(target)}})}
                </Button>
            </Dialog.Footer>
        {/if}
    </Dialog.Content>
</Dialog.Root>
