<script lang="ts">
  import { mentionable } from '../core/mentions.svelte';
  let { data }: { data: { book: string; total: number; page: number } } = $props();

  const total = $derived(Math.max(1, Math.round(+data.total) || 1));
  const page = $derived(Math.min(total, Math.max(0, Math.round(+data.page) || 0)));
  const pct = $derived(page / total);

  const fix = () => {
    data.total = total;
    data.page = page;
  };
</script>

<div class="rd">
  <input class="inp" type="text" placeholder="Título do livro ou capítulo" aria-label="Título" use:mentionable={{ get: () => data.book, set: (v) => (data.book = v) }} />
  <div class="rd-num">{Math.round(pct * 100)}% <small>{page >= total ? 'leitura concluída' : `faltam ${total - page} páginas`}</small></div>
  <div class="meter"><i style="width:{pct * 100}%"></i></div>
  <div class="row" style="font-size:12px;color:var(--muted)">
    <label>Página <input class="inp" type="number" min="0" style="width:70px" bind:value={data.page} onchange={fix} /></label>
    <label>de <input class="inp" type="number" min="1" style="width:70px" bind:value={data.total} onchange={fix} /></label>
  </div>
  <div class="row">
    {#each [5, 10, 25] as k}
      <button class="btn" type="button" onclick={() => (data.page = Math.min(total, page + k))}>+{k} pág.</button>
    {/each}
  </div>
</div>
