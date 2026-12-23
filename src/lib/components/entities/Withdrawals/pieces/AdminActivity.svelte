<script lang="ts">
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    /**
     * "Activity" of one withdrawal for OWNERS: the existing owner-only audit trail (#415: GET admin/audit via
     * $api.vAdminAuditList, the same query builder as the Audit page) filtered by this withdrawal id. No new
     * endpoint. The page only mounts this for an owner; a plain admin never sees it (zinc would answer 403).
     */
    import {onMount} from "svelte";
    import {api} from "../../../../../store";
    import {toResult} from "$lib/utility";
    import {problemMessage} from "$lib/problem-message";
    import type {AdminAuditEventRes, AdminAuditPageRes, UserRes} from "$lib/api/core/data-contracts";
    import {Button} from "$lib/components/ui/button";
    import {LucideLoader} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang, formatMoney, formatEventDateTime} from "$lib/i18n";
    import {EMPTY_FILTERS, actorOf, auditHref, buildQuery, moneyOf, shortId, typeText} from "../../../../../routes/audit/audit";

    export let withdrawalId: string;
    /** changes whenever the withdrawal moved (status / legs): the list is read again */
    export let version = "";
    /** the requesting user: named in the closing "Requested" row, and used to label their own actions */
    export let requester: {id: string; username: string | null} | null = null;
    export let requestedAt: string | null = null;

    const LIMIT = 20;
    let events: AdminAuditEventRes[] = [];
    let hasMore = false;
    let loading = true;
    let error = "";
    let names: Record<string, string | null> = {};
    // an answer for an older request (or another withdrawal) is dropped
    let gen = 0;
    let mounted = false;
    const requested = new Set<string>();

    async function load() {
        const my = ++gen;
        const id = withdrawalId;
        error = "";
        const q = buildQuery({...EMPTY_FILTERS, withdrawalId: id}, $viewerTz, null, LIMIT);
        const r = await toResult(() => $api.vAdminAuditList("1", q), $_("audit.loadError", {locale: $lang}))
            .match({
                ok: (p: AdminAuditPageRes) => ({page: p, failure: null as unknown}),
                err: (e) => ({page: null as AdminAuditPageRes | null, failure: e as unknown}),
            });
        if (my !== gen) return;
        if (r.page == null) {
            console.error(r.failure);
            error = problemMessage(r.failure, $_("audit.loadError", {locale: $lang}));
        } else {
            events = (r.page.items ?? []).filter(e => e.withdrawalId == null || e.withdrawalId === id);
            hasMore = r.page.nextCursor != null;
            void lookupNames(events);
        }
        loading = false;
    }

    // usernames of the admins on screen (best effort: a failed lookup keeps the short id)
    async function lookupNames(list: AdminAuditEventRes[]) {
        const ids = new Set<string>();
        for (const e of list) if (e.actorKind !== "system" && e.actorKind !== "tin") ids.add(e.actorId);
        const todo = [...ids].filter(i => !(i in names) && !requested.has(i) && i !== requester?.id);
        todo.forEach(i => requested.add(i));
        await Promise.all(todo.map(async i => {
            const n = await toResult(() => $api.vUserDetail2(i, "1"), "").match({
                ok: (u: UserRes) => u.principal?.username ?? null,
                err: () => null as string | null,
            });
            names = {...names, [i]: n};
        }));
    }

    // `known` is passed from the template so the row re-renders when a username arrives
    function who(e: AdminAuditEventRes, known: Record<string, string | null>): string {
        const a = actorOf(e);
        if (a.kind === "system") return $_("audit.actor.system", {locale: $lang});
        if (a.kind === "tin") return $_("audit.actor.tin", {locale: $lang});
        if (requester && a.id === requester.id && requester.username) return `@${requester.username}`;
        const n = known[a.id];
        return n ? `@${n}` : shortId(a.id);
    }
    function label(e: AdminAuditEventRes): string {
        return typeText(e.type, k => $_(k, {locale: $lang}));
    }

    onMount(() => {
        mounted = true;
        return () => { gen++; };
    });
    $: reloadKey = `${withdrawalId}|${version}`;
    $: if (mounted && reloadKey) void load();
</script>

<div class="flex flex-col gap-3" data-testid="admin-activity">
    {#if loading}
        <div class="flex items-center gap-2 text-sm text-muted-foreground"><LucideLoader class="h-4 w-4 animate-spin"/>{$_('withdrawals.admin.activityLoading', {locale: $lang})}</div>
    {:else if error}
        <div class="flex flex-col items-start gap-1 text-sm" data-testid="activity-error">
            <p class="text-destructive">{error}</p>
            <Button variant="outline" size="sm" class="min-h-[44px]" on:click={() => { loading = true; void load(); }}>{$_('actions.retry', {locale: $lang})}</Button>
        </div>
    {:else}
        <ol class="flex flex-col">
            {#each events as e (e.id)}
                {@const money = moneyOf(e)}
                <li class="relative flex gap-3 pb-4 pl-0" data-testid="activity-event">
                    <span class="relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground" aria-hidden="true">
                        <svg viewBox="0 0 24 24" class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
                    </span>
                    <span class="absolute left-3 top-6 -ml-px h-[calc(100%-1.5rem)] w-0.5 bg-border" aria-hidden="true"></span>
                    <div class="min-w-0">
                        <!-- the separator is written as {' · '}: a bare " · " that opens an {#if} block loses its first
                             space in the client build, and the amount then reads glued to the action -->
                        <div class="break-words font-medium leading-snug">
                            {label(e)}{#if money.amount != null}{' · '}{money.sign}{formatMoney(money.amount, $lang)}{/if}
                        </div>
                        <div class="break-words text-sm text-muted-foreground">
                            {$_('audit.by', {locale: $lang})} {who(e, names)} · <EventTime value={e.occurredAt} reserve={reserveEventTime(formatEventDateTime(e.occurredAt, $lang, null))}>{formatEventDateTime(e.occurredAt, $lang, $viewerTz)}</EventTime>
                        </div>
                        {#if e.reason}
                            <div class="mt-1 whitespace-pre-wrap break-words rounded-md bg-muted px-2.5 py-1.5 text-sm">{e.reason}</div>
                        {/if}
                    </div>
                </li>
            {/each}
            {#if !hasMore && requestedAt}
                <li class="relative flex gap-3" data-testid="activity-requested">
                    <span class="relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground" aria-hidden="true">
                        <svg viewBox="0 0 24 24" class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
                    </span>
                    <div class="min-w-0">
                        <div class="break-words font-medium leading-snug">{$_('withdrawals.admin.requestedBy', {locale: $lang, values: {name: requester ? (requester.username ? `@${requester.username}` : shortId(requester.id)) : ''}})}</div>
                        <div class="text-sm text-muted-foreground"><EventTime value={requestedAt} reserve={reserveEventTime(formatEventDateTime(requestedAt, $lang, null))}>{formatEventDateTime(requestedAt, $lang, $viewerTz)}</EventTime></div>
                    </div>
                </li>
            {/if}
        </ol>
        {#if events.length === 0 && !requestedAt}
            <p class="text-sm text-muted-foreground">{$_('withdrawals.admin.activityEmpty', {locale: $lang})}</p>
        {/if}
        <a class="inline-flex min-h-[44px] items-center text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground" href={auditHref({withdrawalId})} data-testid="activity-all">
            {$_(hasMore ? 'withdrawals.admin.activityMore' : 'audit.link', {locale: $lang})} →
        </a>
    {/if}
</div>
