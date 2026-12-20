<script lang="ts">
    import {viewerTz} from './viewer-store';
    export let value: string | number | Date | null | undefined = undefined;
    $: parsed = value == null ? null : new Date(value);
    $: datetime = parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString() : undefined;
</script>

<!-- Reserve the text's space until the browser knows its zone on a first visit. -->
<time {datetime} style:visibility={$viewerTz ? 'visible' : 'hidden'}><slot/></time>
