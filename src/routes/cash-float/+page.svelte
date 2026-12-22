<script lang="ts">
    // "Cash float" — OWNER only (server guard + every zinc cash-float route is OnlyOwner).
    // What customers hold in wallets (usable / being withdrawn / in bookings), minus the wallets the
    // owner excluded (own + internal / test), next to the Airwallex balance and a "covers?" line.
    // A trend by day is deliberately not shown: zinc cannot split a day's ledger into the three parts exactly.
    import {onMount} from "svelte";
    import {api} from "../../store";
    import {toResult} from "$lib/utility";
    import {problemMessage} from "$lib/problem-message";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    import {formatSgd, formatNumber, formatEventDateTime} from "$lib/i18n/format";
    import {viewerTz} from "$lib/time/viewer-store";
    import {toast} from "svelte-sonner";
    import type {CashFloatRes, CashFloatExclusionRes} from "$lib/api/core/data-contracts";
    import {Button} from "$lib/components/ui/button";
    import {Input} from "$lib/components/ui/input";
    import {Label} from "$lib/components/ui/label";
    import Loader from "$lib/components/complex/loader.svelte";
    import {canAddExclusion, cashFloatCode, cashFloatErrorKey, coverState, exclusionLabel, createSequencer, partRows} from "./cash-float";
    //@ts-ignore
    import * as Card from "$lib/components/ui/card";
    //@ts-ignore
    import * as Dialog from "$lib/components/ui/dialog";
    //@ts-ignore
    import * as Alert from "$lib/components/ui/alert";

    let data: CashFloatRes | null = null;
    let loading = true;
    let failed = false;

    // a slow older answer must never overwrite a newer one (Reload, then an add before it returns)
    const loads = createSequencer();

    async function load() {
        const ticket = loads.next();
        loading = true;
        await toResult(() => $api.vAdminCashFloatList("1"), $_("cashFloat.loadError", {locale: $lang})).match({
            ok: (r: CashFloatRes) => {
                if (!loads.isCurrent(ticket)) return;
                data = r;
                failed = false;
            },
            err: (e) => {
                console.error(e);
                if (!loads.isCurrent(ticket)) return;
                // the last good snapshot stays on screen, with the error above it
                failed = true;
            },
        });
        if (loads.isCurrent(ticket)) loading = false;
    }

    onMount(load);

    $: cover = data ? coverState(data) : null;

    function err(e: any, fallback: string): string {
        const key = cashFloatErrorKey(cashFloatCode(e));
        return key ? $_(key, {locale: $lang}) : problemMessage(e, fallback);
    }

    // ---- add ----
    let addOpen = false;
    let identifier = "";
    let note = "";
    let submitting = false;
    let addError = "";
    // a cancelled in-flight add must not close or error the next dialog
    const adds = createSequencer();

    function openAdd() {
        adds.supersede();
        submitting = false;
        identifier = "";
        note = "";
        addError = "";
        addOpen = true;
    }

    function closeAdd() {
        adds.supersede();
        submitting = false;
        addOpen = false;
    }

    async function add() {
        const ticket = adds.next();
        submitting = true;
        addError = "";
        await toResult(() => $api.vAdminCashFloatExclusionsCreate("1", {identifier: identifier.trim(), note: note.trim()}),
            $_("cashFloat.add.error", {locale: $lang})).match({
            ok: (x: CashFloatExclusionRes) => {
                toast.success($_("cashFloat.add.success", {locale: $lang, values: {name: exclusionLabel(x)}}));
                // the list changed on the server whatever happened to the dialog
                load();
                if (adds.isCurrent(ticket)) addOpen = false;
            },
            err: (e) => {
                console.error(e);
                if (adds.isCurrent(ticket)) addError = err(e, $_("cashFloat.add.error", {locale: $lang}));
            },
        });
        if (adds.isCurrent(ticket)) submitting = false;
    }

    // ---- remove ----
    let removeOpen = false;
    let removeTarget: CashFloatExclusionRes | null = null;
    let removeError = "";
    const removes = createSequencer();

    function confirmRemove(x: CashFloatExclusionRes) {
        removes.supersede();
        submitting = false;
        removeTarget = x;
        removeError = "";
        removeOpen = true;
    }

    function closeRemove() {
        removes.supersede();
        submitting = false;
        removeOpen = false;
    }

    async function remove() {
        if (removeTarget == null) return;
        const t = removeTarget;
        const ticket = removes.next();
        submitting = true;
        removeError = "";
        await toResult(() => $api.vAdminCashFloatExclusionsDelete(t.userId, "1"),
            $_("cashFloat.remove.error", {locale: $lang})).match({
            ok: () => {
                toast.success($_("cashFloat.remove.success", {locale: $lang, values: {name: exclusionLabel(t)}}));
                load();
                if (removes.isCurrent(ticket)) removeOpen = false;
            },
            err: (e) => {
                console.error(e);
                if (removes.isCurrent(ticket)) removeError = err(e, $_("cashFloat.remove.error", {locale: $lang}));
            },
        });
        if (removes.isCurrent(ticket)) submitting = false;
    }
