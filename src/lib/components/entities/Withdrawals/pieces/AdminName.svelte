<script context="module" lang="ts">
    // one lookup per admin id for the whole page (a failed one keeps the short id)
    const names = new Map<string, Promise<string | null>>();
</script>

<script lang="ts">
    /** "@username" of an admin id, best effort: the short id stays when the lookup fails. */
    import {onMount} from "svelte";
    import {api} from "../../../../../store";
    import {shortId} from "../../../../../routes/audit/audit";

    export let id: string | null;

    let name: string | null = null;
    let mounted = false;
    onMount(() => {
        mounted = true;
    });
    // a live refresh may hand the part to another admin: look the NEW holder up (the old name must not stay)
    $: if (mounted) void lookup(id);
    async function lookup(who: string | null) {
        name = null;
        if (!who) return;
        if (!names.has(who))
            names.set(
                who,
                Promise.resolve($api.vUserDetail2(who, "1"))
                    .then((r: {data?: {principal?: {username?: string | null}}}) => r?.data?.principal?.username ?? null)
                    .catch(() => null),
            );
        const found = (await names.get(who)) ?? null;
        if (id === who) name = found;
    }
</script>{id ? (name ? `@${name}` : shortId(id)) : '-'}
