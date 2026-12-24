<script lang="ts">
    import {Clock} from "lucide-svelte";
    // @ts-ignore
    import * as Alert from "$lib/components/ui/alert";
    import {_} from "svelte-i18n";
    import {lang} from "$lib/i18n";

    // Customer-only, calm: the booking is being checked with KTMB. No action, no error.
</script>

<div class="w-full" data-testid="ktmb-review-notice">
    <Alert.Root class="border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950">
        <Clock class="h-4 w-4"/>
        <Alert.Title>{$_('bookingActions.ktmbCancel.customerTitle', {locale: $lang})}</Alert.Title>
        <Alert.Description>{$_('bookingActions.ktmbCancel.customerBody', {locale: $lang})}</Alert.Description>
    </Alert.Root>
</div>
