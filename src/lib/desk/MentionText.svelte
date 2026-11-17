<script lang="ts">
  import { goTo, pieces } from '../core/mentions.svelte';

  /** Texto simples guardado, mostrado com as menções clicáveis (cartões, eventos, balões). */
  let { text }: { text: string } = $props();
  const parts = $derived(pieces(text));
</script>

{#each parts as p, i (i)}{#if p.id}<button type="button" class="mention" title="Abrir o widget citado" onpointerdown={(e) => e.stopPropagation()} onclick={(e) => { e.stopPropagation(); void goTo(p.id!, p.line); }}>{p.text}</button>{:else}{p.text}{/if}{/each}
