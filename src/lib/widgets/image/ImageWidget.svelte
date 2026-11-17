<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { addImage, imageUrl } from '../../core/files.svelte';
  import { uid } from '../../core/util';
  import { ask, toast } from '../../ui/dialogs.svelte';
  import RichText from '../../rich/RichText.svelte';
  import { HL_ALPHA, PEN_LABEL, TIP_LABEL, distance, render, type Pen, type Pt, type Stroke, type TextBox, type Tip } from './ink';
  import { exportPdf, exportPng, type ImageData } from './export';
  import type { WidgetRec } from '../../core/types';

  let { data, widget }: { data: ImageData; widget: WidgetRec } = $props();

  type Tool = Pen | 'text' | 'eraser' | 'hand';
  type Kind = Pen | 'text';

  /* ---------- ferramentas (lembradas neste dispositivo) ---------- */
  const PEN_KEY = 'mesa:canetas';
  const RECENT_KEY = 'mesa:cores-recentes';
  const SUGGESTED = ['#1F2430', '#D64545', '#2B6FD6', '#1F9D62', '#F2C230'];
  const FONTS: [string, string][] = [['IBM Plex Sans', 'Sem serifa'], ['Literata', 'Serifada'], ['Caveat', 'Manuscrita'], ['IBM Plex Mono', 'Monoespaçada']];
  const SIZES = [14, 18, 24, 32, 44, 60];

  const defaults = {
    tool: 'pencil' as Tool,
    tip: 'round' as Tip,
    colors: { pencil: '#1F2430', highlighter: '#F2C230', marker: '#2B6FD6', text: '#1F2430' } as Record<Kind, string>,
    sizes: { pencil: 2, highlighter: 18, marker: 6 } as Record<Pen, number>,
    font: 'IBM Plex Sans',
    fontSize: 24
  };
  function readPen() {
    try {
      const v = JSON.parse(localStorage.getItem(PEN_KEY) || 'null');
      if (v && typeof v === 'object') return { ...defaults, ...v, colors: { ...defaults.colors, ...v.colors }, sizes: { ...defaults.sizes, ...v.sizes } };
    } catch {}
    return structuredClone(defaults);
  }
  const pen = $state(readPen());
  let recent = $state<string[]>((() => {
    try {
      const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
      return Array.isArray(v) ? v.filter((c) => typeof c === 'string').slice(0, 6) : [];
    } catch {
      return [];
    }
  })());
  $effect(() => {
    const snap = JSON.stringify(pen);
    try {
      localStorage.setItem(PEN_KEY, snap);
    } catch {}
  });
  function remember(c: string) {
    if (SUGGESTED.includes(c.toUpperCase())) return;
    recent = [c, ...recent.filter((x) => x.toLowerCase() !== c.toLowerCase())].slice(0, 6);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
    } catch {}
  }

  /* ---------- imagem e vista ---------- */
  let url = $state<string | null>(null);
  let missing = $state(false);
  let view = $state<HTMLDivElement>();
  let root = $state<HTMLDivElement>();
  let picker = $state<HTMLInputElement>();
  let z = $state(1);
  let px = $state(0);
  let py = $state(0);
  let fitted = '';

  $effect(() => {
    const key = data.file;
    url = null;
    missing = false;
    if (!key) return;
    let timer: ReturnType<typeof setTimeout>;
    let dead = false;
    // Imagem que ainda não subiu de outro dispositivo: tenta de novo de tempos em tempos.
    const get = (wait: number) =>
      void imageUrl(key).then((u) => {
        if (dead || data.file !== key) return;
        url = u;
        missing = !u;
        if (!u) timer = setTimeout(() => get(Math.min(wait * 2, 120_000)), wait);
      });
    get(10_000);
    return () => {
      dead = true;
      clearTimeout(timer);
    };
  });

  function fit() {
    if (!view || !data.iw) return;
    const r = view.getBoundingClientRect();
    z = Math.min(r.width / data.iw, r.height / data.ih) * 0.96 || 1;
    px = (r.width - data.iw * z) / 2;
    py = (r.height - data.ih * z) / 2;
  }
  // Ajusta à área visível quando a imagem muda.
  $effect(() => {
    const k = `${data.file}:${data.iw}x${data.ih}`;
    if (data.file && view && k !== fitted) {
      fitted = k;
      void tick().then(fit);
    }
  });
  onMount(() => {
    const ro = new ResizeObserver(() => {
      if (z === 1 && px === 0) fit();
    });
    if (view) ro.observe(view);
    return () => ro.disconnect();
  });

  function zoomAt(f: number, cx?: number, cy?: number) {
    if (!view) return;
    const r = view.getBoundingClientRect();
    const x = cx ?? r.width / 2;
    const y = cy ?? r.height / 2;
    const nz = Math.max(0.05, Math.min(8, z * f));
    px = x - ((x - px) * nz) / z;
    py = y - ((y - py) * nz) / z;
    z = nz;
  }
  function wheel(ev: WheelEvent) {
    if (!data.file) return;
    ev.preventDefault();
    const r = view!.getBoundingClientRect();
    if (ev.ctrlKey || ev.metaKey) zoomAt(Math.exp(-ev.deltaY * 0.0022), ev.clientX - r.left, ev.clientY - r.top);
    else {
      px -= ev.shiftKey ? ev.deltaY : ev.deltaX;
      py -= ev.shiftKey ? 0 : ev.deltaY;
    }
  }

  /* ---------- desfazer ---------- */
  let past = $state<string[]>([]);
  let future = $state<string[]>([]);
  const snapshot = () => JSON.stringify({ strokes: $state.snapshot(data.strokes), texts: $state.snapshot(data.texts) });
  function commit() {
    past = [...past.slice(-79), snapshot()];
    future = [];
  }
  function restore(s: string) {
    const v = JSON.parse(s);
    data.strokes = v.strokes;
    data.texts = v.texts;
  }
  function undo() {
    if (!past.length) return;
    future = [...future, snapshot()];
    restore(past[past.length - 1]);
    past = past.slice(0, -1);
  }
  function redo() {
    if (!future.length) return;
    past = [...past, snapshot()];
    restore(future[future.length - 1]);
    future = future.slice(0, -1);
  }

  /* ---------- desenho ---------- */
  let cur = $state<Stroke | null>(null);
  let panning = $state<{ x: number; y: number; px: number; py: number } | null>(null);
  /** Arrastando a borracha; `erased` diz se esta passada já entrou no desfazer. */
  let erasing = false;
  let erased = false;
  let space = $state(false);

  const toImg = (ev: PointerEvent | MouseEvent): [number, number] => {
    const r = view!.getBoundingClientRect();
    return [(ev.clientX - r.left - px) / z, (ev.clientY - r.top - py) / z];
  };
  const kind = $derived<Kind>(pen.tool === 'pencil' || pen.tool === 'highlighter' || pen.tool === 'marker' ? pen.tool : 'text');

  function eraseAt(x: number, y: number) {
    const tol = 6 / z;
    const hit = data.strokes.filter((s) => distance(s, x, y) <= s.size / 2 + tol);
    if (!hit.length) return;
    if (!erased) {
      commit();
      erased = true;
    }
    const ids = new Set(hit.map((s) => s.id));
    data.strokes = data.strokes.filter((s) => !ids.has(s.id));
  }

  function down(ev: PointerEvent) {
    if (!data.file || (ev.target as HTMLElement).closest('.im-text')) return;
    active = null;
    (document.activeElement as HTMLElement | null)?.blur?.();
    root?.focus({ preventScroll: true });
    if (ev.pointerType === 'mouse' && ev.button !== 0 && ev.button !== 1) return;
    view!.setPointerCapture(ev.pointerId);
    if (ev.button === 1 || pen.tool === 'hand' || space) {
      panning = { x: ev.clientX, y: ev.clientY, px, py };
      return;
    }
    const [x, y] = toImg(ev);
    if (pen.tool === 'eraser') {
      erased = false;
      erasing = true;
      eraseAt(x, y);
      return;
    }
    if (pen.tool === 'text') {
      addText(x, y);
      return;
    }
    const p = pen.tool as Pen;
    const real = ev.pointerType === 'pen' && ev.pressure > 0;
    cur = {
      id: uid(),
      pen: p,
      ...(p === 'marker' ? { tip: pen.tip } : {}),
      color: pen.colors[p],
      size: +(pen.sizes[p] / z).toFixed(2),
      sim: !real,
      pts: [[+x.toFixed(1), +y.toFixed(1), real ? +ev.pressure.toFixed(2) : 0.5]]
    };
  }
  function move(ev: PointerEvent) {
    if (panning) {
      px = panning.px + ev.clientX - panning.x;
      py = panning.py + ev.clientY - panning.y;
      return;
    }
    if (pen.tool === 'eraser' && erasing) {
      const [x, y] = toImg(ev);
      eraseAt(x, y);
      return;
    }
    if (!cur) return;
    const evs = typeof ev.getCoalescedEvents === 'function' ? ev.getCoalescedEvents() : [ev];
    for (const e of evs.length ? evs : [ev]) {
      const [x, y] = toImg(e);
      const last = cur.pts[cur.pts.length - 1];
      if (Math.hypot(x - last[0], y - last[1]) * z < 1.2) continue;
      cur.pts.push([+x.toFixed(1), +y.toFixed(1), cur.sim ? 0.5 : +(e.pressure || 0.5).toFixed(2)] as Pt);
    }
  }
  function up() {
    panning = null;
    erasing = false;
    if (!cur) return;
    const s = $state.snapshot(cur) as Stroke;
    cur = null;
    commit();
    data.strokes = [...data.strokes, s];
    remember(s.color);
  }

  const paths = $derived(
    data.strokes.map((s) => ({ s, ...render(s) }))
  );
  const live = $derived(cur ? render(cur, false) : null);

  /* ---------- caixas de texto ---------- */
  let active = $state<string | null>(null);
  let fresh = $state<string | null>(null);
  const activeBox = $derived(data.texts.find((t) => t.id === active));

  function addText(x: number, y: number) {
    commit();
    const t: TextBox = {
      id: uid(), x: +x.toFixed(1), y: +y.toFixed(1), w: +(Math.max(160, 260) / z).toFixed(1), html: '',
      color: pen.colors.text, font: pen.font, size: +(pen.fontSize / z).toFixed(1)
    };
    data.texts = [...data.texts, t];
    fresh = t.id;
    active = t.id;
  }
  function removeText(id: string) {
    commit();
    data.texts = data.texts.filter((t) => t.id !== id);
    if (active === id) active = null;
  }
  function dragText(ev: PointerEvent, t: TextBox, mode: 'move' | 'width') {
    ev.preventDefault();
    ev.stopPropagation();
    const el = ev.currentTarget as HTMLElement;
    el.setPointerCapture(ev.pointerId);
    const sx = ev.clientX;
    const sy = ev.clientY;
    const o = { x: t.x, y: t.y, w: t.w };
    let moved = false;
    const mv = (e: PointerEvent) => {
      if (!moved) {
        commit();
        moved = true;
      }
      if (mode === 'move') {
        t.x = +(o.x + (e.clientX - sx) / z).toFixed(1);
        t.y = +(o.y + (e.clientY - sy) / z).toFixed(1);
      } else t.w = +Math.max(40 / z, o.w + (e.clientX - sx) / z).toFixed(1);
    };
    const end = () => {
      el.removeEventListener('pointermove', mv);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
    };
    el.addEventListener('pointermove', mv);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }
  /** Caixa que perdeu o foco vazia é descartada. */
  function editEnd(ev: FocusEvent, t: TextBox) {
    const box = ev.currentTarget as HTMLElement;
    setTimeout(() => {
      if (box.contains(document.activeElement)) return;
      if (fresh === t.id) fresh = null;
      if (!t.html.replace(/<[^>]*>/g, '').trim()) data.texts = data.texts.filter((x) => x.id !== t.id);
    }, 300);
  }
  function editStart(t: TextBox) {
    if (active !== t.id) {
      active = t.id;
      commit();
    }
  }

  /* ---------- cor, fonte e tamanho ---------- */
  const colorNow = $derived(activeBox ? activeBox.color : pen.colors[kind]);
  let hex = $state('');
  $effect(() => {
    hex = colorNow;
  });
  function setColor(c: string) {
    if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c)) return;
    if (activeBox) {
      commit();
      activeBox.color = c;
      pen.colors.text = c;
      remember(c);
    } else pen.colors[kind] = c;
  }
  function setFont(f: string) {
    pen.font = f;
    if (activeBox) {
      commit();
      activeBox.font = f;
    }
  }
  function setFontSize(n: number) {
    pen.fontSize = n;
    if (activeBox) {
      commit();
      activeBox.size = +(n / z).toFixed(1);
    }
  }
  const shownFontSize = $derived(activeBox ? Math.round(activeBox.size * z) : pen.fontSize);

  /* ---------- entrada da imagem ---------- */
  let dropping = $state(false);
  async function setImage(file: File) {
    if (data.file) {
      const r = await ask('Trocar a imagem?', 'Os traços e as caixas de texto continuam, nas mesmas posições.', [['y', 'Trocar', 'pri'], ['', 'Cancelar']]);
      if (r !== 'y') return;
    }
    try {
      const { key, w, h } = await addImage(file, file.name);
      commit();
      data.file = key;
      data.iw = w;
      data.ih = h;
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Não foi possível guardar a imagem.');
    }
  }
  function paste(ev: ClipboardEvent) {
    if ((ev.target as HTMLElement).closest('.ProseMirror, input, textarea')) return;
    const f = [...(ev.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/'));
    if (!f) return;
    ev.preventDefault();
    void setImage(f);
  }
  function drop(ev: DragEvent) {
    dropping = false;
    const f = [...(ev.dataTransfer?.files ?? [])].find((x) => x.type.startsWith('image/'));
    if (!f) return;
    ev.preventDefault();
    void setImage(f);
  }
  function picked(ev: Event) {
    const inp = ev.currentTarget as HTMLInputElement;
    const f = inp.files?.[0];
    inp.value = '';
    if (f) void setImage(f);
  }

  function keys(ev: KeyboardEvent) {
    if ((ev.target as HTMLElement).closest('.ProseMirror, input, textarea, select')) return;
    const k = ev.key.toLowerCase();
    if ((ev.ctrlKey || ev.metaKey) && k === 'z') {
      ev.preventDefault();
      if (ev.shiftKey) redo();
      else undo();
    } else if ((ev.ctrlKey || ev.metaKey) && k === 'y') {
      ev.preventDefault();
      redo();
    } else if (ev.key === ' ' && !space) {
      space = true;
      ev.preventDefault();
    }
  }

  /* ---------- exportar ---------- */
  let menu = $state(false);
  let busy = $state(false);
  async function exp(kind: 'png' | 'pdf') {
    menu = false;
    busy = true;
    try {
      const snap = $state.snapshot(data) as ImageData;
      if (kind === 'png') await exportPng(snap, widget.title);
      else await exportPdf(snap, widget.title);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Não foi possível exportar.');
    }
    busy = false;
  }

  const TOOLS: [Tool, string][] = [['pencil', 'Lápis'], ['highlighter', 'Marca-texto'], ['marker', 'Caneta'], ['text', 'Texto'], ['eraser', 'Borracha'], ['hand', 'Mover']];
  const cursor = $derived(pen.tool === 'hand' ? 'grab' : pen.tool === 'text' ? 'text' : pen.tool === 'eraser' ? 'cell' : 'crosshair');
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  class="im"
  bind:this={root}
  tabindex="0"
  role="group"
  aria-label="Imagem com anotações"
  onpaste={paste}
  onkeydown={keys}
  onkeyup={(e) => { if (e.key === ' ') space = false; }}
  ondragover={(e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); dropping = true; } }}
  ondragleave={() => (dropping = false)}
  ondrop={drop}
