<script lang="ts">
    import {createWaitingClock} from "./waiting-clock";
    import type {WithdrawalRes} from "$lib/api/core/data-contracts";
    import {createWaitingObserver} from "./waiting";
    import WaitingStatus from "./WaitingStatus.svelte";

    export let withdrawal: Pick<WithdrawalRes, 'principal'> & Partial<Pick<WithdrawalRes, 'legs' | 'refunds'>>;
    export let admin = false;
    export let summary = false;
    export let prompt = true;
    const clock = createWaitingClock();
    const now = clock.now;
    $: clock.active(['Processing', 'RequireManualIntervention'].includes(withdrawal.principal.status.status ?? ''));
    const observe = createWaitingObserver(clock.observations);
    $: waits = observe(withdrawal, $now);
    // A summary has one message per rail. Per-refund dates live on each leg.
    $: shown = summary ? [...new Set(waits.map(w => w.rail))].map(rail => waits.find(w => w.rail === rail && w.overdue) ?? waits.find(w => w.rail === rail)!) : waits;
</script>

{#each shown as wait (wait.id)}
    <WaitingStatus {wait} {admin} dates={!summary} {prompt}/>
{/each}
