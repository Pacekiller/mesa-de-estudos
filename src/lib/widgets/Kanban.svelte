<script lang="ts">
  import { uid } from '../core/util';
  import Icon from '../ui/Icon.svelte';
  import { mentionable } from '../core/mentions.svelte';
  import MentionText from '../desk/MentionText.svelte';

  type Card = { id: string; text: string };
  type Col = { id: string; name: string; cards: Card[] };
  let { data }: { data: { cols: Col[] } } = $props();

  let drafts = $state<Record<string, string>>({});
  let dragging = $state<{ card: string; from: string } | null>(null);
  let over = $state('');

  function add(ev: SubmitEvent, col: Col) {
    ev.preventDefault();
    const text = (drafts[col.id] ?? '').trim();
    if (!text) return;
    col.cards.push({ id: uid(), text });
    drafts[col.id] = '';
  }
  function move(cardId: string, fromId: string, toId: string) {
    if (fromId === toId) return;
    const from = data.cols.find((c) => c.id === fromId);
    const to = data.cols.find((c) => c.id === toId);
    const i = from?.cards.findIndex((c) => c.id === cardId) ?? -1;
    if (!from || !to || i < 0) return;
    to.cards.push(...from.cards.splice(i, 1));
  }
  function drop(ev: DragEvent, col: Col) {
    ev.preventDefault();
    if (dragging) move(dragging.card, dragging.from, col.id);
    dragging = null;
    over = '';
  }
</script>

<div class="kb">
  {#each data.cols as col, ci (col.id)}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <section class="kb-col" class:over={over === col.id} ondragover={(e) => { e.preventDefault(); over = col.id; }} ondragleave={() => (over = '')} ondrop={(e) => drop(e, col)}>
      <header><input type="text" aria-label="Nome da coluna" use:mentionable={{ get: () => col.name, set: (v) => (col.name = v) }} /><span class="cnt">{col.cards.length}</span></header>
      <ul>
        {#each col.cards as card (card.id)}
          <li draggable="true" ondragstart={(e) => { dragging = { card: card.id, from: col.id }; e.dataTransfer?.setData('text/plain', card.id); }} ondragend={() => { dragging = null; over = ''; }}>
            <span><MentionText text={card.text} /></span>
            <div class="kb-act">
              {#if ci > 0}<button class="hb" type="button" aria-label="Mover para {data.cols[ci - 1].name}" onclick={() => move(card.id, col.id, data.cols[ci - 1].id)}>‹</button>{/if}
              {#if ci < data.cols.length - 1}<button class="hb" type="button" aria-label="Mover para {data.cols[ci + 1].name}" onclick={() => move(card.id, col.id, data.cols[ci + 1].id)}>›</button>{/if}
              <button class="hb" type="button" aria-label="Remover" onclick={() => (col.cards = col.cards.filter((c) => c.id !== card.id))}><Icon name="x" /></button>
            </div>
          </li>
        {/each}
      </ul>
      <form onsubmit={(e) => add(e, col)}><input class="inp" type="text" placeholder="+ cartão" aria-label="Novo cartão em {col.name}" use:mentionable={{ get: () => drafts[col.id] ?? '', set: (v) => (drafts[col.id] = v) }} /></form>
    </section>
  {/each}
</div>
