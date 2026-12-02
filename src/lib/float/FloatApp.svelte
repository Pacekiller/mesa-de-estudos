<script lang="ts">
  import { untrack } from 'svelte';
  import { desk, isRemoteEcho, touch } from '../core/desk.svelte';
  import { getDef } from '../core/registry.svelte';
  import { whereName } from '../core/desks.svelte';
  import Icon from '../ui/Icon.svelte';
  import { announce, floatKey, floatUi, leaveWindow, setOnTop, showDesk } from './float.svelte';

  /**
   * Janela de um widget (0.7.0, M5): só o widget, com uma barra própria que arrasta a janela
   * (data-tauri-drag-region), "Por cima" e "Voltar à mesa". Grava pela camada de sempre e
   * avisa a mesa principal a cada alteração.
   */
  const w = $derived(desk.widgets[floatKey]);
  const def = $derived(w ? getDef(w.type) : undefined);
  let top = $state(!!floatUi.open[floatKey]?.top);

  // Grava sozinho, como na moldura da mesa (o que chegou de outro dispositivo não conta).
  let first = true;
  $effect(() => {
    if (!w) return;
    const snap = $state.snapshot(w.data);
    const title = w.title;
    if (first) {
      first = false;
      return;
    }
    if (isRemoteEcho(w.id, snap, title)) return;
    untrack(() => {
      touch(w.id);
      announce();
    });
  });

  $effect(() => {
    document.title = w ? `${w.title} · Mesa de Estudos` : 'Mesa de Estudos';
  });

  async function resize(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    void getCurrentWindow().startResizeDragging('SouthEast');
  }
  async function minimize() {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    void getCurrentWindow().minimize();
  }
</script>

<div class="fw">
  <header class="fw-bar" data-tauri-drag-region>
    {#if w}
      <span class="fw-ico" data-tauri-drag-region><Icon name={def?.icon ?? 'plug'} /></span>
      <span class="fw-title" data-tauri-drag-region title={`${w.title} · ${whereName(w)}`}>{w.title}</span>
    {:else}
      <span class="fw-title" data-tauri-drag-region>Mesa de Estudos</span>
    {/if}
    <button class="hb" class:on={top} type="button" aria-pressed={top} title="Manter por cima das outras janelas" onclick={async () => { top = !top; await setOnTop(top); }}><Icon name="pin" /></button>
    <button class="btn" type="button" title="Mostra a mesa (se estiver escondida, ela volta)" onclick={() => void showDesk()}>Mesa</button>
    <button class="btn" type="button" title="Fecha esta janela e devolve o widget à mesa" onclick={() => void leaveWindow()}>Voltar à mesa</button>
    <button class="hb" type="button" aria-label="Minimizar" title="Minimizar" onclick={minimize}>–</button>
  </header>
  <main class="fw-body">
    {#if !desk.loaded}
      <p class="muted pad">Abrindo…</p>
    {:else if !w || w.gone}
      <p class="muted pad">Este widget não existe mais. <button class="btn" type="button" onclick={() => void leaveWindow()}>Fechar a janela</button></p>
    {:else if def}
      <section class="w w-{w.type} fw-w" data-id={w.id} style={def.frameStyle?.(w.data) ?? ''}>
        <div class="w-body"><def.component data={w.data} widget={w} /></div>
      </section>
    {:else}
      <p class="muted pad">Tipo de widget não instalado: {w.type}.</p>
    {/if}
  </main>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="fw-size" onpointerdown={resize} title="Redimensionar"></div>
</div>

<style>
  .fw { position: fixed; inset: 0; display: flex; flex-direction: column; background: var(--panel); color: var(--ink); border: 1px solid var(--line); }
  .fw-bar { display: flex; align-items: center; gap: 6px; padding: 4px 6px 4px 10px; background: var(--panel-2); border-bottom: 1px solid var(--line); user-select: none; -webkit-user-select: none; cursor: grab; flex: none; }
  .fw-ico { display: inline-flex; color: var(--muted); }
  .fw-title { flex: 1; min-width: 0; font: 600 13px/1.6 var(--f-display); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .hb.on { color: var(--accent); }
  .fw-body { flex: 1; min-height: 0; display: flex; }
  .fw-w { position: relative; flex: 1; inset: auto; width: auto; height: auto; border: 0; border-radius: 0; box-shadow: none; }
  .pad { padding: 16px; }
  .fw-size { position: fixed; right: 0; bottom: 0; width: 16px; height: 16px; cursor: nwse-resize; background: linear-gradient(135deg, transparent 50%, var(--line) 50%); z-index: 10; }
</style>
