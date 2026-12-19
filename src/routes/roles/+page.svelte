<script lang="ts">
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
    import {lastOwnerRefused} from "./roles";
    import type {RoleGrantRes, RoleMemberRes, UserRes} from "$lib/api/core/data-contracts";
    import {Button} from "$lib/components/ui/button";
    import {Badge} from "$lib/components/ui/badge";
    import {Input} from "$lib/components/ui/input";
    import {Label} from "$lib/components/ui/label";
    import Loader from "$lib/components/complex/loader.svelte";
    import {toast} from "svelte-sonner";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    import {formatDateTime} from "$lib/i18n/format";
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

    // ---- grant ----
    let grantOpen = false;
    let username = "";
    let role: "admin" | "owner" = "admin";
    let reason = "";
    let submitting = false;

    function openGrant() {
        username = "";
        role = "admin";
        reason = "";
        grantOpen = true;
    }

    async function grant() {
        const name = username.trim().replace(/^@/, "");
        if (name === "") return;
        submitting = true;
        const user = await toResult(() => $api.vUserUsernameDetail(name, "1"),
            $_("roles.grant.userNotFound", {locale: $lang})).match({
            ok: (u: UserRes) => u,
            err: (): UserRes | null => null,
        });
        const userId = user?.principal?.id;
        if (userId == null) {
            toast.error($_("roles.grant.userNotFound", {locale: $lang, values: {username: name}}));
            submitting = false;
            return;
        }
        await toResult(() => $api.vRolesGrantsCreate("1", {userId, role, reason: reason.trim() || null}),
            $_("roles.grant.error", {locale: $lang})).match({
            ok: () => {
                toast.success($_("roles.grant.success", {locale: $lang, values: {username: name, role}}));
                grantOpen = false;
                load();
            },
            err: (e) => {
                console.error(e);
                toast.error(problemMessage(e, $_("roles.grant.error", {locale: $lang})));
            },
        });
        submitting = false;
    }

    // ---- revoke ----
    let revokeOpen = false;
    let revokeTarget: {member: RoleMemberRes; grant: RoleGrantRes} | null = null;
    let revokeReason = "";
    let revokeError = "";

    function confirmRevoke(member: RoleMemberRes, g: RoleGrantRes) {
        revokeTarget = {member, grant: g};
        revokeReason = "";
        revokeError = "";
        revokeOpen = true;
    }

    async function revoke() {
        if (revokeTarget == null) return;
        const {member, grant: g} = revokeTarget;
        submitting = true;
        revokeError = "";
        await toResult(() => $api.vRolesGrantsDelete(member.userId, g.role, "1",
                revokeReason.trim() ? {reason: revokeReason.trim()} : undefined),
            $_("roles.revoke.error", {locale: $lang})).match({
            ok: () => {
                toast.success($_("roles.revoke.success", {locale: $lang, values: {name: label(member), role: g.role}}));
                revokeOpen = false;
                load();
            },
            err: (e) => {
                console.error(e);
                // the last-owner refusal stays in the dialog: it is the one
                // error the owner must act on (grant another owner first)
                revokeError = lastOwnerRefused(problemCode(e))
                    ? $_("roles.revoke.lastOwner", {locale: $lang})
                    : problemMessage(e, $_("roles.revoke.error", {locale: $lang}));
            },
        });
        submitting = false;
    }

    function label(m: RoleMemberRes): string {
        return m.username ? `@${m.username}` : m.userId;
    }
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
                                    <span class="text-xs text-muted-foreground break-all">{m.email ?? m.userId}</span>
                                </div>
                                <div class="flex gap-1">
                                    {#each m.effectiveRoles as r}
                                        <Badge variant={r === "owner" ? "default" : "secondary"}>{r}</Badge>
                                    {/each}
                                </div>
                            </div>
                        </Card.Header>
                        <Card.Content class="p-4 pt-0 flex flex-col gap-2 text-sm">
                            {#each m.grants as g (g.id)}
                                <div class="flex flex-wrap items-center justify-between gap-2 border rounded-md px-3 py-2">
                                    <div class="flex flex-col">
                                        <span>
                                            {$_("roles.grantLine", {locale: $lang, values: {role: g.role, by: g.grantedBy, at: formatDateTime(g.grantedAt, $lang)}})}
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
                                    <span>{$_("roles.descopeLine", {locale: $lang, values: {role: s.role, at: formatDateTime(s.lastSeenAt, $lang)}})}</span>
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
        <div class="flex flex-col gap-3">
            <div class="flex flex-col gap-1">
                <Label for="role-username">{$_("roles.grant.username", {locale: $lang})}</Label>
                <Input id="role-username" placeholder="@username" bind:value={username}/>
            </div>
            <div class="flex flex-col gap-1">
                <Label>{$_("roles.grant.role", {locale: $lang})}</Label>
                <div class="flex gap-2">
                    <Button variant={role === "admin" ? "default" : "outline"} size="sm" on:click={() => (role = "admin")}>admin</Button>
                    <Button variant={role === "owner" ? "default" : "outline"} size="sm" on:click={() => (role = "owner")}>owner</Button>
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
            <Button variant="outline" on:click={() => (grantOpen = false)}>{$_("roles.cancel", {locale: $lang})}</Button>
            <Button disabled={submitting || username.trim() === ""} on:click={grant}>
                {$_("roles.grant.confirm", {locale: $lang, values: {role}})}
            </Button>
        </Dialog.Footer>
    </Dialog.Content>
</Dialog.Root>

<Dialog.Root bind:open={revokeOpen}>
    <Dialog.Content class="max-w-md">
        <Dialog.Header>
            <Dialog.Title>{$_("roles.revoke.title", {locale: $lang})}</Dialog.Title>
            <Dialog.Description>
                {#if revokeTarget}
                    {$_("roles.revoke.description", {locale: $lang, values: {name: label(revokeTarget.member), role: revokeTarget.grant.role}})}
                {/if}
            </Dialog.Description>
        </Dialog.Header>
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
