<script lang="ts">
    //@ts-ignore
    import * as Card from "$lib/components/ui/card";
    //@ts-ignore
    import * as Table from "$lib/components/ui/table";
    import {Badge} from "$lib/components/ui/badge";
    import {Button} from "$lib/components/ui/button";
    import {Input} from "$lib/components/ui/input";
    import {Copy, Search} from "lucide-svelte";
    import {goto} from "$app/navigation";
    import {onDestroy} from "svelte";
    import {restoreTypedFilters, setTypedFilters} from "$lib/typed-filters";
    import {toast} from "svelte-sonner";
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatEventDateTime} from "$lib/i18n";
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    import {shortenId} from "$lib/components/entities/Withdrawals/withdrawal";
    import {LIST_LIMIT, capturedOf, methodLabel, paidAt, parseRef, reachedWallet, statusKind} from "$lib/components/entities/Payments/intent-search";
    import type {PageData, Snapshot} from "./$types";

    export let data: PageData;

    // the box follows the search that was made (a match, back / forward) only when its ref really changes. A bare
    // `$: box = data.ref` re-runs on every re-render (and whenever box itself is set), wiping what was typed.
    // Typing alone never searches.
    let box = data.ref;
    let lastRef = data.ref;
    $: if (data.ref !== lastRef) {
        lastRef = data.ref;
        box = data.ref;
    }

    $: result = data.result;

    export const snapshot: Snapshot<string> = {
        capture: () => data.ref,
        restore: (kept) => void restoreTypedFilters({payment: kept}),
    };
    onDestroy(() => setTypedFilters({payment: ""}));

    // Each search is its own step for Back, so the entry left behind is made (and its snapshot kept) first. A bad id is
    // still searched, so the page can say what is wrong.
    async function search(text: string) {
        const p = parseRef(text);
        const ref = p.kind === 'ok' ? p.ref : text.trim();
        if (ref === data.ref) {
            box = ref;
            return;
        }
        await goto('/payments/search', {keepFocus: true, noScroll: true});
        await restoreTypedFilters({payment: ref});
    }

    const submit = () => search(box);

    async function copy(text: string) {
        try {
            await navigator.clipboard.writeText(text);
            toast.info($_('admin.paymentSearch.copied', {locale: $lang}));
        } catch (e) {
            console.error(e);
        }
    }

    const BADGE = {paid: 'bg-green-500', dead: 'bg-red-500', pending: 'bg-amber-500', unknown: 'bg-gray-500'} as const;
    const WORDS = {paid: 'statusPaid', dead: 'statusDead', pending: 'statusPending', unknown: 'statusUnknown'} as const;

    const when = (v: string) => formatEventDateTime(v, $lang, $viewerTz);
    const reserve = (v: string) => reserveEventTime(formatEventDateTime(v, $lang, null));
</script>

