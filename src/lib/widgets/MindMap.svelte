<script lang="ts">
  import { tick } from 'svelte';
  import { FILLS, STROKES, okColor, uid } from '../core/util';
  import Swatches from '../ui/Swatches.svelte';
  import { mentionable, pieces, plainCodec } from '../core/mentions.svelte';
  import MentionText from '../desk/MentionText.svelte';

  /** Edição no próprio balão: mostra os nomes das menções e guarda o código delas. */
  const codec = plainCodec();
  const plain = (s: string) => pieces(s).map((p) => p.text).join('');

  type Shape = 'round' | 'rect' | 'pill' | 'ellipse' | 'diamond' | 'hex';
  type Link = 'arrow' | 'both' | 'line' | 'dashed';
  type Node = { id: string; x: number; y: number; text: string; shape: Shape; color: string };
  type Edge = { id: string; a: string; b: string; color: string; style: Link };
  type Data = { nodes: Node[]; edges: Edge[]; pan: { x: number; y: number }; zoom: number };
  type Pt = { x: number; y: number };

  let { data }: { data: Data } = $props();

  const SHAPES: [Shape, string][] = [['round', 'Arredondado'], ['rect', 'Retângulo'], ['pill', 'Cápsula'], ['ellipse', 'Elipse'], ['diamond', 'Losango'], ['hex', 'Hexágono']];
  const LINKS: [Link, string][] = [['arrow', 'Seta →'], ['both', 'Seta dupla ↔'], ['line', 'Linha'], ['dashed', 'Tracejada →']];

  let sel = $state<{ kind: 'node' | 'edge'; id: string } | null>(null);
  let linking = $state(false);
  let editingId = $state<string | null>(null);
  let adding = $state(false);
  let form = $state({ text: '', parent: '', link: 'arrow' as Link, shape: 'round' as Shape, color: FILLS[2] });
  let sizes = $state<Record<string, { hw: number; hh: number }>>({});
  let view: HTMLDivElement;
  let nodesEl: HTMLDivElement;
  let lastTap = { id: '', t: 0 };

  const node = (id: string) => data.nodes.find((n) => n.id === id);
  const selNode = $derived(sel?.kind === 'node' ? node(sel.id) : undefined);
  const selEdge = $derived(sel?.kind === 'edge' ? data.edges.find((e) => e.id === sel!.id) : undefined);
  const stroke = (c: string) => (!c || c === 'ink' ? 'var(--ink)' : okColor(c, 'var(--ink)'));
  const shapeOf = (s: string) => (SHAPES.some((x) => x[0] === s) ? s : 'round');

  // Mede os balões depois de desenhados: as ligações encostam na borda de cada formato.
  function measure() {
    const next: typeof sizes = {};
    nodesEl?.querySelectorAll<HTMLElement>('.mm-node').forEach((el) => {
      next[el.dataset.id!] = { hw: el.offsetWidth / 2, hh: el.offsetHeight / 2 };
    });
    sizes = next;
  }
  $effect(() => {
    data.nodes.map((n) => n.text + n.shape);
    editingId;
    void tick().then(measure);
  });
  $effect(() => {
    void document.fonts?.ready.then(measure);
  });

  function anchor(a: Node, b: Node): Pt {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (!dx && !dy) return { x: a.x, y: a.y };
    const box = sizes[a.id];
    const hw = (box?.hw ?? 40) + 4;
    const hh = (box?.hh ?? 18) + 4;
    let t: number;
    if (a.shape === 'ellipse') t = 1 / Math.sqrt((dx / hw) ** 2 + (dy / hh) ** 2);
    else if (a.shape === 'diamond') t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
    else t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
    t = Math.min(t, 0.5);
    return { x: a.x + dx * t, y: a.y + dy * t };
  }
  function head(from: Pt, to: Pt) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const L = Math.hypot(dx, dy) || 1;
    const ux = dx / L;
    const uy = dy / L;
    const bx = to.x - ux * 12;
    const by = to.y - uy * 12;
    return `${to.x},${to.y} ${bx - uy * 5.5},${by + ux * 5.5} ${bx + uy * 5.5},${by - ux * 5.5}`;
  }
  const lines = $derived(
    data.edges.flatMap((e) => {
      const a = node(e.a);
      const b = node(e.b);
      if (!a || !b) return [];
      const p = anchor(a, b);
      const q = anchor(b, a);
      const heads = e.style === 'line' ? [] : e.style === 'both' ? [head(p, q), head(q, p)] : [head(p, q)];
      return [{ e, p, q, heads }];
    })
  );

  function freeSpot(parent?: Node): Pt {
    const far = (x: number, y: number) => data.nodes.every((n) => Math.hypot(n.x - x, n.y - y) > 96);
    if (parent) {
      for (let r = 190; r < 900; r += 110)
        for (let k = 0; k < 10; k++) {
          const ang = ((-30 + k * 36) * Math.PI) / 180;
          const x = Math.round(parent.x + Math.cos(ang) * r);
          const y = Math.round(parent.y + Math.sin(ang) * r * 0.75);
          if (far(x, y)) return { x, y };
        }
    }
    let x = Math.round(-data.pan.x / data.zoom);
    let y = Math.round(-data.pan.y / data.zoom);
    for (let i = 0; i < 40 && !far(x, y); i++) {
      x += 60;
      y += 44;
    }
    return { x, y };
  }

  function openAdd() {
    form = { ...form, text: '', parent: selNode?.id ?? '' };
    adding = true;
  }
  function submitAdd(ev: SubmitEvent) {
    ev.preventDefault();
    const text = form.text.trim();
    if (!text) return;
    const parent = node(form.parent);
    const n: Node = { id: uid(), ...freeSpot(parent), text, shape: form.shape, color: form.color };
    data.nodes.push(n);
    if (parent) data.edges.push({ id: uid(), a: parent.id, b: n.id, color: 'ink', style: form.link });
    sel = { kind: 'node', id: n.id };
    adding = false;
  }

  function remove() {
    if (!sel) return;
    const id = sel.id;
    if (sel.kind === 'node') {
      data.nodes = data.nodes.filter((n) => n.id !== id);
      data.edges = data.edges.filter((e) => e.a !== id && e.b !== id);
    } else data.edges = data.edges.filter((e) => e.id !== id);
    sel = null;
  }
  function zoom(d: number) {
    data.zoom = Math.min(2, Math.max(0.4, +(data.zoom + d).toFixed(2)));
  }
  function center() {
    if (!data.nodes.length) {
      data.pan = { x: 0, y: 0 };
      return;
    }
    const xs = data.nodes.map((n) => n.x);
    const ys = data.nodes.map((n) => n.y);
    data.pan = {
      x: -((Math.min(...xs) + Math.max(...xs)) / 2) * data.zoom,
      y: -((Math.min(...ys) + Math.max(...ys)) / 2) * data.zoom
    };
  }

  function commitText(el: HTMLElement, n: Node) {
    n.text = codec.store(el.innerText.trim()) || 'Item';
    editingId = null;
  }
  function focusAll(el: HTMLElement) {
    el.focus();
    document.getSelection()?.selectAllChildren(el);
  }

  function down(ev: PointerEvent) {
    const t = ev.target as HTMLElement;
    if (t.closest('.mm-pop')) return;
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    const nEl = t.closest<HTMLElement>('.mm-node');
    const eEl = t.closest<SVGElement>('.mm-edge');
    if (nEl && nEl.dataset.id === editingId) return;
    if (document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable) document.activeElement.blur();

    let move: (dx: number, dy: number) => void;
    if (nEl) {
      const id = nEl.dataset.id!;
      const n = node(id)!;
      const now = Date.now();
      if (linking) {
        if (sel?.kind === 'node' && sel.id !== id) {
          data.edges.push({ id: uid(), a: sel.id, b: id, color: 'ink', style: 'arrow' });
          linking = false;
        }
        sel = { kind: 'node', id };
        return;
      }
      sel = { kind: 'node', id };
      // Dois toques seguidos no mesmo item: editar o texto.
      if (lastTap.id === id && now - lastTap.t < 380) {
        lastTap = { id: '', t: 0 };
        ev.preventDefault();
        editingId = id;
        return;
      }
      lastTap = { id, t: now };
      const ox = n.x;
      const oy = n.y;
      move = (dx, dy) => {
        n.x = Math.round(ox + dx / data.zoom);
        n.y = Math.round(oy + dy / data.zoom);
      };
    } else if (eEl) {
      sel = { kind: 'edge', id: eEl.dataset.id! };
      return;
    } else {
      sel = null;
      const ox = data.pan.x;
      const oy = data.pan.y;
      move = (dx, dy) => {
        data.pan.x = ox + dx;
        data.pan.y = oy + dy;
      };
    }
    const sx = ev.clientX;
    const sy = ev.clientY;
    let moved = false;
    try {
      view.setPointerCapture(ev.pointerId);
    } catch {}
    const mv = (e: PointerEvent) => {
      const dx = e.clientX - sx;
      const dy = e.clientY - sy;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true;
      move(dx, dy);
    };
    const up = () => {
      view.removeEventListener('pointermove', mv);
      view.removeEventListener('pointerup', up);
      view.removeEventListener('pointercancel', up);
      if (moved) lastTap = { id: '', t: 0 };
    };
    view.addEventListener('pointermove', mv);
    view.addEventListener('pointerup', up);
    view.addEventListener('pointercancel', up);
  }
