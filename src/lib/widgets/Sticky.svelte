<script lang="ts">
  import { FILLS } from '../core/util';
  import Swatches from '../ui/Swatches.svelte';

  let { data }: { data: { text: string; color: string } } = $props();
</script>

<textarea class="st-text" placeholder="Escreva aqui…" aria-label="Texto da nota" bind:value={data.text}></textarea>
<div class="st-colors"><Swatches colors={FILLS} value={data.color} onpick={(c) => (data.color = c)} /></div>
