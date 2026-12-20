<script lang="ts">
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    import Page from "$lib/components/complex/page.svelte";
    import {Res} from "$lib/core/result";
    import type {AdminWalletPiecesRes} from "$lib/api/core/data-contracts";
    import type {ProblemDetails} from "../../../../errors/problem_details";
    import {problem} from "../../../../store";
    import Loader from "$lib/components/complex/loader.svelte";
    import {Badge} from "$lib/components/ui/badge";
    import {Button} from "$lib/components/ui/button";
    //@ts-ignore
    import * as Table from "$lib/components/ui/table";
    import type {PageData} from "./$types";
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatEventDateTime} from "$lib/i18n";
    import {adminPiecesView} from "$lib/components/entities/Withdrawals/pieces/admin-pieces";

    export let data: PageData;

    $: ledger = (Res.fromSerial<AdminWalletPiecesRes, ProblemDetails>(data.result)
        .match({
            ok: (a: AdminWalletPiecesRes): AdminWalletPiecesRes => {
                problem.set(null);
                return a;
            },
            err: (e) => {
                console.error(e);
                problem.set(e);
                return null as never;
            }
        }) satisfies Promise<AdminWalletPiecesRes>);
</script>

<Page notFoundMessage={$_('withdrawals.pieces.ledger.notFound', {locale: $lang})}>
    <div class="border-b border-b-muted">
        <h2 class="py-10 text-3xl lg:text-4xl text-foreground max-w-[1200px] w-11/12 mx-auto">
            {$_('withdrawals.pieces.ledger.title', {locale: $lang})}
        </h2>
    </div>
    <div class="w-full min-h-[80vh] bg-muted dark:bg-background">
        <div class="flex flex-col gap-6 w-11/12 max-w-[1200px] mx-auto py-8">
            {#await ledger}
                <Loader/>
            {:then l}
                {@const v = adminPiecesView(l)}
                {#if v.broken}
                    <Badge variant="destructive" class="self-start">{$_('withdrawals.pieces.ledger.broken', {locale: $lang})}</Badge>
                {/if}
                <p class="text-sm text-muted-foreground">{$_('withdrawals.pieces.ledger.balance', {locale: $lang, values: {usable: formatMoney(v.balance.usable, $lang), booking: formatMoney(v.balance.bookingReserve, $lang), withdraw: formatMoney(v.balance.withdrawReserve, $lang)}})}</p>
                <div>
                    <h3 class="text-lg mb-2">{$_('withdrawals.pieces.ledger.pieces', {locale: $lang})}</h3>
                    <Table.Root data-testid="ledger-pieces">
                        <Table.Header>
                            <Table.Row>
                                <Table.Head>{$_('withdrawals.pieces.ledger.source', {locale: $lang})}</Table.Head>
                                <Table.Head>{$_('withdrawals.pieces.ledger.created', {locale: $lang})}</Table.Head>
                                <Table.Head class="text-right">{$_('withdrawals.pieces.ledger.original', {locale: $lang})}</Table.Head>
                                <Table.Head class="text-right">{$_('withdrawals.pieces.ledger.usable', {locale: $lang})}</Table.Head>
                                <Table.Head class="text-right">{$_('withdrawals.pieces.ledger.bookingReserve', {locale: $lang})}</Table.Head>
                                <Table.Head class="text-right">{$_('withdrawals.pieces.ledger.withdrawReserve', {locale: $lang})}</Table.Head>
                            </Table.Row>
                        </Table.Header>
                        <Table.Body>
                            {#each v.pieces as p (p.id)}
                                <Table.Row>
                                    <Table.Cell>{$_(`withdrawals.pieces.source.${p.source}`, {locale: $lang, default: p.source})}<div class="font-mono text-xs text-muted-foreground">{p.id.slice(0, 8)}…</div></Table.Cell>
                                    <Table.Cell><EventTime value={p.createdAt} reserve={reserveEventTime(formatEventDateTime(p.createdAt, $lang, null))}>{formatEventDateTime(p.createdAt, $lang, $viewerTz)}</EventTime></Table.Cell>
                                    <Table.Cell class="text-right tabular-nums">{formatMoney(p.original, $lang)}</Table.Cell>
                                    <Table.Cell class="text-right tabular-nums">{formatMoney(p.usable, $lang)}</Table.Cell>
                                    <Table.Cell class="text-right tabular-nums">{formatMoney(p.bookingReserve, $lang)}</Table.Cell>
                                    <Table.Cell class="text-right tabular-nums">{formatMoney(p.withdrawReserve, $lang)}</Table.Cell>
                                </Table.Row>
                            {/each}
                        </Table.Body>
                    </Table.Root>
                </div>
                <div>
                    <h3 class="text-lg mb-2">{$_('withdrawals.pieces.ledger.movements', {locale: $lang})}</h3>
                    <Table.Root data-testid="ledger-movements">
                        <Table.Header>
                            <Table.Row>
                                <Table.Head>{$_('withdrawals.pieces.ledger.when', {locale: $lang})}</Table.Head>
                                <Table.Head>{$_('withdrawals.pieces.ledger.piece', {locale: $lang})}</Table.Head>
                                <Table.Head>{$_('withdrawals.pieces.ledger.from', {locale: $lang})}</Table.Head>
                                <Table.Head>{$_('withdrawals.pieces.ledger.to', {locale: $lang})}</Table.Head>
                                <Table.Head class="text-right">{$_('fields.amount', {locale: $lang})}</Table.Head>
                            </Table.Row>
                        </Table.Header>
                        <Table.Body>
                            {#each v.movements as m (m.id)}
                                <Table.Row>
                                    <Table.Cell><EventTime value={m.createdAt} reserve={reserveEventTime(formatEventDateTime(m.createdAt, $lang, null))}>{formatEventDateTime(m.createdAt, $lang, $viewerTz)}</EventTime></Table.Cell>
                                    <Table.Cell class="font-mono text-xs">{m.lotId.slice(0, 8)}…</Table.Cell>
                                    <Table.Cell>{$_(`withdrawals.pieces.container.${m.from}`, {locale: $lang, default: m.from})}</Table.Cell>
                                    <Table.Cell>{$_(`withdrawals.pieces.container.${m.to}`, {locale: $lang, default: m.to})}</Table.Cell>
                                    <Table.Cell class="text-right tabular-nums">{formatMoney(m.amount, $lang)}</Table.Cell>
                                </Table.Row>
                            {/each}
                        </Table.Body>
                    </Table.Root>
                    {#if v.nextSkip != null}
                        <Button variant="outline" size="sm" class="mt-2" href="?skip={v.nextSkip}">{$_('withdrawals.pieces.ledger.more', {locale: $lang})}</Button>
                    {/if}
                </div>
            {/await}
        </div>
    </div>
</Page>
