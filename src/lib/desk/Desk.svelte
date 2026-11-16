<script lang="ts">
  import { desk, openWidgets } from '../core/desk.svelte';
  import WidgetFrame from './WidgetFrame.svelte';

  let { scroller = $bindable() }: { scroller?: HTMLElement } = $props();

  const open = $derived(openWidgets());
  const extent = $derived({
    w: Math.max(0, ...open.map((w) => w.x + w.w)) + 240,
    h: Math.max(0, ...open.map((w) => w.y + w.h)) + 240
  });
</script>

<main class="desk" bind:this={scroller}>
  <div class="surface" style="width:{extent.w}px;height:{extent.h}px">
    {#each open as w (w.id)}
      <WidgetFrame widget={w} />
    {/each}
    {#if desk.loaded && !open.length}
      <div class="empty-desk">A mesa está vazia. Escolha um widget na barra acima para começar.</div>
    {/if}
  </div>
</main>
