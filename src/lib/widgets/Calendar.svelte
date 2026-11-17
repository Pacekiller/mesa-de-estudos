<script lang="ts">
  import { uid } from '../core/util';
  import Icon from '../ui/Icon.svelte';
  import { mentionable } from '../core/mentions.svelte';
  import MentionText from '../desk/MentionText.svelte';

  type Kind = 'prova' | 'revisao' | 'entrega';
  type Ev = { id: string; date: string; text: string; kind: Kind };
  let { data }: { data: { events: Ev[] } } = $props();

  const KINDS: [Kind, string][] = [['revisao', 'Revisão'], ['prova', 'Prova'], ['entrega', 'Entrega']];
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = iso(new Date());

  let month = $state(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  let picked = $state(today);
  let text = $state('');
  let kind = $state<Kind>('revisao');

  const title = $derived(month.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }));
  const cells = $derived.by(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1);
    const start = new Date(first);
    start.setDate(1 - first.getDay());
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return { date: iso(d), day: d.getDate(), out: d.getMonth() !== month.getMonth() };
    });
  });
  const byDate = $derived.by(() => {
    const map: Record<string, Ev[]> = {};
    for (const e of data.events) (map[e.date] ??= []).push(e);
    return map;
  });
  const dayEvents = $derived(byDate[picked] ?? []);
  const upcoming = $derived(data.events.filter((e) => e.date >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4));
  const label = (d: string) => new Date(d + 'T12:00').toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
  const shift = (n: number) => (month = new Date(month.getFullYear(), month.getMonth() + n, 1));

  function add(ev: SubmitEvent) {
    ev.preventDefault();
    if (!text.trim()) return;
    data.events.push({ id: uid(), date: picked, text: text.trim(), kind });
    text = '';
  }
</script>

<div class="cal">
  <div class="row">
    <button class="btn ic" type="button" aria-label="Mês anterior" onclick={() => shift(-1)}>‹</button>
    <b class="cal-title">{title}</b>
    <button class="btn ic" type="button" aria-label="Próximo mês" onclick={() => shift(1)}>›</button>
  </div>
  <div class="cal-grid" role="grid" aria-label={title}>
    {#each ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'] as d}<span class="cal-dow">{d}</span>{/each}
    {#each cells as c (c.date)}
      <button type="button" class="cal-day" class:out={c.out} class:today={c.date === today} class:on={c.date === picked} aria-label={label(c.date)} aria-pressed={c.date === picked} onclick={() => (picked = c.date)}>
        {c.day}
        {#if byDate[c.date]}<span class="cal-dots">{#each byDate[c.date]!.slice(0, 3) as e (e.id)}<i class="k-{e.kind}"></i>{/each}</span>{/if}
      </button>
    {/each}
  </div>
  <div class="cal-side">
    <b>{label(picked)}</b>
    <ul class="ck-list" style="flex:none">
      {#each dayEvents as e (e.id)}
        <li><i class="cal-tag k-{e.kind}"></i><span style="flex:1;min-width:0;overflow-wrap:anywhere"><MentionText text={e.text} /></span>
          <button class="hb" type="button" aria-label="Remover" onclick={() => (data.events = data.events.filter((x) => x.id !== e.id))}><Icon name="x" /></button></li>
      {/each}
    </ul>
    <form class="row" onsubmit={add}>
      <select class="btn" aria-label="Tipo" bind:value={kind}>{#each KINDS as [v, l]}<option value={v}>{l}</option>{/each}</select>
      <input class="inp" type="text" placeholder="O que há neste dia?" aria-label="Descrição" style="flex:1;min-width:80px" use:mentionable={{ get: () => text, set: (v) => (text = v) }} />
      <button class="btn" type="submit">Adicionar</button>
    </form>
    {#if upcoming.length}
      <div class="cal-next">Próximos: {#each upcoming as e, i (e.id)}{i ? ' · ' : ''}<span><i class="cal-tag k-{e.kind}"></i> {label(e.date)} <MentionText text={e.text} /></span>{/each}</div>
    {/if}
  </div>
</div>