</script>

<div class="flex flex-col" data-testid="cash-float">
    <div class="border-b bg-muted">
        <div class="flex justify-center sm:justify-between gap-4 flex-wrap py-8 items-center text-foreground max-w-[1200px] w-11/12 mx-auto">
            <div class="text-3xl lg:text-4xl">{$_("cashFloat.title", {locale: $lang})}</div>
            <Button variant="outline" disabled={loading} on:click={load}>{$_("cashFloat.reload", {locale: $lang})}</Button>
        </div>
    </div>

    <div class="max-w-[1200px] w-11/12 mx-auto py-6 flex flex-col gap-4">
        <p class="text-sm text-muted-foreground">{$_("cashFloat.intro", {locale: $lang})}</p>

        {#if loading && data == null}
            <Loader/>
        {:else if failed && data == null}
            <div class="flex items-center gap-3">
                <p class="text-sm text-destructive">{$_("cashFloat.loadError", {locale: $lang})}</p>
                <Button variant="outline" size="sm" on:click={load}>{$_("cashFloat.reload", {locale: $lang})}</Button>
            </div>
        {:else if data}
            {#if failed}
                <Alert.Root variant="destructive" data-testid="stale-error">
                    <Alert.Description class="flex flex-wrap items-center justify-between gap-2">
                        <span>{$_("cashFloat.staleError", {locale: $lang})}</span>
                        <Button variant="outline" size="sm" disabled={loading} on:click={load}>{$_("cashFloat.reload", {locale: $lang})}</Button>
                    </Alert.Description>
                </Alert.Root>
            {/if}
            <!-- customers: the float -->
            <Card.Root>
                <Card.Header class="p-4 pb-2">
                    <Card.Title class="text-lg">{$_("cashFloat.customers", {locale: $lang})}</Card.Title>
                    <span class="text-xs text-muted-foreground" data-testid="customer-count">
                        {$_("cashFloat.wallets", {locale: $lang, values: {count: data.customers.walletCount}})}
                    </span>
                </Card.Header>
                <Card.Content class="p-4 pt-0 flex flex-col gap-2">
                    {#each partRows(data.customers) as r (r.key)}
                        <div class="flex justify-between gap-3 text-sm" data-testid="part-{r.key}">
                            <div class="flex flex-col">
                                <span>{$_(r.label, {locale: $lang})}</span>
                                {#if r.wallets != null}
                                    <span class="text-xs text-muted-foreground" data-testid="part-count-{r.key}">{$_("cashFloat.wallets", {locale: $lang, values: {count: r.wallets}})}</span>
                                {/if}
                            </div>
                            <span class="tabular-nums">{formatSgd(r.amount, $lang)}</span>
                        </div>
                    {/each}
                    <div class="flex justify-between gap-3 border-t pt-2 font-semibold" data-testid="part-total">
                        <div class="flex flex-col">
                            <span>{$_("cashFloat.total", {locale: $lang})}</span>
                            <span class="text-xs font-normal text-muted-foreground" data-testid="part-count-total">{$_("cashFloat.walletsMoney", {locale: $lang, values: {count: data.customers.anyMoneyWallets}})}</span>
                        </div>
                        <span class="tabular-nums">{formatSgd(data.customers.total, $lang)}</span>
                    </div>
                </Card.Content>
            </Card.Root>

            <!-- Airwallex + covers? -->
            <Card.Root>
                <Card.Header class="p-4 pb-2">
                    <Card.Title class="text-lg">{$_("cashFloat.airwallex", {locale: $lang})}</Card.Title>
                    {#if data.airwallex.available && data.airwallex.asOf}
                        <span class="text-xs text-muted-foreground">
                            {$_("cashFloat.asOf", {locale: $lang, values: {at: formatEventDateTime(data.airwallex.asOf, $lang, $viewerTz)}})}
                        </span>
                    {/if}
                </Card.Header>
                <Card.Content class="p-4 pt-0 flex flex-col gap-2">
                    {#if !data.airwallex.available}
                        <p class="text-sm text-muted-foreground" data-testid="airwallex-down">{$_("cashFloat.airwallexDown", {locale: $lang})}</p>
                    {:else}
                        {#each data.airwallex.balances as b (b.currency)}
                            <div class="flex flex-col gap-1 rounded-md border px-3 py-2 text-sm" data-testid="balance-{b.currency}">
                                <span class="font-medium">{b.currency}</span>
                                <div class="flex justify-between gap-3">
                                    <span>{$_("cashFloat.available", {locale: $lang})}</span>
                                    <span class="tabular-nums">{b.currency === "SGD" ? formatSgd(b.available, $lang) : `${b.currency} ${formatNumber(b.available, $lang, {minimumFractionDigits: 2, maximumFractionDigits: 2})}`}</span>
                                </div>
                                <div class="flex justify-between gap-3 text-muted-foreground">
                                    <span>{$_("cashFloat.pending", {locale: $lang})}</span>
                                    <span class="tabular-nums">{b.currency === "SGD" ? formatSgd(b.pending, $lang) : `${b.currency} ${formatNumber(b.pending, $lang, {minimumFractionDigits: 2, maximumFractionDigits: 2})}`}</span>
                                </div>
                            </div>
                        {/each}
                    {/if}
                    {#if cover}
                        <div data-testid="cover">
                            {#if cover.kind === "covers"}
                                <Alert.Root>
                                    <Alert.Title>{$_("cashFloat.cover.yes", {locale: $lang, values: {margin: formatSgd(cover.margin, $lang)}})}</Alert.Title>
                                    <Alert.Description class="text-xs">{$_("cashFloat.cover.explain", {locale: $lang, values: {available: formatSgd(cover.available, $lang), owed: formatSgd(cover.owed, $lang)}})}</Alert.Description>
                                </Alert.Root>
                            {:else if cover.kind === "short"}
                                <Alert.Root variant="destructive">
                                    <Alert.Title>{$_("cashFloat.cover.no", {locale: $lang, values: {short: formatSgd(cover.shortBy, $lang)}})}</Alert.Title>
                                    <Alert.Description class="text-xs">{$_("cashFloat.cover.explain", {locale: $lang, values: {available: formatSgd(cover.available, $lang), owed: formatSgd(cover.owed, $lang)}})}</Alert.Description>
                                </Alert.Root>
                            {:else}
                                <p class="text-sm text-muted-foreground">{$_("cashFloat.cover.unknown", {locale: $lang})}</p>
                            {/if}
                        </div>
                    {/if}
                </Card.Content>
            </Card.Root>

            <!-- excluded wallets -->
            <Card.Root>
                <Card.Header class="p-4 pb-2">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <Card.Title class="text-lg">{$_("cashFloat.excludedTitle", {locale: $lang})}</Card.Title>
                        <Button size="sm" on:click={openAdd}>{$_("cashFloat.add.open", {locale: $lang})}</Button>
                    </div>
                    <span class="text-xs text-muted-foreground">
                        {$_("cashFloat.excludedSummary", {locale: $lang, values: {count: formatNumber(data.excluded.walletCount, $lang), total: formatSgd(data.excluded.total, $lang)}})}
                    </span>
                </Card.Header>
                <Card.Content class="p-4 pt-0 flex flex-col gap-2">
                    {#if data.exclusions.length === 0}
                        <p class="text-sm text-muted-foreground">{$_("cashFloat.excludedEmpty", {locale: $lang})}</p>
                    {/if}
                    {#each data.exclusions as x (x.userId)}
                        <div class="flex flex-col gap-1 rounded-md border px-3 py-2 text-sm" data-testid="excluded-{x.userId}">
                            <div class="flex flex-wrap items-start justify-between gap-2">
                                <div class="flex flex-col min-w-0">
                                    <a class="font-medium hover:underline break-all" href="/users/{x.userId}">{exclusionLabel(x)}</a>
                                    <span class="text-xs text-muted-foreground break-all">{x.userId}</span>
                                    {#if x.email}<span class="text-xs text-muted-foreground break-all">{x.email}</span>{/if}
                                    <span class="text-xs">{x.note}</span>
                                </div>
                                <Button variant="outline" size="sm" on:click={() => confirmRemove(x)}>{$_("cashFloat.remove.open", {locale: $lang})}</Button>
                            </div>
                            <div class="flex flex-col gap-1 text-xs" data-testid="excluded-parts-{x.userId}">
                                {#each partRows(x) as r (r.key)}
                                    <div class="flex justify-between gap-3">
                                        <span class="text-muted-foreground">{$_(r.label, {locale: $lang})}</span>
                                        <span class="tabular-nums">{formatSgd(r.amount, $lang)}</span>
                                    </div>
                                {/each}
                            </div>
                            <span class="text-xs text-muted-foreground">
                                {$_("cashFloat.addedLine", {locale: $lang, values: {by: x.addedBy, at: formatEventDateTime(x.addedAt, $lang, $viewerTz)}})}
                            </span>
                        </div>
                    {/each}
                </Card.Content>
            </Card.Root>

            <p class="text-xs text-muted-foreground">{$_("cashFloat.noTrend", {locale: $lang})}</p>
        {/if}
    </div>
</div>

<Dialog.Root bind:open={addOpen} onOpenChange={(o) => { if (!o) closeAdd(); }}>
    <Dialog.Content class="max-w-md">
        <Dialog.Header>
            <Dialog.Title>{$_("cashFloat.add.title", {locale: $lang})}</Dialog.Title>
            <Dialog.Description>{$_("cashFloat.add.description", {locale: $lang})}</Dialog.Description>
        </Dialog.Header>
        <div class="flex flex-col gap-3">
            <div class="flex flex-col gap-1">
                <Label for="cf-identifier">{$_("cashFloat.add.identifier", {locale: $lang})}</Label>
                <Input id="cf-identifier" bind:value={identifier} maxlength={256}/>
            </div>
            <div class="flex flex-col gap-1">
                <Label for="cf-note">{$_("cashFloat.add.note", {locale: $lang})}</Label>
                <Input id="cf-note" bind:value={note} maxlength={512}/>
            </div>
            {#if addError}
                <Alert.Root variant="destructive"><Alert.Description>{addError}</Alert.Description></Alert.Root>
            {/if}
        </div>
        <Dialog.Footer>
            <Button variant="outline" on:click={closeAdd}>{$_("cashFloat.cancel", {locale: $lang})}</Button>
            <Button disabled={submitting || !canAddExclusion(identifier, note)} on:click={add}>{$_("cashFloat.add.confirm", {locale: $lang})}</Button>
        </Dialog.Footer>
    </Dialog.Content>
</Dialog.Root>

<Dialog.Root bind:open={removeOpen} onOpenChange={(o) => { if (!o) closeRemove(); }}>
    <Dialog.Content class="max-w-md">
        <Dialog.Header>
            <Dialog.Title>{$_("cashFloat.remove.title", {locale: $lang})}</Dialog.Title>
            <Dialog.Description>
                {#if removeTarget}{$_("cashFloat.remove.description", {locale: $lang, values: {name: exclusionLabel(removeTarget)}})}{/if}
            </Dialog.Description>
        </Dialog.Header>
        {#if removeError}
            <Alert.Root variant="destructive"><Alert.Description>{removeError}</Alert.Description></Alert.Root>
        {/if}
        <Dialog.Footer>
            <Button variant="outline" on:click={closeRemove}>{$_("cashFloat.cancel", {locale: $lang})}</Button>
            <Button variant="destructive" disabled={submitting} on:click={remove}>{$_("cashFloat.remove.confirm", {locale: $lang})}</Button>
        </Dialog.Footer>
    </Dialog.Content>
</Dialog.Root>
