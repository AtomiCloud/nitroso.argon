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
    onMount(async () => {
        if (!id) return;
        const who = id;
        if (!names.has(who))
            names.set(
                who,
                Promise.resolve($api.vUserDetail2(who, "1"))
                    .then((r: {data?: {principal?: {username?: string | null}}}) => r?.data?.principal?.username ?? null)
                    .catch(() => null),
            );
        name = (await names.get(who)) ?? null;
    });
</script>{id ? (name ? `@${name}` : shortId(id)) : '-'}
