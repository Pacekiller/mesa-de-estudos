<script lang="ts">
  import { uid } from '../core/util';
  import Icon from '../ui/Icon.svelte';

  // Repetição espaçada: cada resposta define em quantos dias o card volta (SM-2 simplificado).
  type Card = { id: string; front: string; back: string; due: number; interval: number; ease: number; reps: number };
  let { data }: { data: { cards: Card[] } } = $props();

  const DAY = 86_400_000;
  let now = $state(Date.now());
  let shown = $state(false);
  let mode = $state<'review' | 'add' | 'list'>('review');
  let form = $state({ front: '', back: '' });

  const due = $derived(data.cards.filter((c) => c.due <= now).sort((a, b) => a.due - b.due));
  const card = $derived(due[0]);
  const next = $derived(data.cards.length ? Math.min(...data.cards.map((c) => c.due)) : 0);

  function grade(q: 'again' | 'hard' | 'good' | 'easy') {
    const c = card;
    if (!c) return;
    if (q === 'again') {
      c.reps = 0;
      c.interval = 0;
      c.ease = Math.max(1.3, c.ease - 0.2);
      c.due = Date.now() + 60_000; // volta ainda nesta sessão
    } else {
      const base = c.reps === 0 ? 1 : c.reps === 1 ? 3 : c.interval * c.ease;
      const factor = q === 'hard' ? 0.6 : q === 'easy' ? 1.4 : 1;
      c.ease = Math.max(1.3, c.ease + (q === 'hard' ? -0.15 : q === 'easy' ? 0.15 : 0));
      c.interval = Math.max(1, Math.round(base * factor));
      c.reps += 1;
      c.due = Date.now() + c.interval * DAY;
    }
    shown = false;
    now = Date.now();
  }
  function add(ev: SubmitEvent) {
    ev.preventDefault();
    const front = form.front.trim();
    if (!front) return;
    data.cards.push({ id: uid(), front, back: form.back.trim(), due: Date.now(), interval: 0, ease: 2.5, reps: 0 });
    form = { front: '', back: '' };
    now = Date.now();
  }
  const whenText = (t: number) => {
    const d = Math.ceil((t - now) / DAY);
    return t <= now ? 'hoje' : d <= 1 ? 'amanhã' : `em ${d} dias`;
  };
</script>

<div class="srs">
  <div class="row">
    <span class="srs-count"><b>{due.length}</b> para revisar · {data.cards.length} no total</span><span class="sp"></span>
    <button class="btn" type="button" aria-pressed={mode === 'add'} onclick={() => (mode = mode === 'add' ? 'review' : 'add')}>+ Card</button>
    <button class="btn" type="button" aria-pressed={mode === 'list'} onclick={() => (mode = mode === 'list' ? 'review' : 'list')}>Lista</button>
  </div>

  {#if mode === 'add'}
    <form class="form" style="padding:0" onsubmit={add}>
      <!-- svelte-ignore a11y_autofocus -->
      <label>Pergunta<textarea bind:value={form.front} required autofocus></textarea></label>
      <label>Resposta<textarea bind:value={form.back}></textarea></label>
      <div class="row"><button class="btn pri" type="submit">Adicionar</button><button class="btn" type="button" onclick={() => (mode = 'review')}>Concluir</button></div>
    </form>
  {:else if mode === 'list'}
    <ul class="ck-list">
      {#each data.cards as c (c.id)}
        <li><span style="flex:1;min-width:0;overflow-wrap:anywhere">{c.front} <small style="color:var(--muted)">· {whenText(c.due)}</small></span>
          <button class="hb" type="button" aria-label="Excluir card" onclick={() => (data.cards = data.cards.filter((x) => x.id !== c.id))}><Icon name="x" /></button></li>
      {:else}
        <li class="empty" style="padding:0">Nenhum card.</li>
      {/each}
    </ul>
  {:else if card}
    <div class="srs-card">
      <div class="srs-q">{card.front}</div>
      {#if shown}<div class="srs-a">{card.back || '(sem resposta escrita)'}</div>{/if}
    </div>
    {#if shown}
      <div class="row srs-grade">
        <button class="btn danger" type="button" onclick={() => grade('again')}>Errei</button>
        <button class="btn" type="button" onclick={() => grade('hard')}>Difícil</button>
        <button class="btn pri" type="button" onclick={() => grade('good')}>Bom</button>
        <button class="btn" type="button" onclick={() => grade('easy')}>Fácil</button>
      </div>
    {:else}
      <button class="btn pri" type="button" onclick={() => (shown = true)}>Mostrar resposta</button>
    {/if}
  {:else}
    <p class="empty" style="padding:8px 0">
      {data.cards.length ? `Tudo revisado. Próxima revisão ${whenText(next)}.` : 'Crie cards com “+ Card”. Eles voltam para revisão em intervalos cada vez maiores.'}
    </p>
    {#if data.cards.length}<button class="btn" type="button" onclick={() => (now = Date.now())}>Verificar de novo</button>{/if}
  {/if}
</div>
