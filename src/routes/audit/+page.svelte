<script lang="ts">
    // "Audit trail" (!A162), OWNER only (server guard + zinc's read API is
    // owner-only). Newest first, keyset paged ("Load more" → nextCursor).
    // Filters live in the query string so other pages can deep-link here
    // (?withdrawalId= / ?walletId= / ?actorId= / ?group= / ?from= / ?to=).
    import {viewerTz} from "$lib/time/viewer-store";
    import {onMount} from "svelte";
    import {page} from "$app/stores";
    import {goto} from "$app/navigation";
    import {api} from "../../store";
    import {toResult} from "$lib/utility";
    import {problemMessage} from "$lib/problem-message";
    import type {AdminAuditEventRes, AdminAuditPageRes, RoleMemberRes, UserRes} from "$lib/api/core/data-contracts";
    import {Button} from "$lib/components/ui/button";
    import {Label} from "$lib/components/ui/label";
    import Loader from "$lib/components/complex/loader.svelte";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    import AuditEvent from "./AuditEvent.svelte";
    import {
        EMPTY_FILTERS, GROUPS, appendPage, buildQuery, filtersFromSearch, filtersToSearch, groupLabelKey, hasFilters,
        filterProblem, nextCursorOf, shortId, type AuditFilters,
    } from "./audit";

    let filters: AuditFilters = filtersFromSearch($page.url.searchParams);
    let events: AdminAuditEventRes[] = [];
    let cursor: number | null = null;
    let loading = true;
    let loadingMore = false;
    let error = "";
    let moreError = "";
    let filterError = "";
    let names: Record<string, string | null> = {};
    let staff: RoleMemberRes[] = [];
    // bumped on every (re)load: an answer for filters the owner already left is dropped
    let gen = 0;

    const requested = new Set<string>();

    async function fetchPage(f: AuditFilters, c: number | null): Promise<AdminAuditPageRes> {
        const q = buildQuery(f, $viewerTz, c);
        const r = await toResult(() => $api.vAdminAuditList("1", q), $_("audit.loadError", {locale: $lang}))
            .match({
                ok: (p: AdminAuditPageRes) => ({page: p, failure: null as unknown}),
                err: (e) => ({page: null as AdminAuditPageRes | null, failure: e as unknown}),
            });
        if (r.page == null) throw r.failure;
        return r.page;
    }

    async function reload() {
        const my = ++gen;
        const f = filters;
        loadingMore = false;
        loading = true;
        error = "";
        moreError = "";
        const bad = filterProblem(f);
        filterError = bad ? $_(`audit.filter.${bad}`, {locale: $lang}) : "";
        if (bad) {
            events = [];
            cursor = null;
            loading = false;
            return;
        }
        try {
            const r = await fetchPage(f, null);
            if (my !== gen) return;
            events = appendPage([], r.items ?? [], f.group);
            cursor = nextCursorOf(r);
            lookupNames(events);
        } catch (e) {
            if (my !== gen) return;
            console.error(e);
            events = [];
            cursor = null;
            error = problemMessage(e, $_("audit.loadError", {locale: $lang}));
        }
        loading = false;
    }

    async function loadMore() {
        if (cursor == null || loadingMore) return;
        const my = gen;
        const f = filters;
        loadingMore = true;
        moreError = "";
        try {
            const r = await fetchPage(f, cursor);
            if (my !== gen) return;
            events = appendPage(events, r.items ?? [], f.group);
            cursor = nextCursorOf(r);
            lookupNames(r.items ?? []);
        } catch (e) {
            if (my !== gen) return;
            console.error(e);
            moreError = problemMessage(e, $_("audit.loadError", {locale: $lang}));
        }
        loadingMore = false;
    }

    // usernames for the actors / users on screen (best effort: a failed lookup keeps the short id)
    async function lookupNames(list: AdminAuditEventRes[]) {
        const ids = new Set<string>();
        for (const e of list) {
            if (e.actorKind !== "system" && e.actorKind !== "tin") ids.add(e.actorId);
            if (e.userId) ids.add(e.userId);
        }
        const todo = [...ids].filter(id => !(id in names) && !requested.has(id));
        todo.forEach(id => requested.add(id));
        for (let i = 0; i < todo.length; i += 10) await Promise.all(todo.slice(i, i + 10).map(async id => {
            const n = await toResult(() => $api.vUserDetail2(id, "1"), "").match({
                ok: (u: UserRes) => u.principal?.username ?? null,
                err: () => null as string | null,
            });
            names = {...names, [id]: n};
        }));
    }

    async function loadStaff() {
        await toResult(() => $api.vRolesList("1"), "").match({
            ok: (r: RoleMemberRes[]) => {
                staff = r;
                const seed: Record<string, string | null> = {};
                for (const m of r) if (m.username && !(m.userId in names)) seed[m.userId] = m.username;
                names = {...seed, ...names};
            },
            err: () => {
            },
        });
    }

    // ---- filters ↔ URL ----
    function apply() {
        const qs = filtersToSearch(filters);
        goto(qs ? `?${qs}` : $page.url.pathname, {replaceState: true, keepFocus: true, noScroll: true});
        reload();
    }

    function clear() {
        filters = {...EMPTY_FILTERS};
        apply();
    }

    function setId(key: "withdrawalId" | "walletId", e: Event) {
        filters = {...filters, [key]: (e.currentTarget as HTMLInputElement).value.trim()};
        apply();
    }

    $: staffOptions = (() => {
        const opts = staff.map(m => ({id: m.userId, label: m.username ? `@${m.username}` : shortId(m.userId)}));
        if (filters.actorId && !opts.some(o => o.id === filters.actorId))
            opts.unshift({id: filters.actorId, label: names[filters.actorId] ? `@${names[filters.actorId]}` : shortId(filters.actorId)});
        return opts;
    })();

    let mounted = false;
    onMount(() => {
        mounted = true;
        loadStaff();
    });
    // The root layout detects the browser zone after mount. In particular, do
    // not send an unbounded first query when a new visitor has no tz cookie.
    $: if (mounted && $viewerTz) reload();

    // a link to /audit?... while already here (menu item, another deep link) follows the URL. Only the URL
    // is a dependency: our own filter edits update `filters` first, then the URL, and then match.
    function syncFromUrl(_search: string) {
        if (!mounted) return;
        const fromUrl = filtersFromSearch($page.url.searchParams);
        if (filtersToSearch(fromUrl) === filtersToSearch(filters)) return;
        filters = fromUrl;
        reload();
    }
    $: syncFromUrl($page.url.search);

    const field = "flex h-10 w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
