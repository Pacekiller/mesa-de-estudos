<script lang="ts">
  import { openBib } from '../global/global.svelte';
  import { registry } from '../core/registry.svelte';
  import { addWidget, awayFromOrigin, desk, deskOf, removeWidget, reopen, savedOf } from '../core/desk.svelte';
  import { deskName } from '../core/desks.svelte';
  import { offerHeirs } from '../core/mentions.svelte';
  import { incorporate, stackable } from '../core/notestack';
  import { ask, toast } from '../ui/dialogs.svelte';
  import { GROUP_LABEL, type WidgetDef, type WidgetGroup } from '../core/types';
  import { comboFor } from '../core/shortcuts.svelte';
  import Icon from '../ui/Icon.svelte';
  import { setSide } from './sidebar.svelte';

  /**
   * Barra lateral de widgets (0.8.0, M3): criar um widget novo de cada tipo e reabrir ou
   * excluir os salvos. Fica aberta depois de criar (é um painel, não um menu).
   */
  let { scroller }: { scroller?: HTMLElement } = $props();

  let expanded = $state<string | null>(null);
  const at = () => ({ x: scroller?.scrollLeft ?? 0, y: scroller?.scrollTop ?? 0 });

  const ORDER: WidgetGroup[] = ['escrita', 'memoria', 'organizacao', 'ext'];
  const groups = $derived(
    ORDER.map((g) => ({ g, defs: registry.defs.filter((d) => (d.group ?? 'organizacao') === g && (!d.legacy || savedOf(d.type).length)) })).filter((x) => x.defs.length)
  );

  function create(d: WidgetDef) {
    if (d.legacy) {
      if (d.type === 'bib') openBib();
      return;
    }
    if (d.type === 'notestack') {
      const st = incorporate();
      toast(st ? `${st.data.notes.length} notas adesivas incorporadas em “${st.title}”.` : 'Para incorporar, deixe ao menos duas notas adesivas abertas nesta mesa (permanentes não entram).');
      return;
    }
    addWidget(d.type, at());
  }

  async function trash(id: string) {
    const w = desk.widgets[id];
    if (!w) return;
    const r = await ask(
      `Excluir “${w.title}”?`,
      'O widget salvo e todo o seu conteúdo serão apagados. Esta ação não pode ser desfeita.',
      [['y', 'Excluir', 'danger'], ['', 'Cancelar']]
    );
    if (r === 'y') {
      removeWidget(id);
      void offerHeirs([id]);
    }
  }

  function keys(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      setSide(false);
      document.querySelector<HTMLElement>('.side-btn')?.focus();
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<aside class="side" aria-label="Widgets" onkeydown={keys}>
  <div class="side-h">
    <b>Widgets</b>
    <button class="hb" type="button" aria-label="Fechar a barra de widgets" title="Fechar (Esc)" onclick={() => setSide(false)}><Icon name="x" /></button>
  </div>
  <div class="side-list" role="menu" aria-label="Acrescentar widget">
    {#each groups as { g, defs } (g)}
      <div class="menu-h">{GROUP_LABEL[g]}</div>
      {#each defs as d (d.type)}
        {@const saved = savedOf(d.type)}
        <div class="pm-row">
          <button class="pm-add" type="button" role="menuitem" data-type={d.type} title={d.type === 'notestack' ? 'Juntar as notas adesivas abertas desta mesa num só widget' : `Novo: ${d.name}`} onclick={() => create(d)}>
            <Icon name={d.icon} /><b>{d.type === 'notestack' ? `Incorporar notas (${stackable().length})` : d.name}</b>
          </button>
          {#if saved.length}
            <button class="pm-saved" type="button" aria-expanded={expanded === d.type} aria-label="{saved.length} {d.name} salvos" title="Reabrir ou excluir salvos" onclick={() => (expanded = expanded === d.type ? null : d.type)}>{saved.length} ▾</button>
          {/if}
        </div>
        {#if expanded === d.type}
          <div class="pm-list">
            {#each saved as w (w.id)}
              <div class="mi">
                <button class="mi-b" type="button" role="menuitem" title={w.permanent ? `Reabrir nesta mesa (permanente, da mesa “${deskName(deskOf(w))}”)` : 'Reabrir'} onclick={() => reopen(w.id)}>{#if w.permanent}<Icon name="pin" />{/if}{w.title}</button>
                {#if awayFromOrigin(w)}
                  <span class="hb-gap" title="Excluir de vez só na mesa de origem (“{deskName(deskOf(w))}”)"></span>
                {:else}
                  <button class="hb" type="button" aria-label="Excluir {w.title}" title="Excluir de vez" onclick={() => trash(w.id)}><Icon name="trash" /></button>
                {/if}
              </div>
            {/each}
          </div>
        {/if}
      {/each}
    {/each}
  </div>
  {#if comboFor('desk.add')}<div class="pm-hint">{comboFor('desk.add')} abre esta barra de qualquer lugar.</div>{/if}
</aside>
