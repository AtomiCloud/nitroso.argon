<script lang="ts">
    import {viewerTz, reserveEventTime} from "$lib/time/viewer-store";
    import EventTime from "$lib/time/EventTime.svelte";
    // "Admins & owners" (owner decision !A174), OWNER only (server guard + every
    // zinc roles route is OnlyOwner). Lists every admin / owner zinc knows of:
    // zinc grants (revocable here) and roles seen on the Descope sign-in token
    // (read-only: those can only be removed in Descope). Grant admin / owner by
    // username; revoke with a confirm. zinc refuses removing the last owner.
    import {onMount} from "svelte";
    import {api} from "../../store";
    import {toResult} from "$lib/utility";
    import {problemMessage} from "$lib/problem-message";
    import {problemCode} from "$lib/roles/roles";
    import {roleErrorKey, roleNameKey} from "./roles";
    import {page} from "$app/stores";
    import type {RoleGrantRes, RoleMemberRes, UserRes} from "$lib/api/core/data-contracts";
    import {Button} from "$lib/components/ui/button";
    import {Badge} from "$lib/components/ui/badge";
    import {Input} from "$lib/components/ui/input";
    import {Label} from "$lib/components/ui/label";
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

    let members: RoleMemberRes[] = [];
    let loading = true;
    let failed = false;

    async function load() {
        loading = true;
        await toResult(() => $api.vRolesList("1"), $_("roles.loadError", {locale: $lang})).match({
            ok: (r: RoleMemberRes[]) => {
                members = r;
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

    // ---- grant: look up by username, CONFIRM the account (user id is the
    // identity; username / email are self-reported via the user sync), grant
    // by user id ----
    let grantOpen = false;
    let username = "";
    let role: "admin" | "owner" = "admin";
    let reason = "";
    let submitting = false;
    let resolved: {id: string; username: string; email?: string | null} | null = null;
    // bumped on every (re)open: a lookup answering after its dialog was closed is ignored
    let lookupGen = 0;

    function openGrant() {
        username = "";
        role = "admin";
        reason = "";
        resolved = null;
        lookupGen++;
        grantOpen = true;
    }

    async function lookup() {
        const name = username.trim().replace(/^@/, "");
        if (name === "") return;
        const gen = lookupGen;
        submitting = true;
        const found = await toResult(() => $api.vUserUsernameDetail(name, "1"),
            $_("roles.grant.lookupError", {locale: $lang})).match({
            ok: (u: UserRes) => ({user: u as UserRes | null, error: null as any}),
            err: (e) => ({user: null as UserRes | null, error: e as any}),
        });
        submitting = false;
        if (gen !== lookupGen) return;
        const id = found.user?.principal?.id;
        if (id != null) {
            resolved = {id, username: found.user?.principal?.username ?? name, email: found.user?.principal?.email};
        } else if (found.error == null || found.error?.status === 404) {
            // only a confirmed miss is "no such user"; anything else is retryable
            toast.error($_("roles.grant.userNotFound", {locale: $lang, values: {username: name}}));
        } else {
            console.error(found.error);
            toast.error(problemMessage(found.error, $_("roles.grant.lookupError", {locale: $lang})));
        }
    }

    async function grant() {
        if (resolved == null) return;
        const target = resolved;
        submitting = true;
        await toResult(() => $api.vRolesGrantsCreate("1", {userId: target.id, role, reason: reason.trim() || null}),
            $_("roles.grant.error", {locale: $lang})).match({
            ok: () => {
                toast.success($_("roles.grant.success", {locale: $lang, values: {username: target.username, role: roleName(role)}}));
                grantOpen = false;
                load();
            },
            err: (e) => {
                console.error(e);
                toast.error(roleError(e, $_("roles.grant.error", {locale: $lang})));
            },
        });
        submitting = false;
    }
    // ---- revoke ----
    let revokeOpen = false;
    let revokeTarget: {member: RoleMemberRes; grant: RoleGrantRes} | null = null;
    let revokeReason = "";
    let revokeError = "";
    // bumped per dialog: a revoke answering after its dialog was replaced only refreshes the list
    let revokeGen = 0;

    function confirmRevoke(member: RoleMemberRes, g: RoleGrantRes) {
        revokeTarget = {member, grant: g};
        revokeReason = "";
        revokeError = "";
        revokeGen++;
        revokeOpen = true;
    }

    async function revoke() {
        if (revokeTarget == null) return;
        const {member, grant: g} = revokeTarget;
        const gen = revokeGen;
        submitting = true;
        revokeError = "";
        await toResult(() => $api.vRolesGrantsDelete(member.userId, g.role, "1",
                revokeReason.trim() ? {reason: revokeReason.trim()} : undefined),
            $_("roles.revoke.error", {locale: $lang})).match({
            ok: () => {
                toast.success($_("roles.revoke.success", {locale: $lang, values: {name: label(member), role: roleName(g.role)}}));
                if (gen === revokeGen) revokeOpen = false;
                load();
            },
            err: (e) => {
                console.error(e);
                if (gen !== revokeGen) return;
                // the last-owner refusal stays in the dialog: it is the one
                // error the owner must act on (grant another owner first)
                revokeError = roleError(e, $_("roles.revoke.error", {locale: $lang}));
            },
        });
        submitting = false;
    }

    function label(m: RoleMemberRes): string {
        return m.username ? `@${m.username}` : m.userId;
    }

    function roleName(r: string): string {
        const key = roleNameKey(r);
        return key ? $_(key, {locale: $lang}) : r;
    }

    // zinc's expected refusals (role_*) are translated; anything else uses the
    // server message or the action's own fallback
    function roleError(e: any, fallback: string): string {
        const key = roleErrorKey(problemCode(e));
        return key ? $_(key, {locale: $lang}) : problemMessage(e, fallback);
    }

    // grantedBy is a user id: show the username when that person is listed here
    function who(id: string): string {
        const m = members.find(x => x.userId === id);
        return m ? label(m) : id;
    }

    const me: string | undefined = $page.data.user?.principal?.id;
</script>

<div class="flex flex-col">
    <div class="border-b bg-muted">
        <div class="flex justify-center sm:justify-between gap-4 flex-wrap py-8 items-center text-foreground max-w-[1200px] w-11/12 mx-auto">
            <div class="text-3xl lg:text-4xl">{$_("roles.title", {locale: $lang})}</div>
            <Button on:click={openGrant}>{$_("roles.grant.open", {locale: $lang})}</Button>
        </div>
    </div>

    <div class="max-w-[1200px] w-11/12 mx-auto py-6 flex flex-col gap-4">
        <Alert.Root>
            <Alert.Title>{$_("roles.explainTitle", {locale: $lang})}</Alert.Title>
            <Alert.Description>
                <ul class="list-disc pl-5 space-y-1 text-sm">
                    <li>{$_("roles.explain.admin", {locale: $lang})}</li>
                    <li>{$_("roles.explain.owner", {locale: $lang})}</li>
                    <li>{$_("roles.explain.descope", {locale: $lang})}</li>
                    <li>{$_("roles.explain.delay", {locale: $lang})}</li>
                </ul>
            </Alert.Description>
        </Alert.Root>

        {#if loading && members.length === 0}
            <Loader/>
        {:else if failed}
            <div class="flex items-center gap-3">
                <p class="text-sm text-destructive">{$_("roles.loadError", {locale: $lang})}</p>
                <Button variant="outline" size="sm" on:click={load}>{$_("roles.reload", {locale: $lang})}</Button>
            </div>
        {:else if members.length === 0}
            <p class="text-sm text-muted-foreground">{$_("roles.empty", {locale: $lang})}</p>
        {:else}
            <div class="grid gap-3">
                {#each members as m (m.userId)}
                    <Card.Root>
                        <Card.Header class="p-4 pb-2">
                            <div class="flex flex-wrap items-center justify-between gap-2">
                                <div class="flex flex-col">
                                    <a class="font-medium hover:underline" href="/users/{m.userId}">{label(m)}</a>
                                    <span class="text-xs text-muted-foreground break-all">{m.userId}</span>
                                    {#if m.email}
                                        <span class="text-xs text-muted-foreground break-all">{$_("roles.grant.emailUnverified", {locale: $lang})}: {m.email}</span>
                                    {/if}
                                </div>
                                <div class="flex gap-1">
                                    {#each m.effectiveRoles as r}
                                        <Badge variant={r === "owner" ? "default" : "secondary"}>{roleName(r)}</Badge>
                                    {/each}
                                </div>
                            </div>
                        </Card.Header>
                        <Card.Content class="p-4 pt-0 flex flex-col gap-2 text-sm">
                            {#each m.grants as g (g.id)}
                                <div class="flex flex-wrap items-center justify-between gap-2 border rounded-md px-3 py-2">
                                    <div class="flex flex-col">
                                        <span>
                                            <EventTime value={g.grantedAt} reserve={reserveEventTime($_("roles.grantLine", {locale: $lang, values: {role: roleName(g.role), by: who(g.grantedBy), at: formatEventDateTime(g.grantedAt, $lang, null)}}))}>{$_("roles.grantLine", {locale: $lang, values: {role: roleName(g.role), by: who(g.grantedBy), at: formatEventDateTime(g.grantedAt, $lang, $viewerTz)}})}</EventTime>
                                        </span>
                                        {#if g.reason}
                                            <span class="text-xs text-muted-foreground">{g.reason}</span>
                                        {/if}
                                    </div>
                                    <Button variant="outline" size="sm" on:click={() => confirmRevoke(m, g)}>
                                        {$_("roles.revoke.open", {locale: $lang})}
                                    </Button>
                                </div>
                            {/each}
                            {#each m.jwtRoles as s}
                                <div class="flex flex-wrap items-center justify-between gap-2 border border-dashed rounded-md px-3 py-2 text-muted-foreground">
                                    <span><EventTime value={s.lastSeenAt} reserve={reserveEventTime($_("roles.descopeLine", {locale: $lang, values: {role: roleName(s.role), at: formatEventDateTime(s.lastSeenAt, $lang, null)}}))}>{$_("roles.descopeLine", {locale: $lang, values: {role: roleName(s.role), at: formatEventDateTime(s.lastSeenAt, $lang, $viewerTz)}})}</EventTime></span>
                                    <span class="text-xs">{$_("roles.descopeOnly", {locale: $lang})}</span>
                                </div>
                            {/each}
                        </Card.Content>
                    </Card.Root>
                {/each}
            </div>
        {/if}
    </div>
</div>

<Dialog.Root bind:open={grantOpen}>
    <Dialog.Content class="max-w-md">
        <Dialog.Header>
            <Dialog.Title>{$_("roles.grant.title", {locale: $lang})}</Dialog.Title>
            <Dialog.Description>{$_("roles.grant.description", {locale: $lang})}</Dialog.Description>
        </Dialog.Header>
        {#if resolved == null}
            <div class="flex flex-col gap-1">
                <Label for="role-username">{$_("roles.grant.username", {locale: $lang})}</Label>
                <Input id="role-username" placeholder="@username" bind:value={username}/>
            </div>
            <Dialog.Footer>
                <Button variant="outline" on:click={() => (grantOpen = false)}>{$_("roles.cancel", {locale: $lang})}</Button>
                <Button disabled={submitting || username.trim() === ""} on:click={lookup}>
                    {$_("roles.grant.lookup", {locale: $lang})}
                </Button>
            </Dialog.Footer>
        {:else}
            <div class="flex flex-col gap-3">
                <div class="rounded-md border px-3 py-2 text-sm flex flex-col gap-1">
                    <span class="text-xs text-muted-foreground">{$_("roles.grant.found", {locale: $lang})}</span>
                    <span class="font-medium">@{resolved.username}</span>
                    <span class="text-xs break-all">{$_("roles.grant.userId", {locale: $lang})}: {resolved.id}</span>
                    {#if resolved.email}
                        <span class="text-xs text-muted-foreground break-all">{$_("roles.grant.emailUnverified", {locale: $lang})}: {resolved.email}</span>
                    {/if}
                </div>
                <div class="flex flex-col gap-1">
                    <Label>{$_("roles.grant.role", {locale: $lang})}</Label>
                    <div class="flex gap-2">
                        <Button variant={role === "admin" ? "default" : "outline"} size="sm" on:click={() => (role = "admin")}>{roleName("admin")}</Button>
                        <Button variant={role === "owner" ? "default" : "outline"} size="sm" on:click={() => (role = "owner")}>{roleName("owner")}</Button>
                    </div>
                    {#if role === "owner"}
                        <p class="text-xs text-destructive">{$_("roles.grant.ownerWarning", {locale: $lang})}</p>
                    {/if}
                </div>
                <div class="flex flex-col gap-1">
                    <Label for="role-reason">{$_("roles.reason", {locale: $lang})}</Label>
                    <Input id="role-reason" bind:value={reason} maxlength={1024}/>
                </div>
            </div>
            <Dialog.Footer>
                <Button variant="outline" disabled={submitting} on:click={() => (resolved = null)}>{$_("roles.grant.back", {locale: $lang})}</Button>
                <Button disabled={submitting} on:click={grant}>
                    {$_("roles.grant.confirm", {locale: $lang, values: {role: roleName(role)}})}
                </Button>
            </Dialog.Footer>
        {/if}
    </Dialog.Content>
</Dialog.Root>

<Dialog.Root bind:open={revokeOpen}>
    <Dialog.Content class="max-w-md">
        <Dialog.Header>
            <Dialog.Title>{$_("roles.revoke.title", {locale: $lang})}</Dialog.Title>
            <Dialog.Description>
                {#if revokeTarget}
                    {$_("roles.revoke.description", {locale: $lang, values: {name: label(revokeTarget.member), role: roleName(revokeTarget.grant.role)}})}
                {/if}
            </Dialog.Description>
        </Dialog.Header>
        {#if revokeTarget && revokeTarget.member.userId === me}
            <Alert.Root variant="destructive">
                <Alert.Description>{$_("roles.revoke.self", {locale: $lang})}</Alert.Description>
            </Alert.Root>
        {/if}
        <div class="flex flex-col gap-1">
            <Label for="revoke-reason">{$_("roles.reason", {locale: $lang})}</Label>
            <Input id="revoke-reason" bind:value={revokeReason} maxlength={1024}/>
        </div>
        {#if revokeError}
            <Alert.Root variant="destructive">
                <Alert.Description>{revokeError}</Alert.Description>
            </Alert.Root>
        {/if}
        <Dialog.Footer>
            <Button variant="outline" on:click={() => (revokeOpen = false)}>{$_("roles.cancel", {locale: $lang})}</Button>
            <Button variant="destructive" disabled={submitting} on:click={revoke}>
                {$_("roles.revoke.confirm", {locale: $lang})}
            </Button>
        </Dialog.Footer>
    </Dialog.Content>
</Dialog.Root>
