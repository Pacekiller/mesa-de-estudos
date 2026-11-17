<script lang="ts">
  import { uid } from '../core/util';
  import Icon from '../ui/Icon.svelte';
  import { mentionable } from '../core/mentions.svelte';

  type Item = { id: string; text: string; done: boolean };
  let { data }: { data: { items: Item[] } } = $props();
  let fresh = $state('');

  const done = $derived(data.items.filter((i) => i.done).length);

  function add(ev: SubmitEvent) {
    ev.preventDefault();
    const text = fresh.trim();
    if (!text) return;
    data.items.push({ id: uid(), text, done: false });
    fresh = '';
  }
</script>

<div class="ck">
  <div class="meter" role="img" aria-label="{done} de {data.items.length} concluídas">
    <i style="width:{data.items.length ? (done / data.items.length) * 100 : 0}%"></i>
  </div>
  <ul class="ck-list">
    {#each data.items as item (item.id)}
      <li class:done={item.done}>
        <input type="checkbox" bind:checked={item.done} aria-label="Concluída" />
        <input type="text" use:mentionable={{ get: () => item.text, set: (v) => (item.text = v) }} aria-label="Tarefa" />
        <button class="hb" type="button" aria-label="Remover tarefa" onclick={() => (data.items = data.items.filter((i) => i.id !== item.id))}><Icon name="x" /></button>
      </li>
    {/each}
  </ul>
  <form class="row" onsubmit={add}>
    <input class="inp" type="text" placeholder="Nova tarefa…" aria-label="Nova tarefa" style="flex:1;min-width:0" use:mentionable={{ get: () => fresh, set: (v) => (fresh = v) }} />
    <button class="btn" type="submit">Adicionar</button>
  </form>
</div>
