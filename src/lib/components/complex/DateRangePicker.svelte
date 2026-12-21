<script lang="ts">
    import type {DateRange} from "bits-ui";
    import {getLocalTimeZone} from "@internationalized/date";
    import {cn} from "$lib/utils";
    import {Button} from "$lib/components/ui/button";
    import {RangeCalendar} from "$lib/components/ui/range-calendar";
    // @ts-ignore
    import * as Popover from "$lib/components/ui/popover";
    import {CalendarIcon} from "lucide-svelte";
    import {lang, formatCalendarDate} from "$lib/i18n";

    export let value: DateRange;
    export let onValueChange: (d: DateRange) => void;
    export let numberOfMonths: number;

    export let placeholder: string;
    export let zoneNote: string | undefined = undefined;
    export let id: string | undefined = undefined;

</script>

<div class="w-full min-w-0">
    {#if zoneNote}<span id={id ? `${id}-zone` : undefined} class="sr-only">{zoneNote}</span>{/if}
    <Popover.Root openFocus>
        <Popover.Trigger {id} asChild let:builder>
            <Button
                    aria-describedby={zoneNote && id ? `${id}-zone` : undefined}
                    variant="outline"
                    class={cn(
          "h-11 w-full min-w-0 justify-start px-3 text-left font-normal",
          !value && "text-muted-foreground"
        )}
                    builders={[builder]}
            >
                <CalendarIcon class="mr-2 h-4 w-4 shrink-0"/>
                <span class="truncate">
                {#if value && value.start}
                    {#if value.end}
                        {formatCalendarDate(value.start.toDate(getLocalTimeZone()), $lang, {day: "numeric", month: "short", year: "2-digit"})} - {formatCalendarDate(
                        value.end.toDate(getLocalTimeZone()), $lang, {day: "numeric", month: "short", year: "2-digit"}
                    )}
                    {:else}
                        {formatCalendarDate(value.start.toDate(getLocalTimeZone()), $lang, {day: "numeric", month: "short", year: "2-digit"})}
                    {/if}
                {:else}
                    {placeholder}
                {/if}
                {#if zoneNote && value?.start} (SGT){/if}
                </span>
            </Button>
        </Popover.Trigger>
        <Popover.Content class="w-auto p-0" align="start">
            <RangeCalendar
                    placeholder={value?.start}
                    bind:value
                    initialFocus
                    {onValueChange}
                    {numberOfMonths}
            />
        </Popover.Content>
    </Popover.Root>
</div>
