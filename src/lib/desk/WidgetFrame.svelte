<script lang="ts">
  import { untrack } from 'svelte';
  import type { WidgetRec } from '../core/types';
  import { getDef } from '../core/registry.svelte';
  import { awayFromOrigin, bringToFront, closeAndSave, closeGlobal, detachWidget, deskOf, duplicateWidget, globalReaders, pinWidget, hideHere, isRemoteEcho, isUntouched, placeOf, removeWidget, restoreWidget, sendToBack, setPermanent, setPlace, setToolsHidden, touch } from '../core/desk.svelte';
  import { comboFor, matches } from '../core/shortcuts.svelte';
  import { deskName, whereName } from '../core/desks.svelte';
  import { globalUi, MAX_GLOBAL_READERS, measureView } from '../global/global.svelte';
  import { heaviestReader } from '../global/readers';
  import { fmtBytes } from '../core/files.svelte';
  import { copyRich, copyText } from '../core/clipboard';
  import { backToDesk, canFloat, focusWindow, isFloating, openInWindow } from '../float/float.svelte';
  import { citersOf, expandMentions, goTo, offerHeirs } from '../core/mentions.svelte';
  import { snap } from '../core/util';
  import { ask, toast } from '../ui/dialogs.svelte';
  import Icon from '../ui/Icon.svelte';
  import { htmlToText, sanitize } from '../rich/convert';

  let { widget }: { widget: WidgetRec } = $props();
  const def = $derived(getDef(widget.type));
  const min = $derived(def?.min ?? { w: 180, h: 120 });
  /** Posição nesta mesa (um permanente fora da origem tem o ajuste próprio de cada mesa). */
  const p = $derived(placeOf(widget));
  const away = $derived(awayFromOrigin(widget));
  /** Aberto numa janela própria (app instalado): aqui fica só a ficha. */
  const inWindow = $derived(isFloating(widget.id));
  const windowable = $derived(canFloat() && !!def && !def.legacy && !widget.type.startsWith('ext:'));
  /** Destacado da mesa: fixo na tela, por cima de qualquer mesa. */
  const isGlobal = $derived(widget.global);
  let el: HTMLElement;

  /** Caixa na tela de um destacado, sempre com o título alcançável dentro da janela. */
  const box = $derived.by(() => {
    if (!isGlobal) return `left:${p.x}px;top:${p.y}px;width:${p.w}px;height:${p.h}px`;
    const v = globalUi.view;
    const w = Math.max(min.w, Math.min(p.w, v.w));
    const h = Math.max(min.h, Math.min(p.h, v.h));
    const x = Math.max(0, Math.min(p.x, v.w - Math.min(w, 120)));
    const y = Math.max(0, Math.min(p.y, v.h - 40));
    return `position:fixed;left:${x}px;top:${v.top + y}px;width:${w}px;height:${h}px`;
  });

  $effect(() => {
    if (isGlobal) measureView();
  });

  /** Destaca da mesa (no máximo três leitores; o de arquivo maior sai, com confirmação). */
  async function detach() {
    const others = globalReaders().filter((o) => o.id !== widget.id);
    if (others.length >= MAX_GLOBAL_READERS) {
      const out = await heaviestReader(others);
      if (!out) return;
      const r = await ask(
        'Limite de leitores destacados',
        `Já há ${MAX_GLOBAL_READERS} leitores destacados. Para destacar “${widget.title}”, “${out.w.title}”${out.size ? ` (o de arquivo maior, ${fmtBytes(out.size)})` : ''} será fechado.`,
        [['ok', `Fechar “${out.w.title}” e destacar`, 'pri'], ['', 'Cancelar']]
      );
      if (r !== 'ok') return;
      const how = closeGlobal(out.w.id);
      if (how === 'saved') toast(`“${out.w.title}” guardado na barra de widgets (☰), em ${getDef(out.w.type)?.name ?? 'Widget'}.`);
    }
    measureView();
    const r = el.getBoundingClientRect();
    detachWidget(widget.id, { x: r.left, y: r.top - globalUi.view.top, w: p.w, h: p.h });
    toast(`“${widget.title}” destacado: fica por cima de todas as mesas. ${comboFor('global.toggle') ? `${comboFor('global.toggle')} esconde e mostra.` : ''}`);
  }

  /** Fixa na mesa aberta, onde está na tela. */
  function pin() {
    const surface = document.querySelector<HTMLElement>('main.desk .surface');
    if (!surface) return;
    const s = surface.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    pinWidget(widget.id, { x: r.left - s.left, y: r.top - s.top });
    toast(`“${widget.title}” fixado na mesa “${deskName(widget.desk)}”.`);
  }

  let dragging = $state(false);
  /** Barra escondida mostrada por um momento (atalho), até o foco sair do widget. */
  let peek = $state(false);
  const toolsOff = $derived(!!def?.tools && widget.toolsHidden);
  const toolsTitle = $derived(
    toolsOff
      ? 'Mostrar a barra de ferramentas'
      : `Esconder a barra de ferramentas${comboFor('w.tools') ? ` (escondida, ${comboFor('w.tools')} mostra por um momento)` : ''}`
  );

  function toggleTools() {
    peek = false;
    setToolsHidden(widget.id, !widget.toolsHidden);
  }

  function leave(ev: FocusEvent) {
    const to = ev.relatedTarget as Node | null;
    if (!to || !(ev.currentTarget as HTMLElement).contains(to)) peek = false;
  }
  let renaming = $state(false);
  let titleEl: HTMLSpanElement;

  // Grava sozinho: qualquer mudança nos dados ou no título do widget marca-o como pendente.
  let first = true;
  $effect(() => {
    const snap = $state.snapshot(widget.data);
    const title = widget.title;
    if (first) {
      first = false;
      return;
    }
    // O que acabou de chegar de outro dispositivo não é alteração local.
    if (isRemoteEcho(widget.id, snap, title)) return;
    untrack(() => touch(widget.id));
  });

  /* ---------------------------------------------- maximizar (sem fixar) */

  type Rect = { x: number; y: number; w: number; h: number };
  /** Lugar de antes de maximizar; enquanto existe, o widget está maximizado. */
  const maxFrom = $derived(def?.maximizable ? (widget.data?.maxFrom as Rect | undefined) : undefined);

  function toggleMax() {
    if (maxFrom) {
      const r = maxFrom;
      delete widget.data.maxFrom;
      setPlace(widget, { x: r.x, y: r.y, w: r.w, h: r.h });
    } else {
      const m = 8;
      if (isGlobal) {
        measureView();
        const v = globalUi.view;
        widget.data.maxFrom = { x: p.x, y: p.y, w: p.w, h: p.h };
        setPlace(widget, { x: m, y: m, w: Math.max(min.w, v.w - 2 * m), h: Math.max(min.h, v.h - 2 * m) });
        bringToFront(widget.id);
        touch(widget.id);
        return;
      }
      const sc = document.querySelector<HTMLElement>('main.desk');
      if (!sc) return;
      widget.data.maxFrom = { x: p.x, y: p.y, w: p.w, h: p.h };
      setPlace(widget, {
        x: sc.scrollLeft + m,
        y: sc.scrollTop + m,
        w: Math.max(min.w, sc.clientWidth - 2 * m),
        h: Math.max(min.h, sc.clientHeight - 2 * m)
      });
      bringToFront(widget.id);
    }
    touch(widget.id);
  }

  type Move = (o: { x: number; y: number; w: number; h: number }, dx: number, dy: number) => boolean;

  function drag(ev: PointerEvent, move: Move, isDrag: boolean) {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    if ((ev.target as HTMLElement).closest('button') || renaming) return;
    const handle = ev.currentTarget as HTMLElement;
    const sx = ev.clientX;
    const sy = ev.clientY;
    const o = { x: p.x, y: p.y, w: p.w, h: p.h };
    let moved = false;
    try {
      handle.setPointerCapture(ev.pointerId);
    } catch {}
    if (isDrag) dragging = true;
    const mv = (e: PointerEvent) => {
      if (move(o, e.clientX - sx, e.clientY - sy)) moved = true;
    };
    const up = () => {
      handle.removeEventListener('pointermove', mv);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      dragging = false;
      if (moved) {
        // mexeu à mão: deixa de estar maximizado (fica onde foi deixado)
        if (maxFrom) delete widget.data.maxFrom;
        touch(widget.id);
      }
    };
    handle.addEventListener('pointermove', mv);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  }

  const moveBy: Move = (o, dx, dy) => {
    const x = Math.max(0, snap(o.x + dx));
    const y = Math.max(0, snap(o.y + dy));
    if (x === p.x && y === p.y) return false;
    setPlace(widget, { x, y });
    return true;
  };
  const resizeBy: Move = (o, dx, dy) => {
    const w = Math.max(min.w, snap(o.w + dx));
    const h = Math.max(min.h, snap(o.h + dy));
    if (w === p.w && h === p.h) return false;
    setPlace(widget, { w, h });
    return true;
  };

  function startRename(ev: MouseEvent) {
    if ((ev.target as HTMLElement).closest('button')) return;
    renaming = true;
    queueMicrotask(() => {
      titleEl.focus();
      document.getSelection()?.selectAllChildren(titleEl);
    });
  }
  function endRename() {
    if (!renaming) return;
    renaming = false;
    const t = titleEl.textContent?.trim() || def?.name || 'Widget';
    titleEl.textContent = t;
    if (t !== widget.title) widget.title = t;
  }

  /**
   * Fechar:
   * - já tem versão salva: guarda e fecha, sem perguntar (excluir só pela lixeira do menu "+");
   * - nunca foi alterado: fecha e descarta, sem perguntar;
   * - alterado e nunca salvo: pergunta se salva.
   */
  async function close() {
    const kind = def?.name ?? widget.type;
    if (isGlobal) {
      const title = widget.title;
      const how = closeGlobal(widget.id);
      if (how === 'saved') toast(`“${title}” guardado. Reabra pela barra de widgets (☰), em ${kind}.`);
      else if (how === 'removed') toast(`“${title}” fechado: não tinha alterações.`);
      return;
    }
    if (away) {
      hideHere(widget.id);
      toast(`“${widget.title}” oculto nesta mesa. Ele continua nas outras; reabra pela barra de widgets (☰), em ${kind}.`);
      return;
    }
    if (widget.kept) {
      closeAndSave(widget.id);
      toast(`“${widget.title}” guardado. Reabra pela barra de widgets (☰), em ${kind}.`);
      return;
    }
    if (isUntouched(widget)) {
      const copy = removeWidget(widget.id);
      if (copy) {
        toast(`“${copy.title}” fechado: não tinha alterações.`, () => restoreWidget(copy));
        void offerHeirs([copy.id]);
      }
      return;
    }
    const r = await ask(
      `Fechar “${widget.title}”`,
      `Este widget tem alterações. Quer salvá-lo para reabrir depois? Ele fica guardado na barra de widgets (☰), em ${kind}.`,
      [['save', 'Salvar e fechar', 'pri'], ['drop', 'Fechar sem salvar', 'danger'], ['', 'Cancelar']]
    );
    if (r === 'save') {
      closeAndSave(widget.id);
      toast(`“${widget.title}” salvo. Reabra pela barra de widgets (☰), em ${kind}.`);
    } else if (r === 'drop') {
      const copy = removeWidget(widget.id);
      if (copy) {
        toast(`“${copy.title}” removido.`, () => restoreWidget(copy));
        void offerHeirs([copy.id]);
      }
    }
  }

  const badge = $derived(def?.badge?.(widget.data) ?? null);

  /* ---- quem cita este widget ---- */
  const citers = $derived(citersOf(widget.id));
  let citesOpen = $state(false);
  $effect(() => {
    if (!citesOpen) return;
    const off = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('.w-cites-menu, .w-cites')) citesOpen = false;
    };
    document.addEventListener('pointerdown', off, true);
    return () => document.removeEventListener('pointerdown', off, true);
  });

  function togglePermanent() {
    if (away) {
      toast(`“${widget.title}” é permanente da mesa “${deskName(deskOf(widget))}”. Para mudar isso, abra aquela mesa.`);
      return;
    }
    const on = !widget.permanent;
    setPermanent(widget.id, on);
    toast(on ? `“${widget.title}” agora aparece em todas as mesas.` : `“${widget.title}” voltou a ficar só nesta mesa.`);
  }
  const pinTitle = $derived(
    away
      ? `Permanente, da mesa “${deskName(deskOf(widget))}”`
      : widget.permanent
        ? 'Permanente: aparece em todas as mesas (clique para deixar só nesta)'
        : 'Tornar permanente (aparece em todas as mesas)'
  );

  /* ---- abrir em janela (app instalado) ---- */
  let winOpen = $state(false);
  $effect(() => {
    if (!winOpen) return;
    const off = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('.w-win-menu, [aria-label="Abrir em janela"]')) winOpen = false;
    };
    document.addEventListener('pointerdown', off, true);
    return () => document.removeEventListener('pointerdown', off, true);
  });

  /* ---- copiar o conteúdo como WhatsApp, Markdown ou com formatação ---- */
  let copyOpen = $state(false);

  $effect(() => {
    if (!copyOpen) return;
    const off = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest('.w-copy') && !t.closest('[aria-label="Copiar ou exportar"]')) copyOpen = false;
    };
    document.addEventListener('pointerdown', off, true);
    return () => document.removeEventListener('pointerdown', off, true);
  });

  const writeClipboard = (text: string, html?: string) => (html ? copyRich(html, text) : copyText(text));

  /** PDF vetorial do widget (o módulo e as fontes só carregam na primeira exportação). */
  async function exportPdf() {
    copyOpen = false;
    toast(`Gerando o PDF de “${widget.title}”…`);
    try {
      const m = await import('../pdf/widgetpdf');
      const d = new Date().toLocaleDateString('pt-BR');
      const r = await m.exportWidgetPdf(widget.id, { title: widget.title, subtitle: `${def?.name ?? 'Widget'} · ${isGlobal ? 'painel global' : `mesa “${deskName(deskOf(widget))}”`} · Mesa de Estudos · ${d}` });
      toast(`PDF de “${widget.title}” pronto (${r.pages} página${r.pages > 1 ? 's' : ''}).`);
    } catch (e) {
      toast(`Não foi possível gerar o PDF: ${e instanceof Error ? e.message : 'erro inesperado.'}`);
    }
  }

  async function copyAs(kind: 'whatsapp' | 'markdown' | 'rich') {
    copyOpen = false;
    // As menções saem em texto, com os nomes atuais.
    const html = sanitize(expandMentions(def?.toHtml?.(widget.data) ?? ''));
    if (!htmlToText(html).trim()) {
      toast(`“${widget.title}” está vazio: nada para copiar.`);
      return;
    }
    const text = htmlToText(html, kind === 'rich' ? 'plain' : kind);
    // Imagens ficam no armazenamento da mesa e não vão para a área de transferência.
    const ok = await writeClipboard(text, kind === 'rich' ? html.replace(/<img\b[^>]*>/g, '<p>[imagem]</p>') : undefined);
    const what = kind === 'whatsapp' ? 'no formato do WhatsApp' : kind === 'markdown' ? 'em Markdown' : 'com formatação';
    toast(ok ? `Conteúdo de “${widget.title}” copiado ${what}.` : 'Não foi possível usar a área de transferência.');
  }

  /**
   * PgUp e PgDown com o foco dentro do widget rolam só o widget (a área rolável mais
   * próxima de onde está o foco), nunca a mesa.
   */
  function pageKeys(ev: KeyboardEvent) {
    if (toolsOff && matches(ev, 'w.tools')) {
      ev.preventDefault();
      peek = !peek;
      return;
    }
    if (ev.key === 'Escape' && (copyOpen || citesOpen)) {
      copyOpen = citesOpen = false;
      return;
    }
    if (ev.key !== 'PageUp' && ev.key !== 'PageDown') return;
    if (ev.ctrlKey || ev.altKey || ev.metaKey) return; // atalhos da mesa (trocar de mesa)
    ev.preventDefault();
    const dir = ev.key === 'PageDown' ? 1 : -1;
    const root = ev.currentTarget as HTMLElement;
    let el = ev.target instanceof HTMLElement ? ev.target : null;
    while (el && el !== root) {
      const st = getComputedStyle(el);
      const scrolls = el.scrollHeight > el.clientHeight + 1 && (el.tagName === 'TEXTAREA' || /(auto|scroll)/.test(st.overflowY));
      const room = dir > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0;
      if (scrolls && room) {
        el.scrollBy({ top: dir * el.clientHeight * 0.9 });
        return;
      }
      el = el.parentElement;
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section
  class="w w-{widget.type}"
  class:dragging
  class:perm={widget.permanent}
  class:gl={isGlobal}
  class:gl-hidden={isGlobal && globalUi.hidden}
  class:tools-off={toolsOff && !peek}
  data-id={widget.id}
  bind:this={el}
  style="{box};z-index:{p.z || 1};{def?.frameStyle?.(widget.data) ?? ''}"
  onpointerdowncapture={() => bringToFront(widget.id)}
  onkeydown={pageKeys}
  onfocusout={leave}
  role="group"
  aria-label={widget.title}
>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <header class="w-head" onpointerdown={(e) => drag(e, moveBy, true)} ondblclick={startRename}>
    <span class="w-ico"><Icon name={def?.icon ?? 'x'} /></span>
    {#if badge !== null}
      <span class="w-badge" title={def?.badgeLabel ?? ''} aria-label="{badge} {def?.badgeLabel ?? ''}">{badge}</span>
    {/if}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <span
      class="w-title"
      title="Dois cliques para renomear"
      bind:this={titleEl}
      contenteditable={renaming}
      onblur={endRename}
      onkeydown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); titleEl.blur(); } }}
    >{widget.title}</span>
    {#if isGlobal}<span class="w-gtag" title="Destacado: fica por cima de todas as mesas">global</span>{/if}
    {#if citers.length}
      <button class="w-cites" type="button" aria-haspopup="menu" aria-expanded={citesOpen} title="Citado por {citers.length} widget{citers.length > 1 ? 's' : ''}" aria-label="Citado por {citers.length} widget{citers.length > 1 ? 's' : ''}" onclick={() => (citesOpen = !citesOpen)}>↩ {citers.length}</button>
    {/if}
    {#if def?.tools}
      <button class="hb tools" class:off={toolsOff} type="button" aria-label="Barra de ferramentas" aria-pressed={!toolsOff} title={toolsTitle} onclick={toggleTools}><Icon name="tools" /></button>
    {/if}
    <button class="hb" type="button" aria-label="Copiar ou exportar" title={def?.toHtml ? 'Copiar como WhatsApp ou Markdown, ou exportar em PDF' : 'Exportar em PDF'} aria-haspopup="menu" aria-expanded={copyOpen} onclick={() => (copyOpen = !copyOpen)}><Icon name="copy" /></button>
    {#if windowable && !inWindow}
      <button class="hb" type="button" aria-label="Abrir em janela" aria-haspopup="menu" aria-expanded={winOpen} title="Abrir em janela própria (pode ir para outro monitor)" onclick={() => (winOpen = !winOpen)}><Icon name="share" /></button>
    {/if}
    {#if def?.globalizable}
      {#if isGlobal}
        <button class="hb" type="button" aria-label="Fixar nesta mesa" title="Fixar nesta mesa: volta para a mesa aberta, onde está agora" onclick={pin}><Icon name="desk" /></button>
      {:else}
        <button class="hb" type="button" aria-label="Destacar da mesa" title="Destacar da mesa: fica por cima de todas as mesas" onclick={detach}><Icon name="globe" /></button>
      {/if}
    {/if}
    {#if !isGlobal}
    <button class="hb pin" class:on={widget.permanent} type="button" aria-label={widget.permanent ? 'Permanente' : 'Tornar permanente'} aria-pressed={widget.permanent} title={pinTitle} onclick={togglePermanent}><Icon name="pin" /></button>
    {/if}
    {#if def?.maximizable}
      <button class="hb" type="button" aria-label={maxFrom ? 'Restaurar o tamanho' : 'Maximizar'} aria-pressed={!!maxFrom} title={maxFrom ? 'Restaurar o tamanho de antes' : 'Maximizar: ocupar a área visível da mesa'} onclick={toggleMax}><Icon name={maxFrom ? 'restore' : 'max'} /></button>
    {/if}
    {#if !isGlobal}
      <button class="hb" type="button" aria-label="Enviar para trás" title="Enviar para trás" onclick={() => sendToBack(widget.id)}><Icon name="back" /></button>
    {/if}
    <button class="hb" type="button" aria-label="Duplicar" title="Duplicar" onclick={() => duplicateWidget(widget.id)}><Icon name="dup" /></button>
    <button class="hb" type="button" aria-label="Fechar" title="Fechar" onclick={close}><Icon name="x" /></button>
  </header>
  {#if winOpen}
    <div class="w-copy w-win-menu" role="menu" aria-label="Abrir em janela">
      <button type="button" role="menuitem" onclick={() => { winOpen = false; void openInWindow(widget); }}>Abrir em janela <small>· a mesa continua aberta</small></button>
      <button type="button" role="menuitem" onclick={() => { winOpen = false; void openInWindow(widget, true); }}>Abrir em janela e esconder a mesa</button>
    </div>
  {/if}
  {#if copyOpen}
    <div class="w-copy" role="menu" aria-label="Copiar ou exportar">
      {#if def?.toHtml}
        <button type="button" role="menuitem" onclick={() => copyAs('whatsapp')}>Copiar como WhatsApp</button>
        <button type="button" role="menuitem" onclick={() => copyAs('markdown')}>Copiar como Markdown</button>
        <button type="button" role="menuitem" onclick={() => copyAs('rich')}>Copiar com formatação</button>
      {/if}
      <button type="button" role="menuitem" onclick={exportPdf}>Exportar em PDF</button>
    </div>
  {/if}
  {#if citesOpen}
    <div class="w-copy w-cites-menu" role="menu" aria-label="Quem cita este widget">
      <div class="menu-h">Citado por</div>
      {#each citers as c (c.id)}
        <button type="button" role="menuitem" onclick={() => { citesOpen = false; void goTo(c.id); }}>{c.title} <small>· {whereName(c)}</small></button>
      {/each}
    </div>
  {/if}
  <div class="w-body">
    {#if inWindow}
      <div class="w-inwin">
        <p><b>Aberto em janela própria.</b> Edite lá; a mesa mostra as alterações.</p>
        <div class="row">
          <button class="btn pri" type="button" onclick={() => void focusWindow(widget.id)}>Ir para a janela</button>
          <button class="btn" type="button" onclick={() => void backToDesk(widget.id)}>Voltar à mesa</button>
        </div>
      </div>
    {:else if def}
      <def.component data={widget.data} {widget} />
    {:else}
      <p class="empty">Tipo de widget não instalado: {widget.type}. Os dados foram preservados.</p>
    {/if}
  </div>
  <div class="w-resize" aria-hidden="true" onpointerdown={(e) => drag(e, resizeBy, false)}></div>
</section>
