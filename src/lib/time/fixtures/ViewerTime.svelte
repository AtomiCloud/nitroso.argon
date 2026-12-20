<script lang="ts">
    // SSR test fixture: the page store is request-scoped exactly as it is in SvelteKit.
    import {viewerTz, reserveEventTime} from '../viewer-store';
    import EventTime from '../EventTime.svelte';
    import {formatEventDateTime, formatClockTime} from '$lib/i18n/format';
    export let value: string;
</script>
<EventTime {value} reserve={reserveEventTime(formatEventDateTime(value, 'en', null))}>{formatEventDateTime(value, 'en', $viewerTz)}</EventTime>
<span data-train>{formatClockTime('13:00:00', 'en')}</span>