</script>

<div class="mm">
  <div class="mm-bar">
    <button class="btn pri" type="button" title="Acrescentar item" onclick={openAdd}>+ Item</button>
    <button class="btn" type="button" aria-pressed={linking} title="Ligar dois itens existentes" onclick={() => (linking = !linking)}>Ligar</button>
    <span class="mm-ctx">
      {#if selNode}
        <select class="btn" aria-label="Formato do balão" bind:value={selNode.shape}>
          {#each SHAPES as [v, l]}<option value={v}>{l}</option>{/each}
        </select>
        <Swatches colors={FILLS} value={selNode.color} onpick={(c) => (selNode!.color = c)} />
        <button class="btn danger" type="button" onclick={remove}>Excluir</button>
      {:else if selEdge}
        <select class="btn" aria-label="Tipo de ligação" bind:value={selEdge.style}>
          {#each LINKS as [v, l]}<option value={v}>{l}</option>{/each}
        </select>
        <Swatches colors={STROKES} value={selEdge.color || 'ink'} onpick={(c) => (selEdge!.color = c)} />
        <button class="btn" type="button" title="Inverter direção" onclick={() => { const e = selEdge!; [e.a, e.b] = [e.b, e.a]; }}>⇄</button>
        <button class="btn danger" type="button" onclick={remove}>Excluir</button>
      {/if}
    </span>
    <span class="sp"></span>
    <button class="btn ic" type="button" aria-label="Diminuir zoom" onclick={() => zoom(-0.15)}>−</button>
    <button class="btn ic" type="button" aria-label="Aumentar zoom" onclick={() => zoom(0.15)}>+</button>
    <button class="btn" type="button" onclick={center}>Centralizar</button>
  </div>

  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="mm-view" bind:this={view} onpointerdown={down}>
    <div class="mm-layer" style="transform:translate({data.pan.x}px,{data.pan.y}px) scale({data.zoom})">
      <svg class="mm-svg">
        {#each lines as { e, p, q, heads } (e.id)}
          <g class="mm-edge" class:sel={sel?.kind === 'edge' && sel.id === e.id} data-id={e.id} style="color:{stroke(e.color)}">
            <line class="hit" x1={p.x} y1={p.y} x2={q.x} y2={q.y} />
            <line class="vis" x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke="currentColor" stroke-width="2" stroke-dasharray={e.style === 'dashed' ? '7 6' : undefined} />
            {#each heads as pts}<polygon fill="currentColor" points={pts} />{/each}
          </g>
        {/each}
      </svg>
      <div class="mm-nodes" bind:this={nodesEl}>
        {#each data.nodes as n (n.id)}
          <div class="mm-node" class:sel={sel?.kind === 'node' && sel.id === n.id} data-id={n.id} style="left:{n.x}px;top:{n.y}px">
            {#if editingId === n.id}
              <!-- svelte-ignore a11y_no_static_element_interactions -->
              <div
                class="mm-shape s-{shapeOf(n.shape)}"
                style="background:{okColor(n.color, FILLS[0])}"
                contenteditable="true"
                {@attach focusAll}
                oninput={measure}
                onblur={(e) => commitText(e.currentTarget, n)}
                onkeydown={(e) => { if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Escape') { e.preventDefault(); e.currentTarget.blur(); } }}
              >{codec.show(n.text)}</div>
            {:else}
              <div class="mm-shape s-{shapeOf(n.shape)}" style="background:{okColor(n.color, FILLS[0])}"><MentionText text={n.text} /></div>
            {/if}
          </div>
        {/each}
      </div>
    </div>
    <div class="mm-hint">
      {linking ? (selNode ? 'Agora clique no item de destino.' : 'Clique no item de origem.') : 'Dois cliques em um item para editar o texto. Arraste o fundo para mover o mapa.'}
    </div>

    {#if adding}
      <form class="mm-pop form" onsubmit={submitAdd}>
        <!-- svelte-ignore a11y_autofocus -->
        <label>Texto do item<input type="text" use:mentionable={{ get: () => form.text, set: (v) => (form.text = v) }} required maxlength="160" autofocus /></label>
        <label>Vincular a (opcional)
          <select bind:value={form.parent}>
            <option value="">— nenhum (item solto) —</option>
            {#each data.nodes as n (n.id)}<option value={n.id}>{plain(n.text).slice(0, 40)}</option>{/each}
          </select>
        </label>
        <label>Tipo de ligação
          <select bind:value={form.link}>{#each LINKS as [v, l]}<option value={v}>{l}</option>{/each}</select>
        </label>
        <label>Formato do balão
          <select bind:value={form.shape}>{#each SHAPES as [v, l]}<option value={v}>{l}</option>{/each}</select>
        </label>
        <div>
          <span style="font-size:12px;color:var(--muted)">Cor</span>
          <div class="swr">
            {#each FILLS as c, i}
              <label><input type="radio" bind:group={form.color} value={c} /><span style="background:{c}" title="Cor {i + 1}"></span></label>
            {/each}
          </div>
        </div>
        <div class="row">
          <button class="btn pri" type="submit">Adicionar</button>
          <button class="btn" type="button" onclick={() => (adding = false)}>Cancelar</button>
        </div>
      </form>
    {/if}
  </div>
</div>
