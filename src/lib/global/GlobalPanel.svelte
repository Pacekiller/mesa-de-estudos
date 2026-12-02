<script lang="ts">
  import { untrack, type Snippet } from 'svelte';
  import Icon from '../ui/Icon.svelte';
  import { clampRect, globalUi, loadRect, raise, saveRect, viewArea, type PanelRect } from './global.svelte';

  /**
   * Painel da camada global: fica por cima de qualquer mesa (trocar de mesa não o fecha).
   * Arrasta pelo título, redimensiona pelo canto, maximiza na área útil da janela. Posição e
   * tamanho ficam neste dispositivo. Ctrl+Alt+P esconde a camada sem desmontar o painel.
   */
  let {
    key,
    title,
    icon = 'book',
    min = { w: 360, h: 240 },
    initial,
    onclose,
    children,
    width = $bindable(0)
  }: {
    key: string;
    title: string;
    icon?: string;
    min?: { w: number; h: number };
    initial: () => PanelRect;
    onclose: () => void;
    children: Snippet;
    /** Largura atual (para o conteúdo se ajustar, como a tabela estreita da Bibliografia). */
    width?: number;
  } = $props();

  let rect = $state<PanelRect>(untrack(() => clampRect(loadRect(key, initial), min)));
  let z = $state(raise());
  let before = $state<PanelRect | null>(null);
  $effect(() => {
    width = rect.w;
  });

  function front() {
    z = raise();
  }

  type Mode = 'move' | 'size';
  let drag: { mode: Mode; sx: number; sy: number; r: PanelRect } | null = null;
  function down(ev: PointerEvent, mode: Mode) {
    if (ev.button !== 0) return;
    if (mode === 'move' && (ev.target as HTMLElement).closest('button')) return;
    front();
    drag = { mode, sx: ev.clientX, sy: ev.clientY, r: { ...rect } };
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    ev.preventDefault();
  }
  function move(ev: PointerEvent) {
    if (!drag) return;
    const dx = ev.clientX - drag.sx;
    const dy = ev.clientY - drag.sy;
    const r = drag.r;
    rect = clampRect(drag.mode === 'move' ? { ...r, x: r.x + dx, y: r.y + dy } : { ...r, w: r.w + dx, h: r.h + dy }, min);
    before = null; // mexeu à mão: deixa de estar maximizado
  }
  function up() {
    if (!drag) return;
    drag = null;
    saveRect(key, rect);
  }

  function toggleMax() {
    if (before) {
      rect = clampRect(before, min);
      before = null;
    } else {
      before = { ...rect };
      const a = viewArea();
      rect = { x: a.x + 8, y: a.y + 8, w: a.w - 16, h: a.h - 16 };
    }
    saveRect(key, rect);
  }

  // A janela mudou de tamanho: o painel continua alcançável.
  function resized() {
    rect = clampRect(rect, min);
  }
</script>

<svelte:window onresize={resized} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="gp gp-{key}"
  class:hidden={globalUi.hidden}
  role="dialog"
  aria-label={title}
  style="left:{rect.x}px;top:{rect.y}px;width:{rect.w}px;height:{rect.h}px;z-index:{z}"
  onpointerdowncapture={front}
>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <header class="gp-head" onpointerdown={(e) => down(e, 'move')} onpointermove={move} onpointerup={up} onpointercancel={up} ondblclick={toggleMax}>
    <span class="w-ico"><Icon name={icon} /></span>
    <b class="gp-title">{title}</b>
    <span class="gp-tag" title="Fica por cima de qualquer mesa">global</span>
    <button class="hb" type="button" aria-label={before ? 'Restaurar o tamanho' : 'Maximizar'} aria-pressed={!!before} title={before ? 'Restaurar o tamanho de antes' : 'Maximizar'} onclick={toggleMax}><Icon name={before ? 'restore' : 'max'} /></button>
    <button class="hb" type="button" aria-label="Fechar {title}" title="Fechar" onclick={onclose}><Icon name="x" /></button>
  </header>
  <div class="gp-body">{@render children()}</div>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="gp-size" aria-hidden="true" onpointerdown={(e) => down(e, 'size')} onpointermove={move} onpointerup={up} onpointercancel={up}></div>
</div>

<style>
  .gp { position: fixed; display: flex; flex-direction: column; background: var(--panel); border: 1px solid var(--line); border-radius: 12px; box-shadow: 0 12px 32px rgba(0, 0, 0, 0.22); overflow: hidden; }
  .gp.hidden { display: none; }
  .gp-head { display: flex; align-items: center; gap: 6px; padding: 6px 8px 6px 10px; border-bottom: 1px solid var(--line); background: var(--panel-2); cursor: move; user-select: none; -webkit-user-select: none; touch-action: none; }
  .gp-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
  .gp-tag { font: 500 10.5px var(--f-ui); text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); border: 1px solid var(--line); border-radius: 6px; padding: 1px 5px; }
  .gp-body { flex: 1; min-height: 0; overflow: auto; position: relative; }
  .gp-size { position: absolute; right: 0; bottom: 0; width: 16px; height: 16px; cursor: nwse-resize; touch-action: none; background: linear-gradient(135deg, transparent 50%, var(--line) 50%); }
</style>
