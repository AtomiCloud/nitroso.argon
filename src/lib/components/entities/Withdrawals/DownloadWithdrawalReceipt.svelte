<script lang="ts">
    import {Button} from "$lib/components/ui/button";
    import {Download, Loader2} from "lucide-svelte";
    import {toast} from "svelte-sonner";
    import {page} from "$app/stores";
    import {signIn} from "@auth/sveltekit/client";
    import {expired} from "$lib/utility";
    import {config} from "../../../../config/shared";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";
    import {triggerBlobDownload} from "./withdrawal-export";
    import {requestWithdrawalReceipt} from "./withdrawal-receipt";

    /**
     * "Download receipt (PDF)": the receipt of the WHOLE withdrawal (every card refund with its ARN, every PayNow
     * payout, anything that went back to the wallet). zinc renders it on demand for the owner or staff; the route
     * returns a PDF, so it is fetched by hand with the app's bearer (the generated client is JSON only), the same
     * way as the CSV export.
     */
    export let withdrawalId: string;
    /** the big full-page button of the customer status page */
    export let large = false;

    let busy = false;

    async function download() {
        if (busy) return;
        busy = true;
        try {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const session: any = $page.data.session;
            if (session?.access_token == null || expired(session.access_token, new Date())) {
                await signIn("descope");
                return;
            }
            const result = await requestWithdrawalReceipt({
                baseUrl: `${config.api.scheme}://${config.api.domain}`,
                withdrawalId,
                accessToken: session.access_token,
                messages: {
                    unavailable: $_('withdrawals.receipt.unavailable', {locale: $lang}),
                    notFinal: $_('withdrawals.receipt.notFinal', {locale: $lang}),
                    failed: $_('withdrawals.receipt.failed', {locale: $lang}),
                },
                fetch,
                download: (blob, name) =>
                    triggerBlobDownload(blob, name, {
                        createObjectURL: URL.createObjectURL,
                        revokeObjectURL: URL.revokeObjectURL,
                        createAnchor: () => document.createElement("a"),
                        append: (anchor) => document.body.append(anchor),
                        defer: (callback, delayMs) => setTimeout(callback, delayMs),
                    }),
            });
            if (result.ok === false) {
                if (result.reauth === true) await signIn("descope");
                else toast.error(result.message);
            }
        } catch (e) {
            console.error(e);
            toast.error($_('withdrawals.receipt.failed', {locale: $lang}));
        } finally {
            busy = false;
        }
    }
</script>

<Button variant="outline" on:click={download} disabled={busy} data-testid="withdrawal-receipt-download"
        class={large ? 'h-14 w-full gap-2 rounded-2xl text-base font-semibold' : 'w-full gap-2 lg:max-w-64'}>
    {#if busy}
        <Loader2 class="h-5 w-5 animate-spin motion-reduce:animate-none" aria-hidden="true"/>
    {:else}
        <Download class="h-5 w-5" aria-hidden="true"/>
    {/if}
    {$_('withdrawals.payout.downloadReceipt', {locale: $lang})}
</Button>
