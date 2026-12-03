<script lang="ts">
  import { untrack } from 'svelte';
  import { uid } from '../core/util';
  import Icon from '../ui/Icon.svelte';
  import { mentionable } from '../core/mentions.svelte';
  import MentionText from '../desk/MentionText.svelte';
  import { GOOGLE_AGENDA, google, googleUi } from '../core/google.svelte';
  import { externo } from '../core/abrir';
  import { desk, deskOf, placeOf, setPlace, touch } from '../core/desk.svelte';
  import { deskName } from '../core/desks.svelte';
  import type { WidgetRec } from '../core/types';
  import { canAutoLoad, forgetCalendar, isoDay, listCalendars, listEvents, timeLabel, type GCal, type GEvent } from '../core/gcal';

  type Kind = 'prova' | 'revisao' | 'entrega';
  type Ev = { id: string; date: string; text: string; kind: Kind };
  /** Eventos do Google ocultos só no app: um evento (`id`) ou uma série inteira. */
  type Hid = { id: string; t: string; d?: string };
  type GConf = { on: boolean; cals: string[] | null; hidden: Hid[]; series: Hid[] };
  /**
   * view "all": calendário geral, com os itens dos calendários de todas as mesas.
   * compact: recolhido, só o dia de hoje (fullH guarda a altura para expandir de novo).
   */
  type Data = { events: Ev[]; google?: GConf; view?: 'all'; compact?: boolean; fullH?: number };
  let { data, widget, readonly = false }: { data: Data; widget?: WidgetRec; readonly?: boolean } = $props();

  const KINDS: [Kind, string][] = [['revisao', 'Revisão'], ['prova', 'Prova'], ['entrega', 'Entrega']];
  const today = isoDay(new Date());
  const HID_MAX = 500;

  let month = $state(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  let picked = $state(today);
  let text = $state('');
  let kind = $state<Kind>('revisao');
  let panel = $state(false);
  let asking = $state(''); // id do evento recorrente com a pergunta "só este / a série"

  const title = $derived(month.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }));
  const cells = $derived.by(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1);
    const start = new Date(first);
    start.setDate(1 - first.getDay());
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return { date: isoDay(d), day: d.getDate(), out: d.getMonth() !== month.getMonth() };
    });
  });
  /* ------------------------------------- itens desta mesa ou de todas */

  /** Um item de calendário e de onde ele vem (o widget Calendário e a mesa dele). */
  type Item = { ev: Ev; wid: string; desk: string; own: boolean };
  const allView = $derived(!readonly && data.view === 'all');
  const others = $derived(
    allView ? Object.values(desk.widgets).filter((w) => w.type === 'calendar' && !w.gone && w.id !== widget?.id && Array.isArray(w.data?.events)) : []
  );
  const items = $derived.by(() => {
    const out: Item[] = data.events.map((ev) => ({ ev, wid: widget?.id ?? '', desk: '', own: true }));
    for (const w of others) for (const ev of w.data.events as Ev[]) out.push({ ev, wid: w.id, desk: deskName(deskOf(w)), own: false });
    return out;
  });
  const byDate = $derived.by(() => {
    const map: Record<string, Item[]> = {};
    for (const it of items) (map[it.ev.date] ??= []).push(it);
    return map;
  });
  const keyOf = (it: Item) => `${it.wid}:${it.ev.id}`;

  function removeItem(it: Item) {
    if (it.own) data.events = data.events.filter((x) => x.id !== it.ev.id);
    else {
      const w = desk.widgets[it.wid];
      if (!w) return;
      w.data.events = (w.data.events as Ev[]).filter((x) => x.id !== it.ev.id);
      touch(w.id);
    }
  }

  function setView(all: boolean) {
    if (all) data.view = 'all';
    else delete data.view;
  }

  /** Recolhe (só hoje) ou expande, ajustando a altura do widget. */
  const COMPACT_H = 300;
  function setCompact(on: boolean) {
    if (on) {
      if (widget) {
        data.fullH = placeOf(widget).h;
        setPlace(widget, { h: COMPACT_H });
      }
      data.compact = true;
      picked = today;
    } else {
      if (widget) setPlace(widget, { h: Math.max(data.fullH ?? 468, 396) });
      delete data.compact;
      delete data.fullH;
    }
  }
  const label = (d: string) => new Date(d + 'T12:00').toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
  const shift = (n: number) => (month = new Date(month.getFullYear(), month.getMonth() + n, 1));

  function add(ev: SubmitEvent) {
    ev.preventDefault();
    if (!text.trim()) return;
    data.events.push({ id: uid(), date: data.compact ? today : picked, text: text.trim(), kind });
    text = '';
  }

  /* ------------------------------------------------------ Google Agenda */

  const conf = $derived(data.google);
  // Agenda desligada (GOOGLE_AGENDA): nada do Google aparece nem é buscado; data.google fica guardado.
  const gOn = $derived(GOOGLE_AGENDA && !readonly && !!conf?.on);
  let cals = $state<GCal[]>([]);
  let gEvents = $state<GEvent[]>([]);
  /** idle · loading · click (na web, precisa de um clique para renovar) · error · ok */
  let gState = $state<'idle' | 'loading' | 'click' | 'error' | 'ok'>('idle');
  let gErr = $state('');
  let showHidden = $state(false);
  let seq = 0;

  const range = $derived.by(() => {
    const ahead = new Date();
    ahead.setDate(ahead.getDate() + 30);
    const a = cells[0].date, b = cells[41].date, t30 = isoDay(ahead);
    return { from: a < today ? a : today, to: b > t30 ? b : t30 };
  });
  const active = $derived(cals.filter((c) => (conf?.cals ? conf.cals.includes(c.id) : c.selected || c.primary)));
  const connected = $derived(google.status === 'on' || google.status === 'sleep');

  function setConf(patch: Partial<GConf>) {
    data.google = { on: false, cals: null, hidden: [], series: [], ...(data.google ?? {}), ...patch };
  }

  async function load(force = false, click = false) {
    const my = ++seq;
    if (!gOn || !connected) {
      gEvents = [];
      gState = 'idle';
      return;
    }
    if (!click && !canAutoLoad()) {
      gState = 'click';
      return;
    }
    gState = 'loading';
    gErr = '';
    try {
      const list = await listCalendars(force);
      if (my !== seq) return;
      cals = list;
      const { from, to } = untrack(() => range);
      const use = untrack(() => active);
      const all = (await Promise.all(use.map((c) => listEvents(c, from, to, force)))).flat();
      if (my !== seq) return;
      gEvents = all.sort((a, b) => a.start - b.start || Number(b.allDay) - Number(a.allDay));
      gState = 'ok';
    } catch (e: any) {
      if (my !== seq) return;
      gErr = e?.message ?? 'Falha ao ler a Google Agenda.';
      gState = google.status === 'sleep' ? 'click' : 'error';
    }
  }

  // Busca de novo quando muda o mês, a escolha de agendas, a conexão ou o liga/desliga.
  $effect(() => {
    void [range.from, range.to, gOn, google.status, google.email, JSON.stringify(conf?.cals ?? null)];
    untrack(() => load());
  });

  // Voltou para a janela depois de um tempo: atualiza (o cache dura 5 minutos).
  $effect(() => {
    if (!gOn) return;
    const f = () => {
      if (document.visibilityState === 'visible' && canAutoLoad()) load();
    };
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  });

  const hiddenIds = $derived(new Set((conf?.hidden ?? []).map((h) => h.id)));
  const hiddenSeries = $derived(new Set((conf?.series ?? []).map((h) => h.id)));
  const isHidden = (e: GEvent) => hiddenIds.has(e.id) || (!!e.series && hiddenSeries.has(e.series));
  const shown = $derived(gOn ? gEvents.filter((e) => showHidden || !isHidden(e)) : []);
  const gByDate = $derived.by(() => {
    const map: Record<string, GEvent[]> = {};
    for (const e of shown) for (const d of e.days) (map[d] ??= []).push(e);
    return map;
  });

  function hide(e: GEvent, series: boolean) {
    asking = '';
    if (series && e.series) setConf({ series: [{ id: e.series, t: e.title }, ...(conf?.series ?? []).filter((h) => h.id !== e.series)].slice(0, HID_MAX) });
    else setConf({ hidden: [{ id: e.id, t: e.title, d: e.days[0] }, ...(conf?.hidden ?? []).filter((h) => h.id !== e.id)].slice(0, HID_MAX) });
  }
  function unhide(id: string, series: boolean) {
    if (series) setConf({ series: (conf?.series ?? []).filter((h) => h.id !== id) });
    else setConf({ hidden: (conf?.hidden ?? []).filter((h) => h.id !== id) });
  }
  function toggleCal(c: GCal) {
    const cur = conf?.cals ?? active.map((x) => x.id);
    setConf({ cals: cur.includes(c.id) ? cur.filter((x) => x !== c.id) : [...cur, c.id] });
  }
  function refresh() {
    forgetCalendar();
    load(true, true);
  }

  const day = $derived(data.compact ? today : picked);
  const dayEvents = $derived(byDate[day] ?? []);
  /** Histórico (no modo recolhido): itens de dias que já passaram, do mais recente. */
  const past = $derived(items.filter((it) => it.ev.date < today).sort((a, b) => b.ev.date.localeCompare(a.ev.date)));
  const dayG = $derived(gByDate[day] ?? []);
  type Up = { key: string; date: string; at: number; local?: Ev; g?: GEvent };
  const upcoming = $derived.by(() => {
    const now = Date.now();
    const list: Up[] = items.filter((it) => it.ev.date >= today && !(data.compact && it.ev.date === today)).map((it) => ({ key: keyOf(it), date: it.ev.date, at: new Date(it.ev.date + 'T00:00').getTime(), local: it.ev }));
    for (const e of shown) if (e.end > now && !isHidden(e) && !(data.compact && e.days.includes(today))) list.push({ key: 'g' + e.id, date: e.days[0] < today ? today : e.days[0], at: e.start, g: e });
    return list.sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at).slice(0, 4);
  });
  const nHidden = $derived((conf?.hidden.length ?? 0) + (conf?.series.length ?? 0));
