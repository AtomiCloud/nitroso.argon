<script lang="ts">
    /**
     * Staff-only wallet tools in the wallet-home style: who the wallet belongs to (user id small and
     * copyable) and the three admin money actions as small secondary buttons. Collapsed on one's own
     * wallet (the header above already shows the balance and Top up / Withdraw), open on someone else's.
     * Never offers Top up / Deposit: an admin's Deposit would top up the ADMIN's own wallet.
     */
    import type {UserPrincipalRes} from "$lib/api/core/data-contracts";
    import AdminIn from "./AdminIn.svelte";
    import AdminOut from "./AdminOut.svelte";
    import Promo from "./Promo.svelte";
    import {ChevronDown, Copy, Check, Wrench} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    import {toast} from "svelte-sonner";
    import {onDestroy} from "svelte";

    export let user: UserPrincipalRes;
    /** start open (someone else's wallet) or collapsed (one's own) */
    export let open = false;

    const small =
        "inline-flex min-h-10 w-full items-center justify-center rounded-2xl border border-input bg-background px-3 text-sm font-medium text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-auto";

    let copied = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function copyId() {
        try {
            await navigator.clipboard.writeText(user.id ?? "");
            copied = true;
            clearTimeout(timer);
            timer = setTimeout(() => (copied = false), 1500);
        } catch {
            copied = false;
            toast.error($_('wallets.adminTools.copyFailed', { locale: $lang }));
        }
    }
    onDestroy(() => clearTimeout(timer));
</script>

<details class="group rounded-3xl border border-border bg-card text-card-foreground shadow-sm" bind:open data-testid="admin-wallet-tools">
    <summary class="flex min-h-14 cursor-pointer list-none items-center gap-3 px-5 py-3 [&::-webkit-details-marker]:hidden">
        <Wrench class="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true"/>
        <span class="text-sm font-semibold">{$_('wallets.adminTools.title', { locale: $lang })}</span>
        <span class="ml-auto truncate text-sm text-muted-foreground">{user.username}</span>
        <ChevronDown class="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true"/>
    </summary>
    <div class="flex flex-col gap-4 border-t border-border px-5 pb-5 pt-4 lg:flex-row lg:items-center lg:justify-between">
        <div class="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
            <span class="shrink-0">{$_('wallets.adminTools.userId', { locale: $lang })}</span>
            <code class="min-w-0 truncate font-mono" data-testid="admin-wallet-user-id">{user.id}</code>
            <button type="button"
                    class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={$_(copied ? 'wallets.adminTools.copied' : 'wallets.adminTools.copy', { locale: $lang })}
                    data-testid="admin-wallet-copy-id"
                    on:click={copyId}>
                {#if copied}
                    <Check class="h-4 w-4" aria-hidden="true"/>
                {:else}
                    <Copy class="h-4 w-4" aria-hidden="true"/>
                {/if}
            </button>
            <span class="sr-only" aria-live="polite">{copied ? $_('wallets.adminTools.copied', { locale: $lang }) : ''}</span>
        </div>
        <div class="flex flex-col gap-2 sm:flex-row sm:flex-wrap lg:shrink-0 lg:justify-end">
            <AdminIn {user} triggerClass={small}/>
            <AdminOut {user} triggerClass={small}/>
            <Promo {user} triggerClass={small}/>
        </div>
    </div>
</details>
