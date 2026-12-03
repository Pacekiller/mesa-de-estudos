<script lang="ts">
  import type { AnnotRec } from '../core/account.svelte';
  import type { PdfLib, PDFDocumentProxy } from './pdfjs';
  import { HL_ALPHA, PEN_SIZE, strokePath, type Tool } from './annot';
  import { autoSkips } from '../tts/skips.svelte';
  import { voiceCfg } from '../tts/voice.svelte';
  /** Imagem que cobre esta fração da página (ou mais): página escaneada. */
  const SCANNED = 0.85;

  /**
   * Uma página do leitor: canvas (desenhado só quando está perto da vista), camada de texto
   * (seleção) e as anotações por cima. Coordenadas das anotações em frações da página.
   */
  let {
    lib,
    pdf,
    index,
    size,
    scale,
    visible,
    annots,
    tool,
    color,
    readonly = false,
    openNote = $bindable(''),
    onink,
    onnote,
    onerase,
    onnotetext,
    ondelete,
    speak = null,
    voice = false,
    readItems = [],
    ontoggleskip,
    night = null
  }: {
    lib: PdfLib;
    pdf: PDFDocumentProxy;
    index: number;
    size: { w: number; h: number };
    scale: number;
    visible: boolean;
    annots: AnnotRec[];
    tool: Tool;
    color: string;
    readonly?: boolean;
    openNote?: string;
    onink: (page: number, points: number[][], pen: 'pencil' | 'pen') => void;
    onnote: (page: number, x: number, y: number) => void;
    onerase: (page: number, x: number, y: number) => void;
    onnotetext: (id: string, text: string) => void;
    ondelete: (id: string) => void;
    /** Frase lida em voz alta nesta página: intervalo de itens de texto (um <span> por item). */
    speak?: { first: number; last: number } | null;
    /** Barra de voz aberta: mostra o que a leitura pula (esmaecido) e aceita a correção. */
    voice?: boolean;
    /** Itens pulados automaticamente que a pessoa devolveu à leitura. */
    readItems?: number[];
    ontoggleskip?: (page: number, items: number[], read: boolean) => void;
    /** Modo noturno (0.8.0): o fundo da página e o quanto inverter; null = normal. */
    night?: { color: string; invert: number } | null;
  } = $props();

  // O que a voz pula nesta página: esmaecido; o que foi devolvido à leitura, sublinhado.
  let groups: number[][] = [];
  $effect(() => {
    void drawn;
    const on = voice && rendered && !!textDiv;
    void voiceCfg.skipHead;
    void voiceCfg.skipNotes;
    const read = new Set(readItems);
    const div = textDiv;
    if (!div) return;
    for (const el of div.querySelectorAll('.tts-skip, .tts-keep')) el.classList.remove('tts-skip', 'tts-keep');
    if (!on) return;
    let alive = true;
    void autoSkips(pdf, index + 1).then(({ auto, groups: g }) => {
      if (!alive || !textDiv) return;
      groups = g;
      const spans = new Map([...textDiv.querySelectorAll<HTMLElement>('span[data-i]')].map((e) => [Number(e.dataset.i), e]));
      for (const [i, why] of auto) {
        const el = spans.get(i);
        if (!el) continue;
        el.classList.add(read.has(i) ? 'tts-keep' : 'tts-skip');
        el.title = read.has(i) ? 'Lido em voz alta (clique para voltar a pular)' : `Pulado na leitura em voz alta (${WHY[why]}); clique para ler`;
      }
    });
    return () => {
      alive = false;
    };
  });
  const WHY = { head: 'cabeçalho ou rodapé', pageno: 'número de página', note: 'nota de rodapé', callout: 'chamada de nota', artifact: 'marcado como cabeçalho' } as const;

  function skipClick(ev: MouseEvent) {
    if (!voice || readonly || !ontoggleskip) return;
    const el = (ev.target as HTMLElement).closest<HTMLElement>('.tts-skip, .tts-keep');
    const sel = window.getSelection();
    if (!el || !textDiv || (sel && !sel.isCollapsed)) return;
    const i = Number(el.dataset.i ?? -1);
    if (i < 0) return;
    const g = groups.find((x) => x.includes(i)) ?? [i];
    ontoggleskip(index + 1, g, el.classList.contains('tts-skip'));
  }

  let canvas = $state<HTMLCanvasElement>();
  /**
   * Modo noturno: a página é invertida por um filtro de CSS (o canvas não muda) e esta
   * camada repinta por cima, com as cores originais, as áreas das imagens que o pdf.js
   * informa (fotos e figuras não viram negativo).
   */
  let photo = $state<HTMLCanvasElement>();
  /** Áreas das imagens da página, em frações (x, y, largura, altura). */
  let imgs = $state<number[][]>([]);
  /** Página escaneada (uma imagem cobre quase tudo): no noturno, ela fica como é. */
  let scanned = $state(false);
  let textDiv = $state<HTMLDivElement>();
  let box = $state<HTMLDivElement>();
  let live = $state<number[][] | null>(null);
  let rendered = $state(false);
  /** Conta as vezes que a camada de texto foi desenhada (o zoom a refaz, sem os realces). */
  let drawn = $state(0);

  // Destaca a frase lida em voz alta (de novo a cada vez que a camada de texto é redesenhada).
  $effect(() => {
    const sp = speak;
    void drawn;
    if (!rendered || !textDiv) return;
    for (const el of textDiv.querySelectorAll('.tts-on')) el.classList.remove('tts-on');
    if (!sp) return;
    for (const el of textDiv.querySelectorAll<HTMLElement>('span[data-i]')) {
      const i = Number(el.dataset.i);
      if (i >= sp.first && i <= sp.last) el.classList.add('tts-on');
    }
  });
  const W = $derived(size.w * scale);
  const H = $derived(size.h * scale);
  const drawing = $derived(!readonly && (tool === 'pencil' || tool === 'pen' || tool === 'note' || tool === 'erase'));

  let task: { cancel: () => void } | null = null;
  let text: { cancel: () => void } | null = null;
  let seq = 0;

  async function render(s: number) {
    const my = ++seq;
    task?.cancel();
    text?.cancel();
    const page = await pdf.getPage(index + 1);
    if (my !== seq || !canvas || !textDiv) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vp = page.getViewport({ scale: s * dpr });
    canvas.width = Math.floor(vp.width);
    canvas.height = Math.floor(vp.height);
    const t = page.render({ canvas, viewport: vp, recordImages: true } as Parameters<typeof page.render>[0]);
    task = t;
    textDiv.replaceChildren();
    const tl = new lib.TextLayer({ textContentSource: page.streamTextContent(), container: textDiv, viewport: page.getViewport({ scale: s }) });
    text = tl;
    try {
      await Promise.all([t.promise, tl.render()]);
      // Cada <span> leva o índice do item de texto do pdf.js: itens vazios não viram <span>,
      // então a posição na camada não bate com o índice (a voz e as correções usam o índice).
      tl.textDivs.forEach((d, i) => (d.dataset.i = String(i)));
      if (my === seq) paintPhotos(page);
      if (my === seq) {
        rendered = true;
        drawn++;
      }
    } catch {
      // cancelado (mudou o zoom ou saiu da vista)
    }
  }

  /** Áreas das imagens (pdf.js 6: page.imageCoordinates, 6 números por imagem, em frações). */
  function imageRects(page: any): number[][] {
    const c: ArrayLike<number> | null = page.imageCoordinates ?? null;
    const out: number[][] = [];
    for (let i = 0; c && i + 5 < c.length; i += 6) {
      // três cantos do paralelogramo; o quarto é p1 + p2 - p0
      const xs = [c[i], c[i + 2], c[i + 4], c[i + 2] + c[i + 4] - c[i]];
      const ys = [c[i + 1], c[i + 3], c[i + 5], c[i + 3] + c[i + 5] - c[i + 1]];
      const x0 = Math.max(0, Math.min(...xs)), x1 = Math.min(1, Math.max(...xs));
      const y0 = Math.max(0, Math.min(...ys)), y1 = Math.min(1, Math.max(...ys));
      if (x1 - x0 > 0.002 && y1 - y0 > 0.002) out.push([x0, y0, x1 - x0, y1 - y0]);
    }
    return out;
  }

  /** Copia as áreas das imagens do canvas da página para a camada das fotos. */
  function paintPhotos(page: any) {
    imgs = imageRects(page);
    scanned = imgs.some((r) => r[2] * r[3] >= SCANNED);
    if (!photo || !canvas) return;
    photo.width = imgs.length && !scanned ? canvas.width : 0;
    photo.height = imgs.length && !scanned ? canvas.height : 0;
    if (!photo.width) return;
    const ctx = photo.getContext('2d');
    if (!ctx) return;
    const W = canvas.width, H = canvas.height;
    for (const [x, y, w, h] of imgs) {
      // arredonda para dentro: a borda da imagem não leva junto o branco da página
      const sx = Math.ceil(x * W), sy = Math.ceil(y * H);
      const sw = Math.floor((x + w) * W) - sx, sh = Math.floor((y + h) * H) - sy;
      if (sw > 0 && sh > 0) ctx.drawImage(canvas, sx, sy, sw, sh, sx, sy, sw, sh);
    }
  }

  function clear() {
    ++seq;
    task?.cancel();
    text?.cancel();
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    if (photo) {
      photo.width = 0;
      photo.height = 0;
    }
    textDiv?.replaceChildren();
    rendered = false;
  }

  // Desenha quando entra na vista e a cada zoom (com uma pausa curta para não redesenhar a
  // cada passo do zoom); limpa quando sai, para não guardar centenas de canvas na memória.
  $effect(() => {
    const s = scale;
    if (!visible) {
      clear();
      return;
    }
    const id = setTimeout(() => void render(s), rendered ? 140 : 0);
    return () => clearTimeout(id);
  });
  $effect(() => () => clear());

  const at = (ev: PointerEvent | MouseEvent): [number, number] => {
    const r = box!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height))];
  };

  function down(ev: PointerEvent) {
    if (!drawing || ev.button > 0) return;
    const [x, y] = at(ev);
    if (tool === 'note') {
      ev.preventDefault();
      onnote(index + 1, x, y);
      return;
    }
    if (tool === 'erase') {
      ev.preventDefault();
      onerase(index + 1, x, y);
      return;
    }
    ev.preventDefault();
    (ev.currentTarget as Element).setPointerCapture(ev.pointerId);
    live = [[x, y, ev.pointerType === 'pen' ? ev.pressure || 0.5 : 0.5]];
  }
  function move(ev: PointerEvent) {
    if (!live) return;
    if (tool === 'erase' && ev.buttons) return;
    const [x, y] = at(ev);
    live = [...live, [x, y, ev.pointerType === 'pen' ? ev.pressure || 0.5 : 0.5]];
  }
  function up() {
    if (!live) return;
    const pts = live;
    live = null;
    if (tool === 'pencil' || tool === 'pen') onink(index + 1, pts, tool);
  }

  const notes = $derived(annots.filter((a) => a.kind === 'note'));
