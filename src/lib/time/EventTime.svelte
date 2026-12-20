<script lang="ts">
    import {viewerTz} from './viewer-store';
    export let value: string | number | Date | null | undefined = undefined;
    /** Stable sizing text, formatted with a null zone, including room for zone labels. */
    export let reserve: string;
    $: parsed = value == null ? null : new Date(value);
    $: datetime = parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString() : undefined;
</script>

<!-- Both cells share one grid area. The hidden reservation remains after mount,
     so gaining a zone label cannot wrap the row and move the content below it.
     data-event-time also lets the bootstrap/failsafe/noscript rules reveal SSR text. -->
<span class="event-time">
    <time data-event-time {datetime} style:visibility={$viewerTz ? 'visible' : 'hidden'}><slot/></time>
    <span class="reservation" aria-hidden="true">{reserve}</span>
</span>

<style>
    .event-time { display: inline-grid; max-width: 100%; vertical-align: top; }
    .event-time > * { grid-area: 1 / 1; min-width: 0; }
    .reservation { visibility: hidden; pointer-events: none; user-select: none; }
</style>
