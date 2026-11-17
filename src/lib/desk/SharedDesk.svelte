<script lang="ts">
  import { setContext } from 'svelte';
  import { shared } from '../core/social.svelte';
  import SharedFrame from './SharedFrame.svelte';

  /** Mesa compartilhada comigo, somente leitura; atualiza ao vivo quando a dona muda algo. */
  setContext('mesa:readonly', true);
  const list = $derived(Object.values(shared.open?.widgets ?? {}).filter((w) => !w.gone));
  const extent = $derived({
    w: Math.max(0, ...list.map((w) => w.x + w.w)) + 240,
    h: Math.max(0, ...list.map((w) => w.y + w.h)) + 240
  });
</script>

<main class="desk shared-desk">
  <div class="surface" style="width:{extent.w}px;height:{extent.h}px">
    {#each list as w (w.id)}
      <SharedFrame widget={w} />
    {/each}
    {#if !list.length}
      <div class="empty-desk">Esta mesa compartilhada está vazia.</div>
    {/if}
  </div>
</main>
