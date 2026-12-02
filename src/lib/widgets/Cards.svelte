<script lang="ts">
  import { uid } from '../core/util';
  import RichText from '../rich/RichText.svelte';
  import { htmlToText, sanitize } from '../rich/convert';
  import { liveMentions } from '../core/mentions.svelte';
  import { sendToSrs } from '../desk/sendTo.svelte';
  import { ask } from '../ui/dialogs.svelte';
  import { desk } from '../core/desk.svelte';
  import type { WidgetRec } from '../core/types';

  /** `srs`: chave da Repetição espaçada para onde o card foi enviado ("na revisão"). */
  type Card = { id: string; kind: 'conceito' | 'citacao'; front: string; back: string; status: '' | 'sei' | 'rev'; srs?: string };
  let { data, widget, readonly = false }: { data: { cards: Card[]; idx: number; v?: number }; widget?: WidgetRec; readonly?: boolean } = $props();

  /** Envia o card atual para a Repetição espaçada (o envio repetido pede confirmação). */
  async function toSrs() {
    const c = card;
    if (!c) return;
    if (c.srs) {
      const where = desk.widgets[c.srs]?.title;
      const r = await ask('Enviar de novo?', `Este card já foi enviado para a Repetição espaçada${where ? ` (“${where}”)` : ''}. Enviar outra cópia?`, [['y', 'Enviar outra cópia', 'pri'], ['', 'Cancelar']]);
      if (r !== 'y') return;
    }
    await sendToSrs(c, widget ? { x: widget.x + widget.w - 60, y: widget.y } : undefined);
  }

  let flipped = $state(false);
  let editing = $state<null | 'new' | string>(null);
  let form = $state({ kind: 'conceito' as Card['kind'], front: '', back: '' });

  const n = $derived(data.cards.length);
  const idx = $derived(Math.min(Math.max(data.idx | 0, 0), Math.max(0, n - 1)));
  const card = $derived(data.cards[idx]);
  const known = $derived(data.cards.filter((c) => c.status === 'sei').length);

  function go(d: number) {
    data.idx = (idx + d + n) % n;
    flipped = false;
  }
  function mark(s: 'sei' | 'rev') {
    card.status = card.status === s ? '' : s;
    if (n > 1) go(1);
  }
  function shuffle() {
    const a = [...data.cards];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    data.cards = a;
    data.idx = 0;
    flipped = false;
  }
  function edit(which: 'new' | string) {
    const c = which === 'new' ? null : data.cards.find((x) => x.id === which);
    form = { kind: c?.kind ?? 'conceito', front: c?.front ?? '', back: c?.back ?? '' };
    editing = which;
  }
  function submit(ev: SubmitEvent) {
    ev.preventDefault();
    const v = { kind: form.kind, front: form.front, back: htmlToText(form.back).trim() ? form.back : '' };
    if (!htmlToText(v.front).trim()) return;
    if (editing === 'new') {
      data.cards.push({ id: uid(), status: '', ...v });
      data.idx = data.cards.length - 1;
    } else {
      const c = data.cards.find((x) => x.id === editing);
      if (c) Object.assign(c, v);
    }
    editing = null;
    flipped = false;
  }
  function remove() {
    data.cards = data.cards.filter((x) => x.id !== editing);
    editing = null;
  }
</script>

{#if editing !== null}
  <form class="form" onsubmit={submit}>
    <label>Tipo
      <select bind:value={form.kind}>
        <option value="conceito">Conceito-chave</option>
        <option value="citacao">Citação em destaque</option>
      </select>
    </label>
    <div class="lbl">Frente (conceito ou citação)
      <RichText html={form.front} onchange={(h) => (form.front = h)} toolbar="mini" label="Frente do card" autofocus cls="field" />
    </div>
    <div class="lbl">Verso (explicação, ou autor e obra)
      <RichText html={form.back} onchange={(h) => (form.back = h)} toolbar="mini" label="Verso do card" cls="field" />
    </div>
    <div class="row">
      <button class="btn pri" type="submit">Salvar</button>
      <button class="btn" type="button" onclick={() => (editing = null)}>Cancelar</button>
      <span class="sp"></span>
      {#if editing !== 'new'}<button class="btn danger" type="button" onclick={remove}>Excluir card</button>{/if}
    </div>
  </form>
{:else if !n}
  <div class="fc">
    <p class="empty">Nenhum card neste baralho.</p>
    <div class="row"><button class="btn pri" type="button" onclick={() => edit('new')}>+ Novo card</button></div>
  </div>
{:else}
  <div class="fc">
    <div role="button" tabindex="0" class="fc-card k-{card.kind === 'citacao' ? 'citacao' : 'conceito'}" class:is-back={flipped} title="Clique para virar" onclick={() => (flipped = !flipped)} onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flipped = !flipped; } }}>
      <span class="fc-tag">
        {card.kind === 'citacao' ? 'Citação' : 'Conceito'} · {flipped ? 'verso' : 'frente'}
        {#if card.status === 'sei'}<span class="chip sei">SEI</span>{:else if card.status === 'rev'}<span class="chip rev">REVISAR</span>{/if}
        {#if card.srs}<span class="chip srs" title="Enviado para a Repetição espaçada">NA REVISÃO</span>{/if}
      </span>
      <div class="fc-text rich" use:liveMentions={flipped ? card.back : card.front}>
        {#if flipped && !card.back}<span class="muted">(verso vazio)</span>{:else}{@html sanitize(flipped ? card.back : card.front)}{/if}
      </div>
    </div>
    <div class="fc-nav">
      <button class="btn ic" type="button" aria-label="Card anterior" onclick={() => go(-1)}>‹</button>
      <span class="fc-count">{idx + 1} / {n}</span>
      <button class="btn ic" type="button" aria-label="Próximo card" onclick={() => go(1)}>›</button>
      <span class="sp"></span>
      <button class="btn" type="button" onclick={() => mark('rev')}>Revisar</button>
      <button class="btn" type="button" onclick={() => mark('sei')}>Sei</button>
    </div>
    <div class="fc-foot">
      <span>{known} de {n} dominados</span><span class="sp"></span>
      <button class="btn" type="button" onclick={shuffle}>Embaralhar</button>
      {#if !readonly}<button class="btn" type="button" title="Copia este card para a Repetição espaçada, para revisar a partir de hoje" onclick={toSrs}>Revisão espaçada</button>{/if}
      <button class="btn" type="button" onclick={() => edit(card.id)}>Editar</button>
      <button class="btn" type="button" onclick={() => edit('new')}>+ Novo</button>
    </div>
  </div>
{/if}
