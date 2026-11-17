<script lang="ts">
  import { ideas, tags, tagByName, type IdeaRec } from '../core/account.svelte';
  import { desk } from '../core/desk.svelte';
  import { deskList, deskName, desks } from '../core/desks.svelte';
  import { mentionable } from '../core/mentions.svelte';
  import { uid } from '../core/util';
  import { ask } from '../ui/dialogs.svelte';
  import Icon from '../ui/Icon.svelte';

  /**
   * Gaveta de ideias. As ideias são da conta: aparecem em qualquer Gaveta, de qualquer mesa.
   * Cada ideia tem tags e uma tag fixa com a mesa onde nasceu. O filtro (tags e mesa) é de
   * cada Gaveta.
   */
  let { data }: { data: { filter: string[]; desk: string } } = $props();

  let fresh = $state('');
  let tagging = $state<string | null>(null);
  let tagDraft = $state('');

  const own = $derived(tags.list.filter((t) => t.scope === 'gaveta').sort((a, b) => a.name.localeCompare(b.name)));
  const filter = $derived((data.filter ?? []).filter((k) => tags.items[k]));
  const shown = $derived(
    ideas.list
      .filter((i) => filter.every((k) => i.tags.includes(k)) && (!data.desk || i.desk === data.desk))
      .sort((a, b) => b.createdAt - a.createdAt)
  );
  const deskLabel = (i: IdeaRec) => (desks.items[i.desk] ? deskName(i.desk) : i.deskName || 'mesa excluída');

  function add(ev: SubmitEvent) {
    ev.preventDefault();
    const text = fresh.trim();
    if (!text) return;
    const now = Date.now();
    // A ideia nova já entra com as tags do filtro ativo.
    ideas.put({ id: uid(), text, tags: [...filter], desk: desk.current, deskName: deskName(desk.current), createdAt: now, updatedAt: now });
    fresh = '';
  }

  function toggleFilter(k: string) {
    data.filter = filter.includes(k) ? filter.filter((x) => x !== k) : [...filter, k];
  }

  function addTag(i: IdeaRec) {
    const t = tagByName(tagDraft, 'gaveta');
    tagDraft = '';
    tagging = null;
    if (!t || i.tags.includes(t.id)) return;
    i.tags = [...i.tags, t.id];
    ideas.touch(i.id);
  }

  /** Tira a tag da ideia; tag que nenhuma ideia usa mais sai também. */
  function dropTag(i: IdeaRec, k: string) {
    i.tags = i.tags.filter((x) => x !== k);
    ideas.touch(i.id);
    const t = tags.items[k];
    if (t && !t.fixed && !ideas.list.some((o) => o.tags.includes(k))) {
      tags.remove(k);
      if (filter.includes(k)) data.filter = filter.filter((x) => x !== k);
    }
  }

  async function remove(i: IdeaRec) {
    const r = await ask('Apagar a ideia?', 'Ela sai de todas as Gavetas, em todas as mesas.', [['y', 'Apagar', 'danger'], ['', 'Cancelar']]);
    if (r !== 'y') return;
    const used = i.tags;
    ideas.remove(i.id);
    for (const k of used) if (tags.items[k] && !tags.items[k].fixed && !ideas.list.some((o) => o.tags.includes(k))) tags.remove(k);
  }
</script>

<div class="dw">
  <form class="row dw-new" onsubmit={add}>
    <input class="inp" type="text" placeholder="Nova ideia… (@ cita um widget)" aria-label="Nova ideia" maxlength="4000" use:mentionable={{ get: () => fresh, set: (v) => (fresh = v) }} />
    <button class="btn" type="submit">Guardar</button>
  </form>
  <div class="dw-filter" role="group" aria-label="Filtrar ideias">
    <select class="btn" aria-label="Mesa onde a ideia nasceu" bind:value={data.desk}>
      <option value="">Todas as mesas</option>
      {#each deskList() as d (d.id)}<option value={d.id}>{d.name}</option>{/each}
    </select>
    {#each own as t (t.id)}
      <button type="button" class="tag" class:on={filter.includes(t.id)} aria-pressed={filter.includes(t.id)} onclick={() => toggleFilter(t.id)}>#{t.name}</button>
    {/each}
  </div>
  <ul class="dw-list">
    {#each shown as i (i.id)}
      <li>
        <textarea rows="2" aria-label="Ideia" use:mentionable={{ get: () => i.text, set: (v) => { i.text = v.slice(0, 4000); ideas.touch(i.id); } }}></textarea>
        <div class="dw-tags">
          <span class="tag fixed" title="Mesa onde a ideia nasceu (tag fixa)"><Icon name="desk" />{deskLabel(i)}</span>
          {#each i.tags as k (k)}
            {#if tags.items[k]}
              <span class="tag">#{tags.items[k].name}<button type="button" aria-label="Tirar a tag {tags.items[k].name}" onclick={() => dropTag(i, k)}>×</button></span>
            {/if}
          {/each}
          {#if tagging === i.id}
            <!-- svelte-ignore a11y_autofocus -->
            <input class="inp dw-tag-in" list="dw-tags" maxlength="40" placeholder="tag" aria-label="Nova tag" autofocus bind:value={tagDraft}
              onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(i); } else if (e.key === 'Escape') { e.stopPropagation(); tagging = null; } }}
              onblur={() => (tagDraft.trim() ? addTag(i) : (tagging = null))} />
          {:else}
            <button type="button" class="tag add" onclick={() => { tagging = i.id; tagDraft = ''; }}>+ tag</button>
          {/if}
          <button class="hb dw-del" type="button" aria-label="Apagar a ideia" title="Apagar a ideia" onclick={() => remove(i)}><Icon name="trash" /></button>
        </div>
      </li>
    {:else}
      <li class="empty">{ideas.list.length ? 'Nenhuma ideia com este filtro.' : 'A gaveta está vazia. As ideias guardadas aqui aparecem em todas as Gavetas, de qualquer mesa.'}</li>
    {/each}
  </ul>
  <datalist id="dw-tags">{#each own as t (t.id)}<option value={t.name}></option>{/each}</datalist>
</div>