<div class="flex flex-col">
    <div class="flex flex-col gap-4 w-11/12 max-w-[1200px] mx-auto my-12">
        <Card.Root>
            <Card.Header>
                <Card.Title>{$_('admin.paymentSearch.title', {locale: $lang})}</Card.Title>
                <Card.Description>{$_('admin.paymentSearch.description', {locale: $lang})}</Card.Description>
            </Card.Header>
            <Card.Content>
                <form class="flex flex-col gap-2 sm:flex-row" on:submit|preventDefault={submit}>
                    <label class="sr-only" for="intent-ref">{$_('admin.paymentSearch.label', {locale: $lang})}</label>
                    <Input id="intent-ref" class="font-mono min-w-0 flex-1" autocomplete="off" autocapitalize="off"
                           spellcheck={false} maxlength={400}
                           placeholder={$_('admin.paymentSearch.placeholder', {locale: $lang})} bind:value={box}/>
                    <div class="flex gap-2">
                        <Button type="submit" class="flex-1 sm:flex-none">
                            <Search class="mr-2 h-4 w-4"/>{$_('admin.paymentSearch.button', {locale: $lang})}
                        </Button>
                        {#if data.ref}
                            <Button variant="outline" on:click={() => search("")}>
                                {$_('admin.paymentSearch.clear', {locale: $lang})}
                            </Button>
                        {/if}
                    </div>
                </form>
            </Card.Content>
        </Card.Root>

        {#if result.kind === 'bad'}
            <div id="intent-bad" role="alert" class="rounded-md border border-destructive p-4 text-sm text-destructive">
                {$_(result.why === 'long' ? 'admin.paymentSearch.badLong' : 'admin.paymentSearch.badChars', {locale: $lang})}
            </div>
        {:else if result.kind === 'notFound'}
            <div id="intent-not-found" class="rounded-md border p-4 text-sm text-muted-foreground">
                {$_('admin.paymentSearch.notFound', {locale: $lang})}
            </div>
        {:else if result.kind === 'error'}
            <div id="intent-error" role="alert" class="rounded-md border border-destructive p-4 text-sm text-destructive">
                {$_('admin.paymentSearch.error', {locale: $lang})}
            </div>
        {:else if result.kind === 'list'}
            <Card.Root id="intent-list">
                <Card.Header>
                    <Card.Title>{$_('admin.paymentSearch.matches', {locale: $lang, values: {ref: result.ref}})}</Card.Title>
                    <Card.Description>
                        {$_('admin.paymentSearch.matchesHint', {locale: $lang, values: {count: LIST_LIMIT}})}
                        {#if result.more} {$_('admin.paymentSearch.matchesMore', {locale: $lang})}{/if}
                    </Card.Description>
                </Card.Header>
                <Card.Content>
                    <div class="flex flex-col gap-2">
                        {#each result.matches as m (m.id)}
                            {@const k = statusKind(m.status)}
                            <button type="button" class="flex w-full flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-left hover:bg-muted"
                               on:click={() => search(m.externalReference ?? '')}>
                                <span class="font-mono text-xs break-all" title={m.externalReference ?? ''}>{m.externalReference ? shortenId(m.externalReference, 18, 6) : '—'}</span>
                                <span class="flex items-center gap-2 text-sm">
                                    <span class="whitespace-nowrap">{formatMoney(m.amount, $lang, {currency: m.currency ?? 'SGD'})}</span>
                                    <Badge class={BADGE[k]}>{$_(`admin.paymentSearch.${WORDS[k]}`, {locale: $lang})}</Badge>
                                </span>
                                <span class="w-full text-xs text-muted-foreground">
                                    <EventTime value={m.createdAt} reserve={reserve(m.createdAt)}>{when(m.createdAt)}</EventTime>
                                </span>
                            </button>
                        {/each}
                    </div>
                </Card.Content>
            </Card.Root>
        {:else if result.kind === 'found'}
            {@const p = result.payment.principal}
            {@const w = result.payment.wallet}
            {@const t = result.payment.transaction}
            {@const k = statusKind(p.status)}
            {@const captured = capturedOf(p, data.isOwner)}
            {@const paid = paidAt(p.statuses)}
            {@const method = methodLabel(t)}
            {@const landed = reachedWallet(result.payment)}
            <Card.Root id="intent-customer">
                <Card.Header><Card.Title>{$_('admin.paymentSearch.customer', {locale: $lang})}</Card.Title></Card.Header>
                <Card.Content class="flex flex-col gap-3 text-sm">
                    {#if result.customer}
                        <div class="flex flex-col"><span class="text-xs text-muted-foreground">{$_('admin.paymentSearch.username', {locale: $lang})}</span>
                            <span class="text-base font-semibold break-all">{result.customer.username ?? '—'}</span></div>
                        <div class="flex flex-col"><span class="text-xs text-muted-foreground">{$_('admin.paymentSearch.email', {locale: $lang})}</span>
                            <span class="break-all">{result.customer.email ?? $_('admin.paymentSearch.noEmail', {locale: $lang})}</span></div>
                    {:else if result.customerFailed}
                        <div class="text-muted-foreground">{$_('admin.paymentSearch.customerFailed', {locale: $lang})}</div>
                    {/if}
                    <div class="flex flex-wrap gap-2">
                        {#if w.userId}
                            <Button variant="outline" size="sm" href="/users/{encodeURIComponent(w.userId)}">{$_('admin.paymentSearch.openUser', {locale: $lang})}</Button>
                        {/if}
                        <Button variant="outline" size="sm" href="/wallets/{encodeURIComponent(w.id)}">{$_('admin.paymentSearch.openWallet', {locale: $lang})}</Button>
                    </div>
                </Card.Content>
            </Card.Root>

            <Card.Root id="intent-payment">
                <Card.Header><Card.Title>{$_('admin.paymentSearch.payment', {locale: $lang})}</Card.Title></Card.Header>
                <Card.Content class="flex flex-col gap-3 text-sm">
                    <div class="flex flex-col"><span class="text-xs text-muted-foreground">{$_('admin.paymentSearch.intentId', {locale: $lang})}</span>
                        <span class="flex items-center gap-2">
                            <span class="font-mono text-xs break-all">{p.externalReference ?? result.ref}</span>
                            <Button type="button" variant="ghost" size="icon" class="h-8 w-8 shrink-0"
                                    aria-label={$_('admin.paymentSearch.copy', {locale: $lang})}
                                    on:click={() => copy(p.externalReference ?? data.ref.trim())}><Copy class="h-4 w-4"/></Button>
                        </span></div>
                    <div class="flex flex-col"><span class="text-xs text-muted-foreground">{$_('admin.paymentSearch.status', {locale: $lang})}</span>
                        <span><Badge class={BADGE[k]}>{$_(`admin.paymentSearch.${WORDS[k]}`, {locale: $lang})}</Badge>
                            {#if p.status}<span class="ml-2 font-mono text-xs text-muted-foreground">{p.status}</span>{/if}</span></div>
                    <div class="flex flex-col"><span class="text-xs text-muted-foreground">{$_('admin.paymentSearch.amount', {locale: $lang})}</span>
                        <span class="text-base font-semibold">{formatMoney(p.amount, $lang, {currency: p.currency ?? 'SGD'})}</span></div>
                    {#if captured !== null}
                        <div class="flex flex-col"><span class="text-xs text-muted-foreground">{$_('admin.paymentSearch.captured', {locale: $lang})}</span>
                            <span>{formatMoney(captured, $lang, {currency: p.currency ?? 'SGD'})}</span></div>
                    {/if}
                    <div class="flex flex-col"><span class="text-xs text-muted-foreground">{$_('admin.paymentSearch.created', {locale: $lang})}</span>
                        <span><EventTime value={p.createdAt} reserve={reserve(p.createdAt)}>{when(p.createdAt)}</EventTime></span></div>
                    {#if paid}
                        <div class="flex flex-col"><span class="text-xs text-muted-foreground">{$_('admin.paymentSearch.paid', {locale: $lang})}</span>
                            <span><EventTime value={paid} reserve={reserve(paid)}>{when(paid)}</EventTime></span></div>
                    {/if}
                    <div class="flex flex-col"><span class="text-xs text-muted-foreground">{$_('admin.paymentSearch.lastUpdated', {locale: $lang})}</span>
                        <span><EventTime value={p.lastUpdated} reserve={reserve(p.lastUpdated)}>{when(p.lastUpdated)}</EventTime></span></div>
                    {#if method}
                        <div class="flex flex-col"><span class="text-xs text-muted-foreground">{$_('admin.paymentSearch.method', {locale: $lang})}</span>
                            <span>{method}</span></div>
                    {/if}
                    {#if p.gateway}
                        <div class="flex flex-col"><span class="text-xs text-muted-foreground">{$_('admin.paymentSearch.gateway', {locale: $lang})}</span>
                            <span>{p.gateway}</span></div>
                    {/if}
                    <div id="intent-landed" class="rounded-md border p-3 font-medium {landed ? 'border-green-600 text-green-700 dark:text-green-400' : 'border-amber-500 text-amber-700 dark:text-amber-400'}">
                        {$_(landed ? 'admin.paymentSearch.walletReached' : 'admin.paymentSearch.walletNotReached', {locale: $lang})}
                    </div>
                </Card.Content>
            </Card.Root>
        {/if}
    </div>
</div>
