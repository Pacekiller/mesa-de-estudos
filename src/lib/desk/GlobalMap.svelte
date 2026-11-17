<script lang="ts">
  import { onMount } from 'svelte';
  import { mapItems, mapLinks, tags, tagByName, type MapItem } from '../core/account.svelte';
  import { desk, deskOf, reaches } from '../core/desk.svelte';
  import { deskName } from '../core/desks.svelte';
  import { getDef } from '../core/registry.svelte';
  import { closePicker, goTo, openPicker, pickerKey } from '../core/mentions.svelte';
  import { uid } from '../core/util';
  import { ask, toast } from '../ui/dialogs.svelte';
  import Icon from '../ui/Icon.svelte';
  import { mapView } from './mapview.svelte';

  /**
   * Mapa mental global: tela própria, fora das mesas. Cada item aponta para um widget de
   * qualquer mesa (dois cliques abrem a mesa e destacam o widget). Ligações feitas à mão
   * são contínuas; as que vêm das menções entre widgets são tracejadas e cinzas e só somem
   * quando a menção some. Tags do mapa podem ser agrupadas e servem de filtro.
   */
  const W = 190;
  const H = 50;
  const VIEW_KEY = 'mesa:map:view';

  let view = $state({ x: 40, y: 40, zoom: 1 });
  let sel = $state<{ kind: 'item' | 'link'; id: string } | null>(null);
  let linkFrom = $state<string | null>(null);
  let tagsOpen = $state(false);
  let lit = $state<string[]>([]);
  let addQ = $state('');
  let tagDraft = $state('');
  let newTag = $state({ name: '', group: '' });
  let canvas: HTMLDivElement;
  let addEl: HTMLInputElement;

  onMount(() => {
    try {
      const v = JSON.parse(localStorage.getItem(VIEW_KEY) || 'null');
      if (v && Number.isFinite(v.x) && Number.isFinite(v.y) && v.zoom > 0) view = v;
    } catch {}
  });
  $effect(() => {
    const v = $state.snapshot(view);
    try {
      localStorage.setItem(VIEW_KEY, JSON.stringify(v));
    } catch {}
  });

  const items = $derived(mapItems.list);
  const byId = $derived(Object.fromEntries(items.map((i) => [i.id, i])));
  const typeName = (t: string) => getDef(t)?.name ?? (t.startsWith('ext:') ? 'Extensão' : t);
  const info = (it: MapItem) => {
    const w = desk.widgets[it.widget];
    if (!w || w.gone) return { title: w ? `“${w.title}”` : 'Widget', sub: 'widget removido', gone: true, icon: 'x' };
    return { title: w.title, sub: `${deskName(deskOf(w))} · ${typeName(w.type)}`, gone: false, icon: getDef(w.type)?.icon ?? 'plug' };
  };
  const mapTags = $derived(tags.list.filter((t) => t.scope === 'mapa'));
  const groups = $derived.by(() => {
    const g = new Map<string, typeof mapTags>();
    for (const t of mapTags.slice().sort((a, b) => a.name.localeCompare(b.name))) {
      const k = t.groupName || '';
      g.set(k, [...(g.get(k) ?? []), t]);
    }
    return [...g].sort((a, b) => (a[0] ? (b[0] ? a[0].localeCompare(b[0]) : -1) : 1));
  });
  const colorOf = (it: MapItem) => it.tags.map((k) => tags.items[k]?.color).find(Boolean) ?? '';
  const dim = (it: MapItem) => lit.length > 0 && !it.tags.some((k) => lit.includes(k));

  const center = (it: MapItem) => ({ x: it.x + W / 2, y: it.y + H / 2 });

  /** Ligações automáticas: o widget de um item cita (direto ou por herança) o de outro. */
  const auto = $derived.by(() => {
    const out: { a: MapItem; b: MapItem; id: string }[] = [];
    for (const a of items) {
      const wa = desk.widgets[a.widget];
      if (!wa || wa.gone || !wa.mentions?.length) continue;
      for (const b of items) {
        if (a.id === b.id || a.widget === b.widget) continue;
        if (wa.mentions.some((m) => reaches(m, b.widget))) out.push({ a, b, id: `${a.id}>${b.id}` });
      }
    }
    return out;
  });
  const manual = $derived(mapLinks.list.filter((l) => byId[l.a] && byId[l.b]));

  /** Ponto na borda do retângulo do item, na direção do outro (para a ponta da seta). */
  function edge(from: MapItem, to: MapItem) {
    const p = center(from);
    const q = center(to);
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    if (!dx && !dy) return p;
    const t = Math.min((W / 2 + 4) / Math.abs(dx || 1e-9), (H / 2 + 4) / Math.abs(dy || 1e-9));
    return { x: p.x + dx * t, y: p.y + dy * t };
  }

  /* ---------------------------------------------------------- arrastar */
  function panStart(ev: PointerEvent) {
    if ((ev.target as HTMLElement).closest('.gm-item, .gm-link, .gm-panel, .gm-tags')) return;
    sel = null;
    const sx = ev.clientX - view.x;
    const sy = ev.clientY - view.y;
    canvas.setPointerCapture(ev.pointerId);
    const mv = (e: PointerEvent) => {
      view.x = e.clientX - sx;
      view.y = e.clientY - sy;
    };
    const up = () => {
      canvas.removeEventListener('pointermove', mv);
      canvas.removeEventListener('pointerup', up);
    };
    canvas.addEventListener('pointermove', mv);
    canvas.addEventListener('pointerup', up);
  }

  function itemDown(ev: PointerEvent, it: MapItem) {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    const el = ev.currentTarget as HTMLElement;
    const sx = ev.clientX;
    const sy = ev.clientY;
    const ox = it.x;
    const oy = it.y;
    let moved = false;
    el.setPointerCapture(ev.pointerId);
    const mv = (e: PointerEvent) => {
      const dx = (e.clientX - sx) / view.zoom;
      const dy = (e.clientY - sy) / view.zoom;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true;
      it.x = Math.round(ox + dx);
      it.y = Math.round(oy + dy);
    };
    const up = () => {
      el.removeEventListener('pointermove', mv);
      el.removeEventListener('pointerup', up);
      if (moved) mapItems.touch(it.id);
      else tap(it);
    };
    el.addEventListener('pointermove', mv);
    el.addEventListener('pointerup', up);
  }

  function tap(it: MapItem) {
    if (linkFrom && linkFrom !== it.id) {
      const dup = mapLinks.list.some((l) => (l.a === linkFrom && l.b === it.id) || (l.a === it.id && l.b === linkFrom));
      if (!dup) mapLinks.put({ id: uid(), a: linkFrom, b: it.id, updatedAt: Date.now() });
      linkFrom = null;
      sel = { kind: 'item', id: it.id };
      return;
    }
    sel = { kind: 'item', id: it.id };
  }

  function open(it: MapItem) {
    const w = desk.widgets[it.widget];
    if (!w) {
      toast('Este widget foi removido.');
      return;
    }
    mapView.open = false;
    void goTo(it.widget);
  }

  function wheel(ev: WheelEvent) {
    ev.preventDefault();
    if (ev.ctrlKey) zoomAt(ev.deltaY < 0 ? 1.1 : 1 / 1.1, ev.clientX, ev.clientY);
    else {
      view.x -= ev.deltaX;
      view.y -= ev.deltaY;
    }
  }
  function zoomAt(f: number, cx?: number, cy?: number) {
    const r = canvas.getBoundingClientRect();
    const px = (cx ?? r.left + r.width / 2) - r.left;
    const py = (cy ?? r.top + r.height / 2) - r.top;
    const z = Math.min(2.5, Math.max(0.3, view.zoom * f));
    view.x = px - ((px - view.x) * z) / view.zoom;
    view.y = py - ((py - view.y) * z) / view.zoom;
    view.zoom = z;
  }
  function fit() {
    if (!items.length) {
      view = { x: 40, y: 40, zoom: 1 };
      return;
    }
    const r = canvas.getBoundingClientRect();
    const x0 = Math.min(...items.map((i) => i.x));
    const y0 = Math.min(...items.map((i) => i.y));
    const x1 = Math.max(...items.map((i) => i.x + W));
    const y1 = Math.max(...items.map((i) => i.y + H));
    const z = Math.min(1.4, Math.max(0.3, Math.min((r.width - 80) / (x1 - x0 || 1), (r.height - 80) / (y1 - y0 || 1))));
    view = { zoom: z, x: (r.width - (x1 - x0) * z) / 2 - x0 * z, y: (r.height - (y1 - y0) * z) / 2 - y0 * z };
  }

  /* ---------------------------------------------- acrescentar widgets */
  function addInput() {
    const r = addEl.getBoundingClientRect();
    openPicker(addEl, { x: r.left, y: r.bottom + 2 }, addQ, null, (id) => {
      addQ = '';
      const has = items.find((i) => i.widget === id);
      if (has) {
        sel = { kind: 'item', id: has.id };
        toast('Este widget já está no mapa.');
        return;
      }
      const c = canvas.getBoundingClientRect();
      const { x, y } = freeSpot((c.width / 2 - view.x) / view.zoom - W / 2, (c.height / 2 - view.y) / view.zoom - H / 2);
      const it: MapItem = { id: uid(), widget: id, x, y, tags: [], updatedAt: Date.now() };
      mapItems.put(it);
      sel = { kind: 'item', id: it.id };
    });
  }

  /** Lugar livre mais perto de (cx, cy), em anéis de uma grade, sem cobrir outro item. */
  function freeSpot(cx: number, cy: number) {
    const GX = W + 30;
    const GY = H + 34;
    const free = (x: number, y: number) => items.every((o) => Math.abs(o.x - x) >= W + 12 || Math.abs(o.y - y) >= H + 12);
    for (let r = 0; r < 12; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = Math.round(cx + dx * GX);
          const y = Math.round(cy + dy * GY);
          if (free(x, y)) return { x, y };
        }
      }
    }
    return { x: Math.round(cx), y: Math.round(cy) };
  }

  /* ------------------------------------------------------------ itens */
  const selItem = $derived(sel?.kind === 'item' ? byId[sel.id] : undefined);
  const selLink = $derived(sel?.kind === 'link' ? mapLinks.items[sel.id] : undefined);

  function unmap(it: MapItem) {
    for (const l of mapLinks.list) if (l.a === it.id || l.b === it.id) mapLinks.remove(l.id);
    mapItems.remove(it.id);
    sel = null;
  }

  function addItemTag(it: MapItem) {
    const [name, group] = tagDraft.split('/').map((s) => s.trim());
    const t = tagByName(name ?? '', 'mapa', group ?? '');
    tagDraft = '';
    if (!t || it.tags.includes(t.id)) return;
    it.tags = [...it.tags, t.id];
    mapItems.touch(it.id);
  }
  function dropItemTag(it: MapItem, k: string) {
    it.tags = it.tags.filter((x) => x !== k);
    mapItems.touch(it.id);
  }

  /* ------------------------------------------------------------- tags */
  function createTag(ev: SubmitEvent) {
    ev.preventDefault();
    const t = tagByName(newTag.name, 'mapa', newTag.group.trim());
    if (t && newTag.group.trim() && !t.groupName) {
      t.groupName = newTag.group.trim().slice(0, 40);
      tags.touch(t.id);
    }
    newTag = { name: '', group: newTag.group };
  }
  async function deleteTag(k: string) {
    const t = tags.items[k];
    if (!t || t.fixed) return;
    const r = await ask(`Apagar a tag “${t.name}”?`, 'Ela sai de todos os itens do mapa.', [['y', 'Apagar', 'danger'], ['', 'Cancelar']]);
    if (r !== 'y') return;
    for (const it of items) if (it.tags.includes(k)) dropItemTag(it, k);
    lit = lit.filter((x) => x !== k);
    tags.remove(k);
  }
  const editTag = (k: string, patch: { name?: string; groupName?: string; color?: string }) => {
    const t = tags.items[k];
    if (!t) return;
    Object.assign(t, patch);
    tags.touch(k);
  };

  function keys(ev: KeyboardEvent) {
    if ((ev.target as HTMLElement).closest('input, textarea, select')) return;
    if (ev.key === 'Escape') {
      linkFrom = null;
      sel = null;
    } else if ((ev.key === 'Delete' || ev.key === 'Backspace') && selLink) {
      mapLinks.remove(selLink.id);
      sel = null;
    }
  }