</script>

<div class="flex flex-col">
    <div class="border-b bg-muted">
        <div class="flex justify-center sm:justify-between gap-4 flex-wrap py-8 items-center text-foreground max-w-[1200px] w-11/12 mx-auto">
            <div class="text-3xl lg:text-4xl">{$_("audit.title", {locale: $lang})}</div>
        </div>
    </div>

    <div class="max-w-[1200px] w-11/12 mx-auto py-6 flex flex-col gap-4 min-w-0">
        <p class="text-sm text-muted-foreground">{$_("audit.intro", {locale: $lang})}</p>

        <div class="rounded-lg border p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="audit-filters">
            <div class="flex flex-col gap-1 min-w-0">
                <Label for="audit-group">{$_("audit.filter.group", {locale: $lang})}</Label>
                <select id="audit-group" class={field} bind:value={filters.group} on:change={apply}>
                    <option value="">{$_("audit.filter.allActions", {locale: $lang})}</option>
                    {#each GROUPS as g}
                        <option value={g}>{$_(groupLabelKey(g), {locale: $lang})}</option>
                    {/each}
                </select>
            </div>
            <div class="flex flex-col gap-1 min-w-0">
                <Label for="audit-actor">{$_("audit.filter.admin", {locale: $lang})}</Label>
                <select id="audit-actor" class={field} bind:value={filters.actorId} on:change={apply}>
                    <option value="">{$_("audit.filter.anyone", {locale: $lang})}</option>
                    {#each staffOptions as o (o.id)}
                        <option value={o.id}>{o.label}</option>
                    {/each}
                </select>
            </div>
            <div class="grid grid-cols-2 gap-3 min-w-0">
                <div class="flex flex-col gap-1 min-w-0">
                    <Label for="audit-from">{$_("audit.filter.from", {locale: $lang})}</Label>
                    <input id="audit-from" type="date" class={field} bind:value={filters.from} on:change={apply}/>
                </div>
                <div class="flex flex-col gap-1 min-w-0">
                    <Label for="audit-to">{$_("audit.filter.to", {locale: $lang})}</Label>
                    <input id="audit-to" type="date" class={field} bind:value={filters.to} on:change={apply}/>
                </div>
            </div>
            <div class="flex flex-col gap-1 min-w-0">
                <Label for="audit-withdrawal">{$_("audit.filter.withdrawalId", {locale: $lang})}</Label>
                <input id="audit-withdrawal" class="{field} font-mono" value={filters.withdrawalId}
                       placeholder="00000000-0000-…" on:change={e => setId("withdrawalId", e)}/>
            </div>
            <div class="flex flex-col gap-1 min-w-0">
                <Label for="audit-wallet">{$_("audit.filter.walletId", {locale: $lang})}</Label>
                <input id="audit-wallet" class="{field} font-mono" value={filters.walletId}
                       placeholder="00000000-0000-…" on:change={e => setId("walletId", e)}/>
            </div>
            <div class="flex items-end gap-2 sm:col-span-2 lg:col-span-1">
                {#if hasFilters(filters)}
                    <Button variant="outline" on:click={clear}>{$_("audit.filter.clear", {locale: $lang})}</Button>
                {/if}
                <span class="text-xs text-muted-foreground">{$_("audit.filter.viewerHint", {locale: $lang})}</span>
            </div>
        </div>

        {#if filterError}
            <p class="text-sm text-destructive" data-testid="audit-filter-error">{filterError}</p>
        {:else if loading}
            <Loader/>
        {:else if error}
            <div class="flex flex-wrap items-center gap-3" data-testid="audit-error">
                <p class="text-sm text-destructive break-words min-w-0">{error}</p>
                <Button variant="outline" size="sm" on:click={reload}>{$_("audit.reload", {locale: $lang})}</Button>
            </div>
        {:else if events.length === 0}
            <p class="text-sm text-muted-foreground" data-testid="audit-empty">
                {hasFilters(filters) ? $_("audit.emptyFiltered", {locale: $lang}) : $_("audit.empty", {locale: $lang})}
            </p>
        {:else}
            <div class="grid gap-3" data-testid="audit-list">
                {#each events as e (e.id)}
                    <AuditEvent event={e} {names}/>
                {/each}
            </div>
            <div class="flex flex-col items-center gap-2 pt-2">
                {#if moreError}
                    <p class="text-sm text-destructive break-words">{moreError}</p>
                {/if}
                {#if cursor != null}
                    <Button variant="outline" disabled={loadingMore} on:click={loadMore}>
                        {loadingMore ? $_("audit.loading", {locale: $lang}) : $_("audit.loadMore", {locale: $lang})}
                    </Button>
                {:else}
                    <p class="text-xs text-muted-foreground">{$_("audit.end", {locale: $lang})}</p>
                {/if}
            </div>
        {/if}
    </div>
</div>
