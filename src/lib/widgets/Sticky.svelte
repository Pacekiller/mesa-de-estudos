<script lang="ts">
  import { FILLS } from '../core/util';
  import Swatches from '../ui/Swatches.svelte';
  import RichText from '../rich/RichText.svelte';

  let { data }: { data: { html: string; color: string } } = $props();
</script>

<RichText html={data.html} onchange={(h) => (data.html = h)} toolbar="mini" placeholder="Escreva aqui…" label="Texto da nota" cls="st-rt" />
<div class="st-colors"><Swatches colors={FILLS} value={data.color} onpick={(c) => (data.color = c)} /></div>
