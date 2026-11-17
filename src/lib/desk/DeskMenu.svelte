<script lang="ts">
  import { desk, openWidgets } from '../core/desk.svelte';
  import { createDesk, deleteDesk, deskImpact, deskList, deskName, desks, duplicateDesk, NAME_MAX, renameDesk, switchDesk } from '../core/desks.svelte';
  import { comboFor } from '../core/shortcuts.svelte';
  import { MAIN_DESK } from '../core/types';
  import { ask, toast } from '../ui/dialogs.svelte';
  import Icon from '../ui/Icon.svelte';
  import { offerHeirs } from '../core/mentions.svelte';
  import { mapView } from './mapview.svelte';
  import { closeShared, openShared, shared, social, socialUi } from '../core/social.svelte';
  import { canStore } from '../core/session.svelte';

  /**
   * Seletor de mesas na barra: trocar, criar, renomear, duplicar e excluir.
   * A mesa principal não pode ser excluída.
   */
  let { open = $bindable(false) }: { open?: boolean } = $props();

  let btn = $state<HTMLButtonElement>();
  let pos = $state({ top: 0, left: 0 });
  let editing = $state<string | null>(null);
  let draft = $state('');
  let fresh = $state('');

  const list = $derived(deskList());
  const current = $derived(shared.open ? `${shared.open.deskName} · ${shared.open.ownerName}` : deskName(desk.current));
  const canShare = $derived(social.ready && canStore());

  $effect(() => {
    if (!open || !btn) return;
    const r = btn.getBoundingClientRect();
    pos = { top: r.bottom + 4, left: Math.max(8, Math.min(r.left, window.innerWidth - 328)) };
    editing = null;
    fresh = '';
    queueMicrotask(() => document.querySelector<HTMLElement>('.desk-menu .dm-go[aria-current="true"]')?.focus());
  });

  function go(key: string) {
    mapView.open = false;
    closeShared();
    switchDesk(key);
    open = false;
  }

  function startEdit(key: string) {
    editing = key;
    draft = deskName(key);
    queueMicrotask(() => {
      const el = document.querySelector<HTMLInputElement>('.desk-menu .dm-edit');
      el?.focus();
      el?.select();
    });
  }

  function endEdit(save: boolean) {
    if (editing && save) renameDesk(editing, draft);
    editing = null;
  }

  function create() {
    const name = fresh.trim();
    if (!name) return;
    const key = createDesk(name);
    fresh = '';
    go(key);
    toast(`Mesa “${deskName(key)}” criada.`);
  }

  function duplicate(key: string) {
    const nk = duplicateDesk(key);
    if (!nk) return;
    go(nk);
    toast(`Mesa duplicada como “${deskName(nk)}”.`);
  }

  async function remove(key: string) {
    const { removed, kept } = deskImpact(key);
    const parts = [
      removed ? `${removed} widget${removed > 1 ? 's' : ''} (abertos e salvos) ${removed > 1 ? 'serão apagados' : 'será apagado'} junto.` : 'A mesa não tem widgets próprios.',
      kept ? `${kept} widget${kept > 1 ? 's' : ''} permanente${kept > 1 ? 's' : ''} criado${kept > 1 ? 's' : ''} nela continua${kept > 1 ? 'm' : ''} nas outras mesas.` : '',
      'Esta ação não pode ser desfeita.'
    ];
    const name = deskName(key);
    const r = await ask(`Excluir a mesa “${name}”?`, parts.filter(Boolean).join(' '), [['y', 'Excluir mesa', 'danger'], ['', 'Cancelar']]);
    if (r !== 'y') return;
    const gone = deleteDesk(key);
    toast(`Mesa “${name}” excluída.`);
    void offerHeirs(gone);
  }

  function outside(ev: PointerEvent) {
    const t = ev.target as HTMLElement;
    if (open && !t.closest('.desk-menu') && !t.closest('.desk-btn') && !t.closest('dialog')) open = false;
  }
</script>

<svelte:document onpointerdown={outside} />

<button
  class="btn desk-btn"
  type="button"
  bind:this={btn}
  aria-haspopup="menu"
  aria-expanded={open}
  title="Trocar de mesa{comboFor('desk.menu') ? ` (${comboFor('desk.menu')})` : ''}"
  onclick={() => (open = !open)}
>
  <Icon name="desk" /><span class="dm-cur">{current}</span><span aria-hidden="true">▾</span>
</button>

{#if open}
  <div class="desk-menu" role="menu" aria-label="Mesas" style="top:{pos.top}px;left:{pos.left}px">
    <div class="menu-h">Mesas</div>
    {#each list as d (d.id)}
      <div class="dm-row" class:on={!shared.open && d.id === desk.current}>
        {#if editing === d.id}
          <input
            class="inp dm-edit"
            type="text"
            maxlength={NAME_MAX}
            aria-label="Novo nome da mesa"
            bind:value={draft}
            onkeydown={(e) => { if (e.key === 'Enter') endEdit(true); else if (e.key === 'Escape') { e.stopPropagation(); endEdit(false); } }}
            onblur={() => endEdit(true)}
          />
        {:else}
          <button class="dm-go" type="button" role="menuitemradio" aria-checked={d.id === desk.current} aria-current={d.id === desk.current} onclick={() => go(d.id)}>
            <span class="dm-name">{d.name}</span>
            {#if d.id === MAIN_DESK}<span class="dm-tag">principal</span>{/if}
            {#if d.id === desk.current}<span class="dm-tag">{openWidgets().length} abertos</span>{/if}
          </button>
          {#if canShare}
            <button class="hb" type="button" aria-label="Compartilhar {d.name}" title="Compartilhar com amigos, em somente leitura" onclick={() => { open = false; socialUi.which = `share:${d.id}`; }}><Icon name="share" /></button>
          {/if}
          <button class="hb" type="button" aria-label="Renomear {d.name}" title="Renomear" onclick={() => startEdit(d.id)}><Icon name="edit" /></button>
          <button class="hb" type="button" aria-label="Duplicar {d.name}" title="Duplicar a mesa com os widgets dela" onclick={() => duplicate(d.id)}><Icon name="dup" /></button>
          {#if d.id !== MAIN_DESK}
            <button class="hb" type="button" aria-label="Excluir {d.name}" title="Excluir a mesa" onclick={() => remove(d.id)}><Icon name="trash" /></button>
          {:else}
            <span class="hb-gap" aria-hidden="true"></span>
          {/if}
        {/if}
      </div>
    {/each}
    {#if social.withMe.length}
      <div class="menu-h">Compartilhadas comigo</div>
      {#each social.withMe as s (s.id)}
        <div class="dm-row dm-shared" class:on={shared.open?.id === s.id}>
          <button class="dm-go" type="button" role="menuitemradio" aria-checked={shared.open?.id === s.id} onclick={() => { mapView.open = false; open = false; void openShared(s.id); }}>
            <span class="dm-name">{s.deskName} <small>· {s.ownerName}</small></span>
            <span class="dm-tag">só leitura</span>
          </button>
        </div>
      {/each}
    {/if}
    <form class="dm-new" onsubmit={(e) => { e.preventDefault(); create(); }}>
      <input class="inp" type="text" maxlength={NAME_MAX} placeholder="Nome da mesa nova" aria-label="Nome da mesa nova" bind:value={fresh} />
      <button class="btn pri" type="submit" disabled={!fresh.trim()}>Criar</button>
    </form>
    {#if desks.list.length > 1 && comboFor('desk.next')}
      <div class="pm-hint">{comboFor('desk.prev')} e {comboFor('desk.next')} trocam de mesa.</div>
    {/if}
  </div>
{/if}
