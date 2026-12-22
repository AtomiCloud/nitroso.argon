<script lang="ts">
    import {onMount, onDestroy} from "svelte";
    import {ArrowRight, Wallet2} from "lucide-svelte";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    import {api} from "../../../../store";
    import {serviceStatus} from "$lib/api/service-status";
    import {loadDepositFailure, unknownFailure} from "$lib/api/deposit-failure";
    import mascot from "$lib/assets/wallet-mascot-160.png";

    export let paymentId = '';
    export let walletId = '';
    let failure = unknownFailure;
    $: verified = failure.reason !== 'Unknown' && failure.nothingCharged;
    $: displayReason = verified ? failure.reason : 'Unknown';
    let mounted = false;
    let lastId: string | null = null;
    let controller: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    onMount(() => { mounted = true; });
    onDestroy(() => { controller?.abort(); clearTimeout(timer); });
    $: if (mounted && paymentId !== lastId) void lookup(paymentId);
    async function lookup(id: string) {
        lastId = id;
        controller?.abort();
        clearTimeout(timer);
        failure = unknownFailure;
        const request = new AbortController();
        controller = request;
        timer = setTimeout(() => request.abort(), 4000);
        const result = await loadDepositFailure($api, id, request.signal);
        if (controller === request && !request.signal.aborted) failure = result;
        if (controller === request) clearTimeout(timer);
    }
</script>

<div class="mx-auto w-full max-w-lg px-4 py-8 md:py-12" data-testid="deposit-failure">
    <section class="relative overflow-hidden rounded-3xl bg-[#0f172a] p-6 text-white shadow-sm dark:border dark:border-white/10">
        <div class="pointer-events-none absolute -right-8 -top-10 h-36 w-36 rounded-full bg-[#f5b324]" aria-hidden="true"></div>
        <img src={mascot} alt="" width="80" height="80" class="pointer-events-none absolute right-2 top-2 h-20 w-20"/>
        <p class="relative pr-20 text-sm font-medium text-white/75">{$_('wallets.detail.title', { locale: $lang })}</p>
        <h1 class="relative mt-14 max-w-[15rem] text-3xl font-semibold leading-tight tracking-tight">{$_(verified ? 'wallets.deposit.failed.title' : 'wallets.deposit.failed.unconfirmedTitle', { locale: $lang })}</h1>
        <div class="relative mt-6 border-t border-white/15 pt-5" aria-live="polite" aria-atomic="true">
            <p class="text-base leading-relaxed text-white/90" data-testid="failure-reason">{$_(`wallets.deposit.failed.reasons.${displayReason}`, { locale: $lang })}</p>
            {#if verified}
                <p class="mt-3 text-sm font-medium text-[#f5b324]" data-testid="nothing-charged">{$_('wallets.deposit.failed.nothingCharged', { locale: $lang })}</p>
            {/if}
        </div>
    </section>
    <div class="px-1 pt-6">
        <h2 class="text-base font-semibold">{$_('wallets.deposit.failed.nextTitle', { locale: $lang })}</h2>
        <p class="mt-2 text-sm leading-relaxed text-muted-foreground" data-testid="failure-next">{$_(`wallets.deposit.failed.next.${displayReason}`, { locale: $lang })}</p>
    </div>
    <div class="mt-7 grid gap-3">
        {#if verified && $serviceStatus.depositsEnabled}
        <a href="/wallets/deposit" class="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-[#f5b324] px-4 py-3 text-center font-semibold text-[#0f172a] hover:bg-[#e8a71d] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f5b324]">
            {$_('wallets.deposit.failed.tryAgain', { locale: $lang })}<ArrowRight class="h-4 w-4 shrink-0" aria-hidden="true"/>
        </a>
        {/if}
        <a href={walletId ? `/wallets/${encodeURIComponent(walletId)}` : '/'}
           class={verified
             ? 'inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-border px-4 py-3 text-center font-medium hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f5b324]'
             : 'inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-[#f5b324] px-4 py-3 text-center font-semibold text-[#0f172a] hover:bg-[#e8a71d] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f5b324]'}>
            <Wallet2 class="h-4 w-4 shrink-0" aria-hidden="true"/>{$_(verified ? 'wallets.deposit.failed.backToWallet' : 'wallets.deposit.failed.checkWallet', { locale: $lang })}
        </a>
    </div>
</div>
