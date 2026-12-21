<script lang="ts">
    import FilterBar from "./FilterBar.svelte";
    export let withAction = true;
</script>

<FilterBar data-testid="filters">
    <input slot="search" aria-label="Search" value="existing search"/>
    <select aria-label="Status"><option value="pending" selected>Pending</option></select>
    <svelte:fragment slot="actions">{#if withAction}<button type="button">Create</button>{/if}</svelte:fragment>
    <span slot="helper">Dates use Singapore time.</span>
</FilterBar>
