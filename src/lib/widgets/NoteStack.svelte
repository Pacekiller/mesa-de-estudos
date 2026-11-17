<script lang="ts">
  import { FILLS } from '../core/util';
  import Swatches from '../ui/Swatches.svelte';
  import RichText from '../rich/RichText.svelte';
  import { ungroup, type StackNote } from '../core/notestack';
  import { toast } from '../ui/dialogs.svelte';
  import type { WidgetRec } from '../core/types';

  let { data, widget }: { data: { notes: StackNote[]; idx: number }; widget: WidgetRec } = $props();

  const n = $derived(data.notes.length);
  const idx = $derived(Math.min(Math.max(0, data.idx || 0), Math.max(0, n - 1)));
  const cur = $derived(data.notes[idx]);
  const go = (d: number) => (data.idx = (idx + d + n) % n);

  function split() {
    const k = ungroup(widget.id);
    toast(`${k} nota${k > 1 ? 's' : ''} de volta à mesa.`);
  }
</script>

<div class="ns-bar">
  <button class="hb" type="button" aria-label="Nota anterior" disabled={n < 2} onclick={() => go(-1)}>‹</button>
  <span class="ns-pos" aria-live="polite">{n ? idx + 1 : 0} de {n}</span>
  <button class="hb" type="button" aria-label="Próxima nota" disabled={n < 2} onclick={() => go(1)}>›</button>
  {#if cur}<input class="ns-title" type="text" aria-label="Título da nota" maxlength="200" bind:value={cur.title} />{/if}
  <button class="btn ns-split" type="button" title="Devolver cada nota à mesa" onclick={split}>Desagrupar</button>
</div>
{#if cur}
  {#key cur.id + idx}
    <RichText html={cur.html} onchange={(h) => (cur.html = h)} toolbar="mini" placeholder="Escreva aqui…" label="Texto da nota" cls="st-rt" />
  {/key}
  <div class="st-colors"><Swatches colors={FILLS} value={cur.color} onpick={(c) => (cur.color = c)} /></div>
{:else}
  <p class="empty">Sem notas.</p>
{/if}