</script>

<svelte:document onkeydown={keys} />

<main class="gmap">
  <div class="gm-bar">
    <b class="gm-title"><Icon name="globe" /> Mapa global</b>
    <input
      class="inp gm-add"
      type="text"
      placeholder="Acrescentar widget ao mapa…"
      aria-label="Acrescentar widget ao mapa"
      bind:this={addEl}
      bind:value={addQ}
      oninput={addInput}
      onfocus={addInput}
      onblur={() => queueMicrotask(() => closePicker(addEl))}
      onkeydown={(e) => { if (pickerKey(e, addEl)) e.preventDefault(); }}
    />
    <button class="btn" type="button" aria-pressed={!!linkFrom} disabled={!selItem && !linkFrom} title="Ligar o item escolhido a outro" onclick={() => (linkFrom = linkFrom ? null : (selItem?.id ?? null))}>Ligar</button>
    <span class="sp"></span>
    <button class="btn" type="button" aria-pressed={tagsOpen} onclick={() => (tagsOpen = !tagsOpen)}>Tags</button>
    <button class="btn" type="button" aria-label="Diminuir" onclick={() => zoomAt(1 / 1.2)}>−</button>
    <button class="btn" type="button" aria-label="Aumentar" onclick={() => zoomAt(1.2)}>+</button>
    <button class="btn" type="button" onclick={fit}>Centralizar</button>
  </div>

  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="gm-canvas" bind:this={canvas} onpointerdown={panStart} onwheel={wheel}>
    <div class="gm-layer" style="transform:translate({view.x}px,{view.y}px) scale({view.zoom})">
      <svg class="gm-svg" aria-hidden="true">
        <defs>
          <marker id="gm-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="currentColor" /></marker>
        </defs>
        {#each auto as l (l.id)}
          {@const p = edge(l.a, l.b)}{@const q = edge(l.b, l.a)}
          <line class="gm-auto" x1={p.x} y1={p.y} x2={q.x} y2={q.y} marker-end="url(#gm-arrow)"><title>Ligação automática: uma menção entre os widgets</title></line>
        {/each}
      </svg>
      <svg class="gm-svg gm-svg-top">
        {#each manual as l (l.id)}
          {@const a = byId[l.a]}{@const b = byId[l.b]}{@const p = edge(a, b)}{@const q = edge(b, a)}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <g class="gm-link" class:sel={sel?.kind === 'link' && sel.id === l.id} role="button" tabindex="-1" aria-label="Ligação" onpointerdown={(e) => e.stopPropagation()} onclick={() => (sel = { kind: 'link', id: l.id })}>
            <line class="hit" x1={p.x} y1={p.y} x2={q.x} y2={q.y} />
            <line class="vis" x1={p.x} y1={p.y} x2={q.x} y2={q.y} />
          </g>
        {/each}
      </svg>
      {#each items as it (it.id)}
        {@const f = info(it)}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
          class="gm-item"
          class:sel={sel?.kind === 'item' && sel.id === it.id}
          class:gone={f.gone}
          class:dim={dim(it)}
          class:from={linkFrom === it.id}
          data-id={it.id}
          style="left:{it.x}px;top:{it.y}px;width:{W}px;height:{H}px;{colorOf(it) ? `border-left-color:${colorOf(it)}` : ''}"
          title="Dois cliques abrem o widget na mesa dele"
          onpointerdown={(e) => itemDown(e, it)}
          ondblclick={() => open(it)}
        >
          <span class="gm-ico"><Icon name={f.icon} /></span>
          <span class="gm-t">{f.title}</span>
          <span class="gm-s">{f.sub}</span>
        </div>
      {/each}
    </div>
    {#if !items.length}
      <div class="empty-desk">O mapa global está vazio. Acrescente widgets de qualquer mesa pelo campo acima.</div>
    {/if}
    {#if linkFrom}
      <div class="gm-hint">Clique no item de destino da ligação. Esc cancela.</div>
    {/if}

    {#if selItem}
      {@const f = info(selItem)}
      <div class="gm-panel" role="group" aria-label="Item escolhido">
        <b>{f.title}</b><small>{f.sub}</small>
        <div class="row">
          <button class="btn pri" type="button" disabled={f.gone && !desk.widgets[selItem.widget]} onclick={() => open(selItem)}>Abrir</button>
          <button class="btn" type="button" onclick={() => (linkFrom = selItem.id)}>Ligar a…</button>
          <button class="btn" type="button" onclick={() => unmap(selItem)}>Tirar do mapa</button>
        </div>
        <div class="dw-tags">
          {#each selItem.tags as k (k)}
            {#if tags.items[k]}<span class="tag">#{tags.items[k].name}<button type="button" aria-label="Tirar a tag {tags.items[k].name}" onclick={() => dropItemTag(selItem, k)}>×</button></span>{/if}
          {/each}
          <input class="inp dw-tag-in" list="gm-tags" maxlength="81" placeholder="+ tag (ou tag / grupo)" aria-label="Acrescentar tag ao item" bind:value={tagDraft} onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addItemTag(selItem); } }} />
        </div>
      </div>
    {:else if selLink}
      <div class="gm-panel" role="group" aria-label="Ligação escolhida">
        <b>Ligação feita à mão</b>
        <div class="row"><button class="btn" type="button" onclick={() => { mapLinks.remove(selLink.id); sel = null; }}>Apagar ligação</button></div>
        <small>As ligações tracejadas vêm das menções entre widgets e só somem quando a menção some.</small>
      </div>
    {/if}

    {#if tagsOpen}
      <div class="gm-tags" role="group" aria-label="Tags do mapa">
        <b>Tags do mapa</b>
        <small>Clique numa tag para destacar os itens que a têm.</small>
        {#each groups as [g, list] (g)}
          <div class="menu-h">{g || 'Sem grupo'}</div>
          {#each list as t (t.id)}
            <div class="gm-tag">
              <input type="color" aria-label="Cor de {t.name}" value={t.color || '#2b45c4'} onchange={(e) => editTag(t.id, { color: e.currentTarget.value })} />
              <button type="button" class="tag" class:on={lit.includes(t.id)} aria-pressed={lit.includes(t.id)} onclick={() => (lit = lit.includes(t.id) ? lit.filter((x) => x !== t.id) : [...lit, t.id])}>#{t.name}</button>
              <input class="inp gm-grp" type="text" maxlength="40" placeholder="grupo" aria-label="Grupo de {t.name}" value={t.groupName} onchange={(e) => editTag(t.id, { groupName: e.currentTarget.value.trim() })} />
              {#if !t.fixed}<button class="hb" type="button" aria-label="Apagar a tag {t.name}" onclick={() => deleteTag(t.id)}><Icon name="trash" /></button>{/if}
            </div>
          {/each}
        {:else}
          <p class="empty">Nenhuma tag ainda.</p>
        {/each}
        <form class="row" onsubmit={createTag}>
          <input class="inp" type="text" maxlength="40" placeholder="Nova tag" aria-label="Nome da nova tag" bind:value={newTag.name} />
          <input class="inp gm-grp" type="text" maxlength="40" placeholder="grupo" aria-label="Grupo da nova tag" bind:value={newTag.group} />
          <button class="btn" type="submit" disabled={!newTag.name.trim()}>Criar</button>
        </form>
      </div>
    {/if}
  </div>
  <datalist id="gm-tags">{#each mapTags as t (t.id)}<option value={t.name}></option>{/each}</datalist>
</main>