>
  <input bind:this={picker} type="file" accept="image/*" hidden onchange={picked} />
  {#if !data.file}
    <div class="im-empty" class:over={dropping}>
      <p><b>Cole uma imagem</b> (Ctrl+V com este widget selecionado), arraste um arquivo para cá ou escolha do computador.</p>
      <button class="btn pri" type="button" onclick={() => picker?.click()}>Escolher imagem</button>
    </div>
  {:else}
    <div class="im-bar" role="toolbar" aria-label="Ferramentas de anotação">
      <div class="im-tools">
        {#each TOOLS as [t, label] (t)}
          <button class="btn" type="button" aria-pressed={pen.tool === t} onclick={() => { pen.tool = t; active = null; }}>{label}</button>
        {/each}
        {#if pen.tool === 'marker'}
          <select class="btn" aria-label="Ponta da caneta" bind:value={pen.tip}>
            {#each Object.entries(TIP_LABEL) as [v, l] (v)}<option value={v}>{l}</option>{/each}
          </select>
        {/if}
      </div>
      <div class="im-tools">
        {#if pen.tool === 'pencil' || pen.tool === 'highlighter' || pen.tool === 'marker'}
          <label class="im-size" title="Espessura">
            <span class="sr">Espessura</span>
            <input type="range" min={pen.tool === 'highlighter' ? 6 : 1} max={pen.tool === 'highlighter' ? 60 : 30} bind:value={pen.sizes[pen.tool as Pen]} />
            <span class="im-dot" style="width:{Math.min(22, pen.sizes[pen.tool as Pen])}px;height:{Math.min(22, pen.sizes[pen.tool as Pen])}px;background:{pen.colors[kind]};opacity:{pen.tool === 'highlighter' ? HL_ALPHA + 0.2 : 1}"></span>
          </label>
        {:else if pen.tool === 'text' || activeBox}
          <select class="btn" aria-label="Fonte do texto" value={activeBox?.font ?? pen.font} onchange={(e) => setFont(e.currentTarget.value)}>
            {#each FONTS as [f, l] (f)}<option value={f}>{l}</option>{/each}
          </select>
          <select class="btn" aria-label="Tamanho do texto" value={shownFontSize} onchange={(e) => setFontSize(+e.currentTarget.value)}>
            {#if !SIZES.includes(shownFontSize)}<option value={shownFontSize}>{shownFontSize}</option>{/if}
            {#each SIZES as n (n)}<option value={n}>{n}</option>{/each}
          </select>
        {/if}
        {#if pen.tool !== 'eraser' && pen.tool !== 'hand' || activeBox}
          <span class="im-colors" role="group" aria-label="Cor">
            {#each SUGGESTED as c (c)}
              <button type="button" class="sw" class:on={colorNow.toLowerCase() === c.toLowerCase()} style="background:{c}" aria-label="Cor {c}" onclick={() => setColor(c)}></button>
            {/each}
            {#each recent as c (c)}
              <button type="button" class="sw recent" class:on={colorNow.toLowerCase() === c.toLowerCase()} style="background:{c}" aria-label="Cor recente {c}" onclick={() => setColor(c)}></button>
            {/each}
            <input class="inp im-hex" type="text" maxlength="7" aria-label="Cor em HEX" bind:value={hex} onchange={() => setColor(hex.trim())} />
            <input type="color" aria-label="Escolher na paleta" value={colorNow.length === 7 ? colorNow : '#000000'} onchange={(e) => setColor(e.currentTarget.value)} />
          </span>
        {/if}
      </div>
      <div class="im-tools">
        <button class="btn" type="button" title="Desfazer (Ctrl+Z)" aria-label="Desfazer" disabled={!past.length} onclick={undo}>↶</button>
        <button class="btn" type="button" title="Refazer (Ctrl+Y)" aria-label="Refazer" disabled={!future.length} onclick={redo}>↷</button>
        <span class="sep"></span>
        <button class="btn" type="button" aria-label="Diminuir zoom" onclick={() => zoomAt(1 / 1.25)}>−</button>
        <span class="im-zoom" aria-live="polite">{Math.round(z * 100)}%</span>
        <button class="btn" type="button" aria-label="Aumentar zoom" onclick={() => zoomAt(1.25)}>+</button>
        <button class="btn" type="button" onclick={fit}>Ajustar</button>
        <span class="sp"></span>
        <div class="im-more">
          <button class="btn" type="button" aria-haspopup="menu" aria-expanded={menu} disabled={busy} onclick={() => (menu = !menu)}>{busy ? 'Exportando…' : 'Imagem ▾'}</button>
          {#if menu}
            <div class="w-copy im-menu" role="menu">
              <button type="button" role="menuitem" onclick={() => { menu = false; picker?.click(); }}>Trocar imagem</button>
              <button type="button" role="menuitem" onclick={() => exp('png')}>Exportar PNG</button>
              <button type="button" role="menuitem" onclick={() => exp('pdf')}>Exportar PDF</button>
            </div>
          {/if}
        </div>
      </div>
    </div>

    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="im-view"
      class:over={dropping}
      bind:this={view}
      style="cursor:{panning ? 'grabbing' : space ? 'grab' : cursor}"
      onpointerdown={down}
      onpointermove={move}
      onpointerup={up}
      onpointercancel={up}
      onwheel={wheel}
    >
      <div class="im-stage" style="width:{data.iw}px;height:{data.ih}px;transform:translate({px}px,{py}px) scale({z})">
        {#if url}
          <img src={url} alt="" width={data.iw} height={data.ih} draggable="false" />
        {:else}
          <div class="im-missing">{missing ? 'Imagem ainda não disponível neste dispositivo: pode estar esperando subir de outro.' : 'Carregando…'}</div>
        {/if}
        <svg viewBox="0 0 {data.iw} {data.ih}" width={data.iw} height={data.ih} aria-hidden="true">
          <g opacity={HL_ALPHA}>
            {#each paths as p (p.s.id)}
              {#if p.s.pen === 'highlighter'}<path d={p.d} fill="none" stroke={p.s.color} stroke-width={p.s.size} stroke-linecap="butt" stroke-linejoin="round" />{/if}
            {/each}
            {#if cur && live && cur.pen === 'highlighter'}<path d={live.d} fill="none" stroke={cur.color} stroke-width={cur.size} stroke-linecap="butt" stroke-linejoin="round" />{/if}
          </g>
          {#each paths as p (p.s.id)}
            {#if p.s.pen !== 'highlighter'}<path d={p.d} fill={p.s.color} />{/if}
          {/each}
          {#if cur && live && cur.pen !== 'highlighter'}<path d={live.d} fill={cur.color} />{/if}
        </svg>
      </div>
      {#each data.texts as t (t.id)}
        <div
          class="im-text"
          class:active={active === t.id}
          style="left:{px + t.x * z}px;top:{py + t.y * z}px;width:{t.w * z}px;font-size:{t.size * z}px;font-family:'{t.font}';color:{t.color}"
          onfocusin={() => editStart(t)}
          onfocusout={(e) => editEnd(e, t)}
        >
          <button class="im-text-grip" type="button" title="Arraste para mover" aria-label="Mover caixa de texto" onpointerdown={(e) => dragText(e, t, 'move')}>⠿</button>
          <button class="im-text-del" type="button" title="Apagar caixa de texto" aria-label="Apagar caixa de texto" onclick={() => removeText(t.id)}>×</button>
          <RichText html={t.html} onchange={(h) => (t.html = h)} toolbar="text" placeholder="Texto" label="Texto da anotação" autofocus={fresh === t.id} cls="im-rt" />
          <span class="im-text-w" title="Arraste para mudar a largura" aria-hidden="true" onpointerdown={(e) => dragText(e, t, 'width')}></span>
        </div>
      {/each}
    </div>
  {/if}
</div>