</script>

<div class="pg" class:night={!!night} class:scanned={!!night && scanned} bind:this={box} data-page={index + 1} style="width:{W}px;height:{H}px;--scale-factor:{scale};--total-scale-factor:{scale};--user-unit:1;--night-bg:{night?.color ?? '#fff'};--night-inv:{night?.invert ?? 0}">
  <canvas bind:this={canvas} class="page" style="width:{W}px;height:{H}px" aria-hidden="true"></canvas>
  <canvas bind:this={photo} class="photo" style="width:{W}px;height:{H}px" aria-hidden="true"></canvas>
  {#if !rendered && visible}<div class="loading">Página {index + 1}…</div>{/if}
  <svg class="marks" width={W} height={H} viewBox="0 0 {W} {H}" aria-hidden="true">
    {#each annots as a (a.id)}
      {#if a.kind === 'highlight'}
        <g class="hl" fill={a.color} fill-opacity={HL_ALPHA}>
          {#each a.data.rects ?? [] as r, i (i)}<rect x={r[0] * W} y={r[1] * H} width={r[2] * W} height={r[3] * H} rx="1.5" />{/each}
        </g>
      {:else if a.kind === 'ink'}
        {#each a.data.strokes ?? [] as s, i (i)}
          <path class="ink" d={strokePath(s, W, H, (a.data.size ?? PEN_SIZE.pencil) * scale, a.data.pen ?? 'pencil')} fill={a.color} fill-opacity={a.data.pen === 'pencil' ? 0.85 : 1} />
        {/each}
      {/if}
    {/each}
    {#if live}<path class="ink" d={strokePath(live, W, H, PEN_SIZE[tool === 'pen' ? 'pen' : 'pencil'] * scale, tool === 'pen' ? 'pen' : 'pencil', false)} fill={color} fill-opacity={tool === 'pencil' ? 0.85 : 1} />{/if}
  </svg>
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="textLayer" bind:this={textDiv} onclick={skipClick}></div>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="draw" class:on={drawing} class:erase={tool === 'erase'} class:note={tool === 'note'} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={() => (live = null)}></div>
  {#each notes as n (n.id)}
    <button
      class="nt"
      type="button"
      style="left:{(n.data.x ?? 0) * W}px;top:{(n.data.y ?? 0) * H}px;background:{n.color}"
      aria-label={`Nota: ${n.text || '(vazia)'}`}
      title={n.text || 'Nota vazia'}
      onclick={(e) => { e.stopPropagation(); if (tool === 'erase' && !readonly) ondelete(n.id); else openNote = openNote === n.id ? '' : n.id; }}
    >✎</button>
    {#if openNote === n.id}
      <div class="ntbox" style="left:{Math.min((n.data.x ?? 0) * W + 14, W - 230)}px;top:{(n.data.y ?? 0) * H + 10}px">
        {#if readonly}
          <p>{n.text || 'Nota vazia'}</p>
        {:else}
          <!-- svelte-ignore a11y_autofocus -->
          <textarea class="inp" rows="4" aria-label="Texto da nota" autofocus value={n.text} oninput={(e) => onnotetext(n.id, e.currentTarget.value)} onkeydown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); openNote = ''; } }}></textarea>
          <div class="row">
            <button class="btn" type="button" onclick={() => (openNote = '')}>Fechar</button>
            <button class="btn danger" type="button" onclick={() => { ondelete(n.id); openNote = ''; }}>Excluir</button>
          </div>
        {/if}
      </div>
    {/if}
  {/each}
</div>

<style>
  .pg { position: relative; margin: 0 auto 12px; background: #fff; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25); }
  canvas { position: absolute; inset: 0; display: block; }
  .photo { display: none; }
  .marks :global(.hl) { mix-blend-mode: multiply; }

  /* Modo noturno (0.8.0): branco vira o fundo escolhido, preto vira claro; as tonalidades
     voltam ao lugar com hue-rotate. As fotos são repintadas por cima, sem filtro. */
  .pg.night { background: var(--night-bg); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.6); }
  .pg.night .page { filter: invert(var(--night-inv)) hue-rotate(180deg); }
  .pg.night .photo { display: block; }
  .pg.night.scanned { background: #fff; }
  .pg.night.scanned .page { filter: none; }
  .pg.night.scanned .photo { display: none; }
  .pg.night .loading { color: #777; }
  /* Anotações: o marca-texto clareia em vez de escurecer; a caneta inverte (preta fica clara). */
  .pg.night:not(.scanned) .marks :global(.hl) { mix-blend-mode: screen; }
  .pg.night:not(.scanned) .marks :global(.ink) { filter: invert(1) hue-rotate(180deg); }
  .pg.night:not(.scanned) :global(.textLayer .tts-skip) { background: rgba(0, 0, 0, 0.6); }
  .loading { position: absolute; inset: 0; display: grid; place-items: center; color: #999; font-size: 12px; }
  .marks { position: absolute; inset: 0; pointer-events: none; z-index: 1; }
  .draw { position: absolute; inset: 0; z-index: 3; display: none; touch-action: none; }
  .draw.on { display: block; cursor: crosshair; }
  .draw.erase { cursor: cell; }
  .draw.note { cursor: copy; }
  .nt { position: absolute; z-index: 4; transform: translate(-50%, -50%); width: 20px; height: 20px; padding: 0; border: 1px solid rgba(0, 0, 0, 0.45); border-radius: 4px; font-size: 11px; line-height: 1; color: #222; cursor: pointer; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3); }
  .ntbox { position: absolute; z-index: 6; width: 220px; padding: 8px; background: var(--panel); color: var(--ink); border: 1px solid var(--line); border-radius: 8px; box-shadow: var(--shadow); display: flex; flex-direction: column; gap: 6px; }
  .ntbox p { margin: 0; font-size: 12.5px; white-space: pre-wrap; }
  .ntbox textarea { font-size: 12.5px; resize: vertical; }

  /* Camada de texto do pdf.js (seleção), adaptada de pdfjs-dist/web/pdf_viewer.css */
  .pg :global(.textLayer) { position: absolute; inset: 0; z-index: 2; overflow: clip; opacity: 1; line-height: 1; text-align: initial; letter-spacing: normal; word-spacing: normal; text-size-adjust: none; -webkit-text-size-adjust: none; forced-color-adjust: none; transform-origin: 0 0; caret-color: CanvasText; --min-font-size: 1; --text-scale-factor: calc(var(--total-scale-factor) * var(--min-font-size)); --min-font-size-inv: calc(1 / var(--min-font-size)); }
  .pg :global(.textLayer :is(span, br)) { color: transparent; position: absolute; white-space: pre; cursor: text; transform-origin: 0% 0%; user-select: text; -webkit-user-select: text; }
  .pg :global(.textLayer > :not(.markedContent)), .pg :global(.textLayer .markedContent span:not(.markedContent)) { z-index: 1; --font-height: 0; font-size: calc(var(--text-scale-factor) * var(--font-height)); --scale-x: 1; --rotate: 0deg; transform: rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv)); }
  .pg :global(.textLayer .markedContent) { display: contents; }
  .pg :global(.textLayer span[role='img']) { user-select: none; -webkit-user-select: none; cursor: default; }
  .pg :global(.textLayer ::selection) { background: rgba(0, 0, 255, 0.25); background: color-mix(in srgb, AccentColor, transparent 50%); color: transparent; }
  .pg :global(.textLayer br::selection) { background: transparent; }
  .pg :global(.textLayer .tts-skip) { background: rgba(255, 255, 255, 0.62); cursor: pointer; }
  .pg :global(.textLayer .tts-keep) { box-shadow: inset 0 -2px 0 color-mix(in srgb, var(--accent) 70%, transparent); cursor: pointer; }
  .pg :global(.textLayer .tts-on) { background: color-mix(in srgb, var(--accent) 28%, transparent); border-radius: 2px; }
  .pg :global(.textLayer .endOfContent) { display: block; position: absolute; inset: 100% 0 0; z-index: 0; cursor: default; user-select: none; -webkit-user-select: none; }
  .pg :global(.textLayer.selecting .endOfContent) { top: 0; }
</style>
