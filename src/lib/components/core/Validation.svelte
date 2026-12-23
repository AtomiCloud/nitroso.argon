<script lang="ts">
    import type {ZodIssue} from "zod";

    export let errors: ZodIssue[] | undefined = undefined;

    export let classNames: string ="";

    export let taints: Record<string,boolean>;

    export let path: string;

    // optional id on the error line, so an input can point aria-describedby at it
    export let errorId: string | undefined = undefined;

    $: error = errors?.find(e => e.path.join(".") === path);
    $: show = error != null && taints[path] === true;
</script>


<div class="flex flex-col gap-1.5 {classNames}">
    <slot/>
    <!-- the line keeps its height (no jump when an error appears) but holds NO text until there is an error to show -->
    <div id={errorId} class="min-h-5 text-sm text-destructive" data-testid="validation-message">
        {#if show}{error?.message ?? ""}{/if}
    </div>
</div>
