<script lang="ts">
  import { untrack } from 'svelte';
  import type { WidgetRec } from '../core/types';
  import { getDef } from '../core/registry.svelte';
  import { bringToFront, closeAndSave, duplicateWidget, isRemoteEcho, isUntouched, removeWidget, restoreWidget, sendToBack, touch } from '../core/desk.svelte';
  import { snap } from '../core/util';
  import { ask, toast } from '../ui/dialogs.svelte';
  import Icon from '../ui/Icon.svelte';

  let { widget }: { widget: WidgetRec } = $props();
  const def = $derived(getDef(widget.type));
  const min = $derived(def?.min ?? { w: 180, h: 120 });

  let dragging = $state(false);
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

  type Move = (o: { x: number; y: number; w: number; h: number }, dx: number, dy: number) => boolean;

  function drag(ev: PointerEvent, move: Move, isDrag: boolean) {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    if ((ev.target as HTMLElement).closest('button') || renaming) return;
    const handle = ev.currentTarget as HTMLElement;
    const sx = ev.clientX;
    const sy = ev.clientY;
    const o = { x: widget.x, y: widget.y, w: widget.w, h: widget.h };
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
      if (moved) touch(widget.id);
    };
    handle.addEventListener('pointermove', mv);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  }

  const moveBy: Move = (o, dx, dy) => {
    const x = Math.max(0, snap(o.x + dx));
    const y = Math.max(0, snap(o.y + dy));
    if (x === widget.x && y === widget.y) return false;
    widget.x = x;
    widget.y = y;
    return true;
  };
  const resizeBy: Move = (o, dx, dy) => {
    const w = Math.max(min.w, snap(o.w + dx));
    const h = Math.max(min.h, snap(o.h + dy));
    if (w === widget.w && h === widget.h) return false;
    widget.w = w;
    widget.h = h;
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
    if (widget.kept) {
      closeAndSave(widget.id);
      toast(`“${widget.title}” guardado. Reabra pelo menu “+”, em ${kind}.`);
      return;
    }
    if (isUntouched(widget)) {
      const copy = removeWidget(widget.id);
      if (copy) toast(`“${copy.title}” fechado: não tinha alterações.`, () => restoreWidget(copy));
      return;
    }
    const r = await ask(
      `Fechar “${widget.title}”`,
      `Este widget tem alterações. Quer salvá-lo para reabrir depois? Ele fica guardado no menu “+”, em ${kind}.`,
      [['save', 'Salvar e fechar', 'pri'], ['drop', 'Fechar sem salvar', 'danger'], ['', 'Cancelar']]
    );
    if (r === 'save') {
      closeAndSave(widget.id);
      toast(`“${widget.title}” salvo. Reabra pelo menu “+”, em ${kind}.`);
    } else if (r === 'drop') {
      const copy = removeWidget(widget.id);
      if (copy) toast(`“${copy.title}” removido.`, () => restoreWidget(copy));
    }
  }

  const badge = $derived(def?.badge?.(widget.data) ?? null);

  /**
   * PgUp e PgDown com o foco dentro do widget rolam só o widget (a área rolável mais
   * próxima de onde está o foco), nunca a mesa.
   */
  function pageKeys(ev: KeyboardEvent) {
    if (ev.key !== 'PageUp' && ev.key !== 'PageDown') return;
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
  data-id={widget.id}
  style="left:{widget.x}px;top:{widget.y}px;width:{widget.w}px;height:{widget.h}px;z-index:{widget.z || 1};{def?.frameStyle?.(widget.data) ?? ''}"
  onpointerdowncapture={() => bringToFront(widget.id)}
  onkeydown={pageKeys}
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
    <button class="hb" type="button" aria-label="Enviar para trás" title="Enviar para trás" onclick={() => sendToBack(widget.id)}><Icon name="back" /></button>
    <button class="hb" type="button" aria-label="Duplicar" title="Duplicar" onclick={() => duplicateWidget(widget.id)}><Icon name="dup" /></button>
    <button class="hb" type="button" aria-label="Fechar" title="Fechar" onclick={close}><Icon name="x" /></button>
  </header>
  <div class="w-body">
    {#if def}
      <def.component data={widget.data} {widget} />
    {:else}
      <p class="empty">Tipo de widget não instalado: {widget.type}. Os dados foram preservados.</p>
    {/if}
  </div>
  <div class="w-resize" aria-hidden="true" onpointerdown={(e) => drag(e, resizeBy, false)}></div>
</section>