</script>

<div class="cal" class:compact={data.compact}>
  {#if !readonly}
    <div class="row cal-mode">
      <span class="seg" role="radiogroup" aria-label="Calendário">
        <button type="button" role="radio" aria-checked={!allView} onclick={() => setView(false)} title="Só os itens deste calendário">Esta mesa</button>
        <button type="button" role="radio" aria-checked={allView} onclick={() => setView(true)} title="Itens dos calendários de todas as mesas">Geral</button>
      </span>
      <span class="sp"></span>
      <button class="btn" type="button" aria-pressed={!!data.compact} title={data.compact ? 'Mostrar o mês inteiro' : 'Recolher: mostrar só o dia de hoje'} onclick={() => setCompact(!data.compact)}>{data.compact ? 'Expandir' : 'Só hoje'}</button>
    </div>
  {/if}
  <div class="row">
    {#if data.compact}
      <b class="cal-title">Hoje · {new Date().toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' })}</b>
    {:else}
      <button class="btn ic" type="button" aria-label="Mês anterior" onclick={() => shift(-1)}>‹</button>
      <b class="cal-title">{title}</b>
      <button class="btn ic" type="button" aria-label="Próximo mês" onclick={() => shift(1)}>›</button>
    {/if}
    {#if !readonly && GOOGLE_AGENDA}
      <button class="btn ic" type="button" aria-label="Google Agenda" title="Google Agenda" aria-expanded={panel} class:on={panel || gOn} onclick={() => (panel = !panel)}><Icon name="globe" /></button>
    {/if}
  </div>

  {#if panel && GOOGLE_AGENDA}
    <div class="cal-g" role="region" aria-label="Google Agenda">
      <b>Google Agenda <span class="muted">(só leitura)</span></b>
      {#if google.status === 'unavailable'}
        <p class="muted">A Agenda do Google precisa de uma conta num servidor com o Google configurado pelo Administrador.</p>
      {:else if !connected}
        <p class="muted">{google.status === 'expired' ? 'A conexão com o Google venceu.' : 'Sua conta Google não está conectada neste dispositivo.'}</p>
        <button class="btn" type="button" onclick={() => (googleUi.open = true)}>Conectar conta Google…</button>
      {:else}
        <label class="row"><input type="checkbox" checked={gOn} onchange={(e) => setConf({ on: e.currentTarget.checked })} /> Mostrar eventos da Google Agenda</label>
        {#if gOn}
          <p class="muted">Conta: {google.email || 'Google'}. Os eventos vêm direto do Google e não são gravados na Mesa; ocultar só esconde aqui (a Mesa guarda o nome do evento oculto, para a lista abaixo).</p>
          {#if gState === 'click'}
            <button class="btn" type="button" onclick={() => load(true, true)}>Carregar a Agenda</button>
          {:else if cals.length}
            <ul class="ck-list cal-cals" aria-label="Agendas">
              {#each cals as c (c.id)}
                <li><label class="row"><input type="checkbox" checked={active.includes(c)} onchange={() => toggleCal(c)} /><i class="cal-tag" style="background:{c.color}"></i><span class="cal-ev-t">{c.name}</span></label></li>
              {/each}
            </ul>
          {/if}
          {#if gErr}<p class="err" role="alert">{gErr}</p>{/if}
          <div class="row"><button class="btn" type="button" onclick={refresh} disabled={gState === 'loading'}>{gState === 'loading' ? 'Atualizando…' : 'Atualizar'}</button></div>
          {#if nHidden}
            <details class="cal-hid">
              <summary>Ocultos no app ({nHidden})</summary>
              <label class="row"><input type="checkbox" bind:checked={showHidden} /> Mostrar ocultos no calendário</label>
              <ul class="ck-list">
                {#each conf?.series ?? [] as h (h.id)}
                  <li><span class="cal-ev-t">{h.t}<span class="muted">{' (série)'}</span></span><button class="btn" type="button" onclick={() => unhide(h.id, true)}>Mostrar</button></li>
                {/each}
                {#each conf?.hidden ?? [] as h (h.id)}
                  <li><span class="cal-ev-t">{h.t}{#if h.d}<span class="muted">{' · ' + label(h.d)}</span>{/if}</span><button class="btn" type="button" onclick={() => unhide(h.id, false)}>Mostrar</button></li>
                {/each}
              </ul>
            </details>
          {/if}
        {/if}
      {/if}
      <div class="row"><button class="btn" type="button" onclick={() => (panel = false)}>Voltar ao calendário</button></div>
    </div>
  {:else}
    {#if !data.compact}
    <div class="cal-grid" role="grid" aria-label={title}>
      {#each ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'] as d}<span class="cal-dow">{d}</span>{/each}
      {#each cells as c (c.date)}
        {@const loc = byDate[c.date] ?? []}
        {@const g = gByDate[c.date] ?? []}
        <button type="button" class="cal-day" class:out={c.out} class:today={c.date === today} class:on={c.date === picked} aria-label={label(c.date) + (loc.length + g.length ? `, ${loc.length + g.length} evento(s)` : '')} aria-pressed={c.date === picked} onclick={() => (picked = c.date)}>
          {c.day}
          {#if loc.length || g.length}<span class="cal-dots">{#each loc.slice(0, 3) as e (keyOf(e))}<i class="k-{e.ev.kind}"></i>{/each}{#each g.slice(0, Math.max(0, 3 - loc.length)) as e (e.id)}<i style="background:{e.color}"></i>{/each}</span>{/if}
        </button>
      {/each}
    </div>
    {/if}
    <div class="cal-side">
      {#if !data.compact}<b>{label(picked)}</b>{/if}
      <ul class="ck-list" style="flex:none" aria-label="Itens de {label(day)}">
        {#each dayEvents as e (keyOf(e))}
          <li><i class="cal-tag k-{e.ev.kind}"></i><span style="flex:1;min-width:0;overflow-wrap:anywhere"><MentionText text={e.ev.text} />{#if !e.own}<span class="muted cal-from">{' · ' + e.desk}</span>{/if}</span>
            <button class="hb" type="button" aria-label="Remover" title={e.own ? 'Remover' : `Remover (do calendário da mesa ${e.desk})`} onclick={() => removeItem(e)}><Icon name="x" /></button></li>
        {:else}
          {#if data.compact && !dayG.length}<li class="muted">Nada agendado para hoje.</li>{/if}
        {/each}
        {#each dayG as e (e.id)}
          <li class="cal-gev" class:hid={isHidden(e)}>
            <i class="cal-tag" style="background:{e.color}"></i>
            <span class="cal-ev-t"><span class="cal-time">{timeLabel(e, day)}</span> {e.title}{#if e.location}<span class="muted">{' · ' + e.location}</span>{/if}</span>
            {#if asking === e.id}
              <span class="row cal-ask"><button class="btn" type="button" onclick={() => hide(e, false)}>Só este</button><button class="btn" type="button" onclick={() => hide(e, true)}>A série</button><button class="hb" type="button" aria-label="Cancelar" onclick={() => (asking = '')}><Icon name="x" /></button></span>
            {:else}
              {#if e.link}<a class="hb" href={e.link} use:externo aria-label="Abrir no Google Agenda" title="Abrir no Google Agenda">↗</a>{/if}
              {#if isHidden(e)}
                <button class="hb" type="button" aria-label="Mostrar de novo" title="Mostrar de novo" onclick={() => (hiddenIds.has(e.id) ? unhide(e.id, false) : unhide(e.series, true))}>◉</button>
              {:else}
                <button class="hb" type="button" aria-label="Ocultar no app" title="Ocultar no app (não apaga do Google)" onclick={() => (e.series ? (asking = e.id) : hide(e, false))}>⊘</button>
              {/if}
            {/if}
          </li>
        {/each}
      </ul>
      <form class="row" onsubmit={add}>
        <select class="btn" aria-label="Tipo" bind:value={kind}>{#each KINDS as [v, l]}<option value={v}>{l}</option>{/each}</select>
        <input class="inp" type="text" placeholder={data.compact ? 'O que há hoje?' : 'O que há neste dia?'} aria-label="Descrição" style="flex:1;min-width:80px" use:mentionable={{ get: () => text, set: (v) => (text = v) }} />
        <button class="btn" type="submit">Adicionar</button>
      </form>
      {#if gOn && gState === 'click'}
        <button class="btn cal-gbtn" type="button" onclick={() => load(true, true)}>Carregar a Google Agenda</button>
      {:else if gOn && gState === 'error'}
        <p class="err" role="alert">{gErr} <button class="btn" type="button" onclick={() => load(true, true)}>Tentar de novo</button></p>
      {/if}
      {#if upcoming.length}
        <div class="cal-next">{data.compact ? 'Depois: ' : 'Próximos: '}{#each upcoming as u, i (u.key)}{i ? ' · ' : ''}{#if u.local}<span><i class="cal-tag k-{u.local.kind}"></i> {label(u.date)} <MentionText text={u.local.text} /></span>{:else if u.g}<span><i class="cal-tag" style="background:{u.g.color}"></i> {label(u.date)}{u.g.allDay ? '' : ' ' + timeLabel(u.g, u.g.days[0])} {u.g.title}</span>{/if}{/each}</div>
      {/if}
      {#if allView && !data.compact}<p class="muted cal-note">Novos itens entram no calendário desta mesa.</p>{/if}
      {#if data.compact && past.length}
        <details class="cal-past">
          <summary>Anteriores ({past.length})</summary>
          <ul class="ck-list">
            {#each past.slice(0, 60) as e (keyOf(e))}
              <li><i class="cal-tag k-{e.ev.kind}"></i><span class="cal-ev-t"><span class="cal-time">{label(e.ev.date)}</span> <MentionText text={e.ev.text} />{#if !e.own}<span class="muted cal-from">{' · ' + e.desk}</span>{/if}</span></li>
            {/each}
          </ul>
        </details>
      {/if}
    </div>
  {/if}
</div>
