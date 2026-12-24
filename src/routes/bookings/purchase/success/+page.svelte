<script lang="ts">
    import {page} from "$app/stores";
    import Lottie from "$lib/components/complex/lottie.svelte";
    import {animations} from "$lib/design";
    import {ShoppingBasket, LucideTicket} from "lucide-svelte";
    import {Button} from "$lib/components/ui/button";
    import {_} from "svelte-i18n";
    import {lang, formatMoney} from "$lib/i18n";
    import {lastPurchase} from "$lib/components/entities/Bookings/last-purchase";


    let date = $page.url.searchParams.get("date");
    let direction = $page.url.searchParams.get("direction");
    let time = $page.url.searchParams.get("time");
    $: userId = $lastPurchase?.userId ?? $page.data.user?.principal?.id ?? "";



</script>

    <div class="flex flex-col h-full items-center justify-between w-11/12 h-full max-w-[1200px] mx-auto my-4">
        <div class="text-4xl mt-12 md:mt-48">{$_('bookings.success.title', { locale: $lang })}</div>
        <div class="w-full max-w-[400px]">
            <Lottie autoplay={true} loop={false} speed={1} lottieJson={animations.success}/>

        </div>
        <div class="flex flex-col gap-2 items-center">
            <div class="text-xl text-center">{$_('bookings.success.message', { locale: $lang })}</div>
            {#if $lastPurchase}
                <div class="flex gap-4">
                    <div class="text-muted-foreground text-sm font-light">{$lastPurchase.name}</div>
                    <div class="text-muted-foreground text-sm font-light">{$lastPurchase.passport}</div>
                </div>
            {/if}

        </div>
        <div class="flex flex-col items-center gap-8 mb-24 md:mb-48">
            <div class="text-2xl font-light">
                {$_('bookings.success.balance', { locale: $lang, values: { amount: formatMoney($page.data.user?.wallet?.usable ?? 0, $lang) } })}
            </div>
            <div class="flex gap-4 justify-center flex-wrap items-center">
                <Button class="w-full md:w-64" href="/bookings/purchase?date={date}&time={time}&direction={direction}&userId={userId}">
                    <ShoppingBasket class="mr-2 h-4 w-4"/>
                    {$_('bookings.success.purchaseAnother', { locale: $lang })}
                </Button>
                <Button class="w-full md:w-64"  href="/bookings?userId={userId}">
                    <LucideTicket class="mr-2 h-4 w-4"/>
                    {$_('bookings.success.viewBookings', { locale: $lang })}
                </Button>
            </div>

        </div>


</div>
