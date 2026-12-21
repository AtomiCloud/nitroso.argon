<!-- Search stays above the controls. Actions follow filters in DOM order,
     and sit at the right edge on desktop. Popover portals are unaffected. -->
<div class="filter-bar" {...$$restProps}>
    {#if $$slots.search}<div class="search"><slot name="search"/></div>{/if}
    <div class="row">
        {#if $$slots.default}<div class="fields"><slot/></div>{/if}
        {#if $$slots.actions}<div class="actions"><slot name="actions"/></div>{/if}
    </div>
    {#if $$slots.helper}<div class="helper text-xs text-muted-foreground"><slot name="helper"/></div>{/if}
</div>

<style>
    .filter-bar, .search, .row, .fields, .actions { min-width: 0; width: 100%; }
    .filter-bar, .row, .fields, .actions { display: flex; flex-direction: column; gap: 1rem; }
    .fields > :global(*), .actions > :global(*) { min-width: 0; width: 100%; max-width: none; }
    .search :global(input),
    .fields > :global(button), .fields > :global(input), .fields > :global(select),
    .fields > :global([role="group"]), .actions > :global(button),
    .fields > :global(div > :is(button, input, select)), .actions > :global(div > button) { height: 2.75rem; }
    .helper:empty, .fields:empty, .actions:empty { display: none; }
    .fields :global([data-select-value]) { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; }
    .fields :global(svg), .actions :global(svg) { flex-shrink: 0; }
    @media (min-width: 1024px) {
        .row, .fields, .actions { flex-direction: row; align-items: flex-start; }
        .fields { flex: 1; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); }
        .fields > :global([data-filter-wide]) { grid-column: span 2; }
        .actions { width: auto; flex-shrink: 0; margin-left: auto; }
        .actions > :global(*) { width: auto; }
    }
</style>
