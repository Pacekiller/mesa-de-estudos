<script lang="ts">
  import type { Snippet } from 'svelte';
  import { doiUrl } from '../bib/bibtex';
  import { abrirLink } from '../core/abrir';
  import Icon from '../ui/Icon.svelte';
  import { annots, refs, type AnnotRec } from '../core/account.svelte';
  import { copyAbnt } from '../bib/cite';
  import { saveBlob, uid } from '../core/util';
  import { COLORS, COLOR_NAMES, exportAnnotated, hits, mergeRects, PEN_SIZE, type Tool } from './annot';
  import { openPdf, pdfjs, type OpenedPdf, type PdfLib } from './pdfjs';
  import PdfPage from './PdfPage.svelte';
  import VoiceBar from '../tts/VoiceBar.svelte';
  import { checkModel, engineNow, model, narr, release, resetPages, start as startVoice, voiceCfg, type Position } from '../tts/voice.svelte';
  import ContextMenu, { type Item } from './ContextMenu.svelte';
  import { sendExcerpt, type Target } from '../desk/sendTo.svelte';
  import { copyText } from '../core/clipboard';
  import { desk } from '../core/desk.svelte';
  import { toast } from '../ui/dialogs.svelte';
  import { onDestroy, onMount } from 'svelte';
  import { NIGHT_BG, doneTip, night, nightByTheme, nightOn, setFollow, setNightBg, takeTip, toggleNight } from './night.svelte';
  import { comboFor, matches } from '../core/shortcuts.svelte';

  /**
   * Leitor de PDF (etapa 5, fase 5): páginas com texto selecionável, zoom, destaque, lápis,
   * caneta, notas e borracha. As anotações ficam à parte do arquivo (coleção annots, chave
   * `doc`) e só entram no PDF em "Exportar anotado".
   */
  let {
    blob,
    doc,
    name = 'documento.pdf',
    page = $bindable(1),
    readonly = false,
    onpages,
    actions
  }: {
    blob: Blob;
    /** Chave das anotações: a referência (PDF da bibliografia) ou o arquivo. */
    doc: string;
    name?: string;
    page?: number;
    readonly?: boolean;
    onpages?: (n: number) => void;
    actions?: Snippet;
  } = $props();

  /** PDF de uma referência da Bibliografia: dá para copiar a referência ABNT. */
  const citeRef = $derived(readonly ? undefined : refs.items[doc]);
  const refDoi = $derived(doiUrl(citeRef?.fields.doi ?? ''));

  const GAP = 12;
  let lib = $state<PdfLib | null>(null);
  let opened = $state<OpenedPdf | null>(null);
  let sizes = $state<{ w: number; h: number }[]>([]);
  let err = $state('');
  let scroller = $state<HTMLDivElement>();
  let fit = $state(true);
  let zoom = $state(1);
  let width = $state(600);
  let tool = $state<Tool>('select');
  let color = $state(COLORS[0]);
  let listOpen = $state(false);
  let full = $state(false);
  let openNote = $state('');
  let hasSel = $state(false);
  let busy = $state('');
  let top = $state(0);
  let viewH = $state(600);
  let pageInput = $state('1');
  /** Ponto de leitura (página e fração dela no topo da vista): mantido quando o zoom muda. */
  let anchor = { page: 1, rel: 0 };
  /** Anotações criadas nesta sessão, para desfazer. */
  let made = $state<string[]>([]);

  const maxW = $derived(Math.max(1, ...sizes.map((s) => s.w)));
  const scale = $derived(Math.max(0.25, Math.min(5, fit ? (width - 2 * GAP) / maxW : zoom)));
  const offsets = $derived.by(() => {
    const out: number[] = [];
    let y = GAP;
    for (const s of sizes) {
      out.push(y);
      y += s.h * scale + GAP;
    }
    return out;
  });
  const visible = $derived.by(() => {
    const v = new Set<number>();
    offsets.forEach((o, i) => {
      const h = sizes[i].h * scale;
      if (o + h > top - 900 && o < top + viewH + 900) v.add(i);
    });
    return v;
  });
  const mine = $derived(annots.list.filter((a) => a.doc === doc && a.kind !== 'skip'));
  /** Correções da voz (0.7.0): por página, os itens que voltam a ser lidos. */
  const skipFix = $derived.by(() => {
    const m: Record<number, AnnotRec> = {};
    for (const a of annots.list) if (a.doc === doc && a.kind === 'skip') m[a.page] = a;
    return m;
  });
  const adjust = (pg: number) => skipFix[pg]?.data.read ?? [];

  /** Clique num item esmaecido: volta a ser lido; clique de novo: volta a ser pulado. */
  function toggleSkip(pg: number, items: number[], read: boolean) {
    if (readonly) return;
    const cur = new Set(skipFix[pg]?.data.read ?? []);
    for (const i of items) {
      if (read) cur.add(i);
      else cur.delete(i);
    }
    const old = skipFix[pg];
    if (!cur.size) {
      if (old) annots.remove(old.id);
    } else if (old) {
      old.data = { read: [...cur].sort((a, b) => a - b) };
      annots.touch(old.id);
    } else {
      const now = Date.now();
      annots.put({ id: uid(), doc, page: pg, kind: 'skip', color: '#888888', data: { read: [...cur].sort((a, b) => a - b) }, text: '', createdAt: now, updatedAt: now });
    }
    resetPages();
    toast(read ? 'Este trecho volta a ser lido em voz alta neste PDF.' : 'Este trecho volta a ser pulado na leitura em voz alta.');
  }
  const byPage = $derived.by(() => {
    const m: Record<number, AnnotRec[]> = {};
    for (const a of mine.slice().sort((x, y) => x.createdAt - y.createdAt)) (m[a.page] ??= []).push(a);
    return m;
  });

  // Abre o documento (e fecha o anterior).
  $effect(() => {
    const b = blob;
    let cancelled = false;
    let mine: OpenedPdf | null = null;
    err = '';
    opened = null;
    sizes = [];
    (async () => {
      try {
        lib = await pdfjs();
        mine = await openPdf(b);
        if (cancelled) return void mine.close();
        const list: { w: number; h: number }[] = [];
        for (let i = 1; i <= mine.doc.numPages; i++) {
          const vp = (await mine.doc.getPage(i)).getViewport({ scale: 1 });
          list.push({ w: vp.width, h: vp.height });
          if (cancelled) return void mine.close();
        }
        sizes = list;
        opened = mine;
        onpages?.(list.length);
        // volta à página onde a leitura parou (a âncora segura a posição quando a largura,
        // e com ela o zoom "Ajustar", for medida)
        anchor = { page: Math.min(Math.max(1, page || 1), list.length), rel: 0 };
        requestAnimationFrame(() => goto(anchor.page, false));
      } catch (e) {
        err = e instanceof Error && /password/i.test(e.message) ? 'Este PDF tem senha; a Mesa ainda não abre PDFs protegidos.' : 'Não foi possível abrir este PDF.';
      }
    })();
    return () => {
      cancelled = true;
      void mine?.close();
    };
  });

  // Largura disponível (para "Ajustar à largura").
  $effect(() => {
    if (!scroller) return;
    const ro = new ResizeObserver(() => {
      width = scroller!.clientWidth;
      viewH = scroller!.clientHeight;
    });
    ro.observe(scroller);
    return () => ro.disconnect();
  });

  let raf = 0;
  /** Rolagem feita pelo próprio leitor: não conta como leitura (o destino já está em `page`). */
  let auto = false;
  function onScroll() {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (!scroller || !offsets.length) return;
      top = scroller.scrollTop;
      viewH = scroller.clientHeight;
      if (auto) return;
      const mid = top + viewH / 3;
      let p = 1;
      for (let i = 0; i < offsets.length; i++) if (offsets[i] <= mid) p = i + 1;
      anchor = { page: p, rel: Math.max(0, (top - offsets[p - 1]) / (sizes[p - 1].h * scale)) };
      if (p !== page) page = p;
      pageInput = String(p);
    });
  }

  let autoTimer: ReturnType<typeof setTimeout> | undefined;
  function scrollTo(y: number, smooth: boolean) {
    if (!scroller) return;
    auto = true;
    clearTimeout(autoTimer);
    scroller.scrollTo({ top: y, behavior: smooth ? 'smooth' : 'auto' });
    // a rolagem suave dura um pouco; depois disso, a rolagem volta a ser da pessoa
    autoTimer = setTimeout(() => (auto = false), smooth ? 600 : 80);
  }

  function goto(p: number, smooth = true) {
    if (!scroller || !offsets.length) return;
    const n = Math.min(Math.max(1, Math.round(p) || 1), offsets.length);
    anchor = { page: n, rel: 0 };
    scrollTo(offsets[n - 1] - GAP / 2, smooth);
    page = n;
    pageInput = String(n);
  }

  // Zoom (ou largura) mudou: volta ao mesmo ponto de leitura.
  $effect(() => {
    void scale;
    const a = anchor;
    if (!scroller || !offsets.length) return;
    const y = offsets[a.page - 1] + a.rel * sizes[a.page - 1].h * scale - (a.rel ? 0 : GAP / 2);
    if (Math.abs(scroller.scrollTop - y) > 2) scrollTo(y, false);
  });

  function setZoom(z: number | 'fit') {
    if (z === 'fit') fit = true;
    else {
      fit = false;
      zoom = Math.max(0.25, Math.min(5, z));
    }
  }

  /* ---------------------------------------------------------- anotações */

  function add(a: Omit<AnnotRec, 'id' | 'createdAt' | 'updatedAt' | 'doc'>): string {
    const id = uid();
    const now = Date.now();
    annots.put({ ...a, id, doc, createdAt: now, updatedAt: now });
    made.push(id);
    return id;
  }

  /** Transforma a seleção de texto atual em destaque(s), um por página. */
  function highlightSelection() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !scroller) return false;
    const range = sel.getRangeAt(0);
    if (!scroller.contains(range.commonAncestorContainer)) return false;
    const pages = [...scroller.querySelectorAll<HTMLElement>('.pg')].map((el) => ({ el, r: el.getBoundingClientRect(), n: Number(el.dataset.page) }));
    const per: Record<number, number[][]> = {};
    for (const r of range.getClientRects()) {
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const pg = pages.find((p) => cx >= p.r.left && cx <= p.r.right && cy >= p.r.top && cy <= p.r.bottom);
      if (!pg) continue;
      (per[pg.n] ??= []).push([(r.left - pg.r.left) / pg.r.width, (r.top - pg.r.top) / pg.r.height, r.width / pg.r.width, r.height / pg.r.height]);
    }
    const text = sel.toString().replace(/\s+/g, ' ').trim().slice(0, 8000);
    let first = true;
    for (const [n, rects] of Object.entries(per)) {
      const merged = mergeRects(rects);
      if (!merged.length) continue;
      add({ page: Number(n), kind: 'highlight', color, data: { rects: merged }, text: first ? text : '' });
      first = false;
    }
    sel.removeAllRanges();
    hasSel = false;
    return !first;
  }

  function pointerUp() {
    if (tool === 'highlight' && !readonly) setTimeout(highlightSelection, 0);
  }

  $effect(() => {
    const onSel = () => {
      const s = window.getSelection();
      hasSel = !!s && !s.isCollapsed && !!scroller && s.rangeCount > 0 && scroller.contains(s.getRangeAt(0).commonAncestorContainer);
    };
    document.addEventListener('selectionchange', onSel);
    return () => document.removeEventListener('selectionchange', onSel);
  });

  function ink(p: number, points: number[][], pen: 'pencil' | 'pen') {
    if (points.length < 1) return;
    // menos pontos: guarda 5 casas e descarta pontos quase repetidos
    const pts: number[][] = [];
    for (const q of points) {
      const r = [Math.round(q[0] * 1e5) / 1e5, Math.round(q[1] * 1e5) / 1e5, Math.round((q[2] ?? 0.5) * 100) / 100];
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(r[0] - last[0], r[1] - last[1]) > 0.0008) pts.push(r);
    }
    add({ page: p, kind: 'ink', color, data: { strokes: [pts], size: PEN_SIZE[pen], pen }, text: '' });
  }

  function note(p: number, x: number, y: number) {
    openNote = add({ page: p, kind: 'note', color, data: { x, y }, text: '' });
  }

  function erase(p: number, x: number, y: number) {
    const list = (byPage[p] ?? []).slice().reverse();
    const hit = list.find((a) => hits(a, x, y));
    if (hit) annots.remove(hit.id);
  }

  function noteText(id: string, text: string) {
    const a = annots.items[id];
    if (!a) return;
    a.text = text.slice(0, 8000);
    annots.touch(id);
  }

  function undo() {
    while (made.length) {
      const id = made.pop()!;
      if (annots.items[id]) {
        annots.remove(id);
        return;
      }
    }
  }

  async function exportPdf() {
    busy = 'Gerando o PDF anotado…';
    try {
      const out = await exportAnnotated(blob, mine);
      saveBlob(out, `${name.replace(/\.pdf$/i, '')} (anotado).pdf`);
      busy = '';
    } catch {
      busy = 'Não foi possível gerar o PDF anotado.';
    }
  }

  /* ------------------------------------------------------ modo noturno */

  const nightPage = $derived(nightOn() ? NIGHT_BG[night.bg] : null);
  let nightMenu = $state(false);
  let tip = $state(false);
  // Nas primeiras aberturas em que o noturno ligou sozinho (tema escuro), mostra onde desligar.
  onMount(() => {
    if (nightByTheme() && takeTip()) tip = true;
  });
  function nightClick() {
    toggleNight();
    if (tip) {
      tip = false;
      doneTip();
    }
  }
  $effect(() => {
    if (!nightMenu) return;
    const off = (e: Event) => {
      if (!(e.target as HTMLElement).closest('.night-wrap')) nightMenu = false;
    };
    document.addEventListener('pointerdown', off, true);
    return () => document.removeEventListener('pointerdown', off, true);
  });

  function keys(ev: KeyboardEvent) {
    const typing = (ev.target as HTMLElement)?.closest('input, textarea');
    if (matches(ev, 'pdf.night')) {
      ev.preventDefault();
      nightClick();
      return;
    }
    if (ev.key === 'Escape' && full && !typing) {
      ev.stopPropagation();
      full = false;
    } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z' && !typing && !readonly && made.length) {
      ev.preventDefault();
      undo();
    } else if ((ev.key === 'PageDown' || ev.key === 'PageUp') && !typing) {
      ev.preventDefault();
      goto(page + (ev.key === 'PageDown' ? 1 : -1));
    }
  }

  /* ------------------------------------------------- leitura em voz alta */

  const owner = uid();
  let voiceOpen = $state(false);
  const speaking = $derived(narr.owner === owner ? narr.cur : null);

  /** Onde começar: o trecho selecionado no PDF, ou o começo da página atual. */
  function startAt(): Position {
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.rangeCount && scroller?.contains(sel.getRangeAt(0).startContainer)) {
      let n: Node | null = sel.getRangeAt(0).startContainer;
      while (n && !(n instanceof HTMLElement && n.tagName === 'SPAN' && !n.classList.contains('markedContent'))) n = n.parentNode;
      const span = n as HTMLElement | null;
      const pg = span?.closest<HTMLElement>('.pg[data-page]');
      const layer = span?.closest('.textLayer');
      if (span && pg && layer) {
        const item = Number(span.dataset.i ?? -1);
        if (item >= 0) return { page: Number(pg.dataset.page), item };
      }
    }
    return { page };
  }

  /* --------------------------------------------- menu de contexto (0.7.0, M3) */

  /** Página e item do pdf.js de um nó dentro da camada de texto. */
  function itemOf(node: Node | null): { page: number; item: number } | null {
    let n: Node | null = node;
    while (n && !(n instanceof HTMLElement && n.tagName === 'SPAN' && !n.classList.contains('markedContent') && n.closest('.textLayer'))) n = n.parentNode;
    const span = n as HTMLElement | null;
    const pg = span?.closest<HTMLElement>('.pg[data-page]');
    const layer = span?.closest('.textLayer');
    if (!span || !pg || !layer) return null;
    const item = Number(span.dataset.i ?? -1);
    return item >= 0 ? { page: Number(pg.dataset.page), item } : null;
  }

  /** A seleção como intervalo (página e itens inicial e final) e como texto corrido. */
  interface Picked {
    from: { page: number; item: number };
    to: { page: number; item: number };
    text: string;
  }
  function picked(): Picked | null {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || !scroller) return null;
    const range = sel.getRangeAt(0);
    if (!scroller.contains(range.commonAncestorContainer)) return null;
    const from = itemOf(range.startContainer);
    const to = itemOf(range.endContainer) ?? from;
    if (!from || !to) return null;
    const text = sel
      .toString()
      .replace(/(\p{L})-\s*\n\s*(\p{Ll})/gu, '$1$2') // hifenização de fim de linha
      .replace(/\s+/g, ' ')
      .trim();
    return text ? { from, to, text: text.slice(0, 8000) } : null;
  }

  let menu = $state<{ x: number; y: number; items: Item[] } | null>(null);

  /** Lê a partir de uma posição (abre a barra de voz; sem a voz instalada, só a barra). */
  async function readFrom(at: Position) {
    voiceOpen = true;
    if (!opened) return;
    if (engineNow() === 'neural') {
      await checkModel();
      if (['missing', 'downloading', 'error', 'unknown'].includes(model.state)) {
        toast('Para ouvir, baixe ou importe a voz na barra de leitura (ou escolha a voz do sistema).');
        return;
      }
    }
    void startVoice({ owner, doc: opened.doc, at, adjust });
  }

  function near(): { x: number; y: number } | undefined {
    const id = scroller?.closest<HTMLElement>('section.w[data-id]')?.dataset.id;
    const w = id ? desk.widgets[id] : undefined;
    return w && !w.global ? { x: w.x + w.w, y: w.y } : undefined;
  }

  async function send(t: Exclude<Target, 'srs'>, p: Picked) {
    const pages = p.to.page - p.from.page + 1;
    if (pages > 2) toast(`A seleção cruza ${pages} páginas; o trecho vai inteiro, com a página onde começa.`);
    await sendExcerpt(t, p.text, { ref: citeRef ? doc : undefined, file: citeRef ? undefined : name, page: p.from.page }, near());
  }

  /**
   * O botão direito pode desfazer a seleção antes do menu abrir (clique entre duas linhas
   * dela, por exemplo): guarda a seleção no pointerdown e a usa se o clique caiu na área dela.
   */
  let rightPick: { p: Picked; box: DOMRect } | null = null;
  function rightDown(e: PointerEvent) {
    if (e.button !== 2) return;
    const p = picked();
    const sel = window.getSelection();
    rightPick = p && sel?.rangeCount ? { p, box: sel.getRangeAt(0).getBoundingClientRect() } : null;
  }

  function openMenu(x: number, y: number, pageHere: number) {
    let p = picked();
    if (!p && rightPick) {
      const b = rightPick.box;
      if (x >= b.left - 6 && x <= b.right + 6 && y >= b.top - 6 && y <= b.bottom + 6) p = rightPick.p;
    }
    rightPick = null;
    const items: Item[] = [];
    if (p) {
      if (!readonly) {
        items.push(
          { label: 'Enviar para Cards', hint: 'citação', run: () => void send('cards', p) },
          { label: 'Enviar para Nota adesiva', run: () => void send('sticky', p) },
          { label: 'Enviar para Caderno', hint: 'no fim', run: () => void send('notebook', p) }
        );
      }
      items.push(
        { label: 'Ler a seleção', sep: !readonly, run: () => void readFrom({ page: p.from.page, item: p.from.item, until: p.to }) },
        { label: 'Ler a partir daqui', run: () => void readFrom({ page: p.from.page, item: p.from.item }) }
      );
      if (!readonly && tool === 'select') items.push({ label: 'Destacar', sep: true, run: () => highlightSelection() });
      items.push({ label: 'Copiar', sep: readonly || tool !== 'select', hint: 'Ctrl+C', run: () => void copyText(p.text).then((ok) => toast(ok ? 'Trecho copiado.' : 'Não foi possível usar a área de transferência.')) });
    } else {
      items.push({ label: `Ler a partir da página ${pageHere}`, run: () => void readFrom({ page: pageHere }) });
    }
    menu = { x, y, items };
  }

  function contextMenu(e: MouseEvent) {
    if (e.shiftKey || !opened) return; // Shift + botão direito: o menu do navegador
    e.preventDefault();
    const pg = (e.target as HTMLElement).closest<HTMLElement>('.pg[data-page]');
    openMenu(e.clientX, e.clientY, pg ? Number(pg.dataset.page) : page);
  }

  function menuKey(e: KeyboardEvent) {
    if (!(e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) || !opened) return;
    e.preventDefault();
    const sel = window.getSelection();
    let r: DOMRect | undefined;
    if (sel && !sel.isCollapsed && sel.rangeCount) r = sel.getRangeAt(0).getBoundingClientRect();
    const box = r && r.width ? r : scroller!.getBoundingClientRect();
    openMenu(box.left + 8, r && r.width ? box.bottom + 4 : box.top + 40, page);
  }

  // Acompanha a leitura: vai para a página da frase e mantém a frase à vista.
  $effect(() => {
    const c = speaking;
    if (!c || !voiceCfg.follow || !scroller || !offsets.length) return;
    if (c.page !== page) goto(c.page);
    requestAnimationFrame(() => {
      const el = scroller?.querySelector<HTMLElement>(`.pg[data-page="${c.page}"] .tts-on`);
      if (!el || !scroller) return;
      const box = scroller.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      if (r.top < box.top + 40 || r.bottom > box.bottom - 40) scrollTo(scroller.scrollTop + r.top - box.top - box.height / 3, true);
    });
  });

  $effect(() => {
    void blob;
    return () => release(owner);
  });
  onDestroy(() => release(owner));

  const TOOLS: { id: Tool; label: string; icon: string }[] = [
    { id: 'select', label: 'Selecionar texto', icon: 'I' },
    { id: 'highlight', label: 'Destacar (selecione o texto)', icon: '▮' },
    { id: 'pencil', label: 'Lápis', icon: '✎' },
    { id: 'pen', label: 'Caneta', icon: '✒' },
    { id: 'note', label: 'Nota (clique na página)', icon: '🗩' },
    { id: 'erase', label: 'Borracha (clique na anotação)', icon: '⌫' }
  ];
  const kindLabel = (a: AnnotRec) => (a.kind === 'highlight' ? 'Destaque' : a.kind === 'note' ? 'Nota' : a.data.pen === 'pen' ? 'Caneta' : 'Lápis');
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="rdr" class:full onkeydown={keys}>
  <div class="tb" role="toolbar" aria-label="Leitor de PDF">
    <span class="grp">
      <button class="btn ic" type="button" aria-label="Página anterior" title="Página anterior (PgUp)" disabled={page <= 1} onclick={() => goto(page - 1)}>‹</button>
      <input class="inp pg-in" type="text" inputmode="numeric" aria-label="Página" bind:value={pageInput} onkeydown={(e) => { if (e.key === 'Enter') goto(Number(pageInput)); }} onblur={() => (pageInput = String(page))} />
      <span class="muted">/ {sizes.length || '…'}</span>
      <button class="btn ic" type="button" aria-label="Próxima página" title="Próxima página (PgDn)" disabled={page >= sizes.length} onclick={() => goto(page + 1)}>›</button>
    </span>
    <span class="grp">
      <button class="btn ic" type="button" aria-label="Diminuir" title="Diminuir" onclick={() => setZoom(scale / 1.2)}>−</button>
      <span class="muted zoom">{Math.round(scale * 100)}%</span>
      <button class="btn ic" type="button" aria-label="Aumentar" title="Aumentar" onclick={() => setZoom(scale * 1.2)}>+</button>
      <button class="btn" type="button" aria-pressed={fit} onclick={() => setZoom('fit')}>Ajustar</button>
    </span>
    {#if !readonly}
      <span class="grp" role="radiogroup" aria-label="Ferramenta">
        {#each TOOLS as t (t.id)}
          <button class="btn ic tool" type="button" role="radio" aria-checked={tool === t.id} aria-label={t.label} title={t.label} onclick={() => { tool = t.id; openNote = ''; }}>{t.icon}</button>
        {/each}
      </span>
      <span class="grp" role="radiogroup" aria-label="Cor">
        {#each COLORS as c (c)}
          <button class="sw" type="button" role="radio" aria-checked={color === c} aria-label={`Cor ${COLOR_NAMES[c]}`} title={COLOR_NAMES[c]} style="background:{c}" class:on={color === c} onclick={() => (color = c)}></button>
        {/each}
      </span>
      {#if hasSel && tool === 'select'}<button class="btn pri" type="button" onclick={highlightSelection}>Destacar seleção</button>{/if}
      <button class="btn" type="button" title="Desfazer a última anotação (Ctrl+Z)" disabled={!made.length} onclick={undo}>Desfazer</button>
    {/if}
    <button class="btn" type="button" aria-pressed={listOpen} onclick={() => (listOpen = !listOpen)}>Anotações ({mine.length})</button>
    <button class="btn" type="button" disabled={!opened || !!busy} onclick={exportPdf} title="Baixa uma cópia do PDF com as anotações">Exportar anotado</button>
    {#if citeRef}<button class="btn" type="button" onclick={() => citeRef && void copyAbnt([citeRef])} title="Copia a referência deste PDF no formato da ABNT (NBR 6023:2025)">Copiar ABNT</button>{/if}
    {#if refDoi}<button class="btn ic" type="button" aria-label="Abrir DOI" title={`Abrir a página do DOI deste PDF (${refDoi})`} onclick={() => void abrirLink(refDoi)}><Icon name="ext" /></button>{/if}
    <button class="btn" type="button" aria-pressed={voiceOpen} disabled={!opened} onclick={() => (voiceOpen = !voiceOpen)} title="Ler o PDF em voz alta">Ouvir</button>
    <span class="grp night-wrap">
      <button class="btn ic night-btn" type="button" aria-label="Modo noturno" aria-pressed={!!nightPage} title="{nightPage ? 'Modo noturno ligado: clique para o modo normal' : 'Modo normal: clique para o modo noturno'}{comboFor('pdf.night') ? ` (${comboFor('pdf.night')})` : ''}" onclick={nightClick}><Icon name={nightPage ? 'moon' : 'sun'} /></button>
      <button class="btn ic night-more" type="button" aria-label="Opções do modo noturno" aria-haspopup="menu" aria-expanded={nightMenu} onclick={() => (nightMenu = !nightMenu)}>▾</button>
      {#if nightMenu}
        <div class="night-menu" role="menu" aria-label="Modo noturno">
          <label class="nm-row"><input type="checkbox" checked={night.follow} onchange={(e) => setFollow(e.currentTarget.checked)} /> Seguir o tema do app <small class="muted">(liga com o tema escuro)</small></label>
          <div class="nm-h">Fundo no modo noturno</div>
          <label class="nm-row"><input type="radio" name="night-bg" checked={night.bg === 'gray'} onchange={() => setNightBg('gray')} /> <i class="nm-sw" style="background:#1E1E1E"></i> Cinza escuro</label>
          <label class="nm-row"><input type="radio" name="night-bg" checked={night.bg === 'black'} onchange={() => setNightBg('black')} /> <i class="nm-sw" style="background:#000"></i> Preto</label>
        </div>
      {/if}
      {#if tip}
        <div class="night-tip" role="status">
          <p>Modo noturno ligado pelo tema escuro. Clique no Sol para voltar ao normal.</p>
          <button class="btn" type="button" onclick={() => { tip = false; doneTip(); }}>Entendi</button>
        </div>
      {/if}
    </span>
    <button class="btn" type="button" aria-pressed={full} onclick={() => (full = !full)} title={full ? 'Sair da tela cheia (Esc)' : 'Tela cheia'}>{full ? 'Sair da tela cheia' : 'Tela cheia'}</button>
    {@render actions?.()}
  </div>
  {#if voiceOpen}
    <VoiceBar {owner} doc={opened?.doc ?? null} at={startAt} {adjust} hint={hasSel ? 'no trecho selecionado' : `no início da página ${page}`} onclose={() => (voiceOpen = false)} />
  {/if}
  {#if busy}<p class="busy" role="status">{busy} {#if !busy.endsWith('…')}<button class="linkbtn" type="button" onclick={() => (busy = '')}>ok</button>{/if}</p>{/if}

  <div class="body">
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="scroll" bind:this={scroller} onscroll={onScroll} onpointerup={pointerUp} oncontextmenu={contextMenu} onpointerdowncapture={rightDown} onkeydown={menuKey} tabindex="0" class:hl={tool === 'highlight'}>
      {#if err}
        <p class="err">{err}</p>
      {:else if !opened || !lib}
        <p class="muted wait">Abrindo o PDF…</p>
      {:else}
        {#each sizes as s, i (i)}
          <PdfPage
            {lib}
            pdf={opened.doc}
            index={i}
            size={s}
            {scale}
            visible={visible.has(i)}
            annots={byPage[i + 1] ?? []}
            {tool}
            {color}
            {readonly}
            bind:openNote
            onink={ink}
            onnote={note}
            onerase={erase}
            onnotetext={noteText}
            ondelete={(id) => annots.remove(id)}
            speak={speaking?.page === i + 1 ? speaking : null}
            voice={voiceOpen}
            readItems={skipFix[i + 1]?.data.read ?? []}
            ontoggleskip={toggleSkip}
            night={nightPage}
          />
        {/each}
      {/if}
    </div>
    {#if listOpen}
      <aside class="list" aria-label="Anotações">
        <div class="row between"><b>Anotações</b><button class="btn ic" type="button" aria-label="Fechar a lista" onclick={() => (listOpen = false)}>✕</button></div>
        {#each Object.entries(byPage).sort((a, b) => Number(a[0]) - Number(b[0])) as [p, list] (p)}
          <h5>Página {p}</h5>
          {#each list as a (a.id)}
            <div class="it">
              <button type="button" class="go" onclick={() => { goto(Number(p)); if (a.kind === 'note') openNote = a.id; }}>
                <i style="background:{a.color}"></i>
                <span><b>{kindLabel(a)}</b>{a.text ? `: ${a.text.slice(0, 140)}${a.text.length > 140 ? '…' : ''}` : ''}</span>
              </button>
              {#if !readonly}<button class="x" type="button" aria-label="Excluir anotação" title="Excluir" onclick={() => annots.remove(a.id)}>✕</button>{/if}
            </div>
          {/each}
        {:else}
          <p class="muted">Nenhuma anotação ainda. Use Destacar, Lápis, Caneta ou Nota.</p>
        {/each}
      </aside>
    {/if}
  </div>
</div>

{#if menu}
  <ContextMenu x={menu.x} y={menu.y} items={menu.items} onclose={() => (menu = null)} />
{/if}

<style>
  .rdr { display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--panel-2); }
  .rdr.full { position: fixed; inset: 0; z-index: 900; background: var(--panel-2); }
  .tb { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 6px 8px; background: var(--panel); border-bottom: 1px solid var(--line); }
  .grp { display: inline-flex; align-items: center; gap: 3px; }
  .night-wrap { position: relative; gap: 0; }
  .night-wrap .night-btn { border-top-right-radius: 0; border-bottom-right-radius: 0; }
  .night-wrap .night-more { min-width: 20px; border-left: 0; border-top-left-radius: 0; border-bottom-left-radius: 0; font-size: 10px; }
  .night-menu { position: absolute; top: calc(100% + 4px); right: 0; z-index: 30; width: 250px; padding: 8px; background: var(--panel); color: var(--ink); border: 1px solid var(--line); border-radius: 10px; box-shadow: var(--shadow); display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
  .nm-row { display: flex; align-items: center; gap: 6px; cursor: pointer; flex-wrap: wrap; }
  .nm-row small { width: 100%; padding-left: 22px; }
  .nm-h { font-size: 11px; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); margin-top: 6px; }
  .nm-sw { display: inline-block; width: 14px; height: 14px; border-radius: 3px; border: 1px solid var(--line); }
  .night-tip { position: absolute; top: calc(100% + 8px); right: 0; z-index: 31; width: 260px; padding: 10px 12px; background: var(--accent); color: var(--accent-ink); border-radius: 10px; box-shadow: var(--shadow); display: flex; flex-direction: column; gap: 8px; align-items: flex-end; font-size: 13px; }
  .night-tip p { margin: 0; align-self: stretch; }
  .night-tip::before { content: ''; position: absolute; top: -6px; right: 30px; width: 12px; height: 12px; background: var(--accent); transform: rotate(45deg); }
  .pg-in { width: 46px; text-align: center; padding: 4px; }
  .zoom { min-width: 42px; text-align: center; font-size: 12px; }
  .tool { font-size: 13px; }
  .tool[aria-checked='true'] { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
  .sw { width: 18px; height: 18px; border-radius: 50%; border: 2px solid transparent; padding: 0; cursor: pointer; box-shadow: 0 0 0 1px var(--line); }
  .sw.on { border-color: var(--ink); }
  .busy { margin: 0; padding: 4px 10px; font-size: 12.5px; }
  .body { flex: 1; display: flex; min-height: 0; }
  .scroll { flex: 1; overflow: auto; position: relative; outline: none; }
  .wait, .err { padding: 24px; text-align: center; }
  .err { color: var(--warn); }
  .list { width: 260px; flex: none; overflow: auto; border-left: 1px solid var(--line); background: var(--panel); padding: 8px; display: flex; flex-direction: column; gap: 4px; font-size: 12.5px; }
  .list h5 { margin: 8px 0 2px; font-size: 11.5px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em; }
  .it { display: flex; align-items: flex-start; gap: 4px; }
  .go { all: unset; flex: 1; display: flex; gap: 6px; cursor: pointer; padding: 3px 4px; border-radius: 6px; }
  .go:hover { background: var(--panel-2); }
  .go i { width: 10px; height: 10px; border-radius: 2px; flex: none; margin-top: 4px; }
  .x { border: none; background: none; color: var(--muted); cursor: pointer; }
  .between { justify-content: space-between; }
</style>
