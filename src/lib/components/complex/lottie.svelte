<script lang="ts">

    import {onMount} from "svelte";
    import type {LottiePlayer} from "lottie-web";

    export let lottieJson: unknown;
    export let loop: boolean;
    export let autoplay: boolean;

    export let speed: number;
    let container: HTMLElement;

    onMount(async () => {
        // Decoration only: a file that is gone (an older tab after a release)
        // leaves the picture out and must not disturb the page around it.
        const Lottie = (await import("lottie-web").catch(() => null)) as unknown as LottiePlayer | null;
        if (Lottie == null) return;
        Lottie.loadAnimation({
            container: container,
            animationData: lottieJson,
            loop,
            autoplay,
        }).setSpeed(speed);

    });

</script>

<div class="lottie-container" bind:this={container}>

</div>

<style>
    .lottie-container {
        width: 100%;
        height: 100%;
    }
</style>
