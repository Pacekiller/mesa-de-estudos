<script lang="ts">
  import { registry } from '../core/registry.svelte';
  import { addWidget, desk, removeWidget, reopen, savedOf, tidy } from '../core/desk.svelte';
  import { goToLogin, logout, session } from '../core/session.svelte';
  import { ROLE_LABEL } from '../core/types';
  import { isTauri } from '../core/util';
  import { ask } from '../ui/dialogs.svelte';
  import Icon from '../ui/Icon.svelte';

  let { scroller, onbackup, onusers, onserver, onexts }: {
    scroller?: HTMLElement;
    onbackup: () => void;
    onusers: () => void;
    onserver: () => void;
    onexts: () => void;
  } = $props();

  let menuType = $state<string | null>(null);
  let menuPos = $state({ top: 0, left: 0 });
  let acctOpen = $state(false);
  let openedAt = 0;

  const STATUS: Record<string, string> = {
    loading: 'Abrindo…',
    saving: 'Salvando…',
    local: 'Salvo neste dispositivo',
    server: 'Salvo na sua conta',
    offline: 'Sem conexão: alterações guardadas neste dispositivo',
    error: 'Não foi possível salvar: tentando de novo'
  };
  const statusKind = $derived(desk.status === 'error' || desk.status === 'offline' ? 'none' : desk.status === 'server' ? 'cloud' : desk.status);
  const at = () => ({ x: scroller?.scrollLeft ?? 0, y: scroller?.scrollTop ?? 0 });

  function pick(ev: MouseEvent, type: string) {
    if (!savedOf(type).length) {
      addWidget(type, at());
      return;
    }
    if (menuType === type) {
      menuType = null;
      return;
    }
    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    menuPos = { top: r.bottom + 4, left: Math.max(8, Math.min(r.left, window.innerWidth - 308)) };
    menuType = type;
    openedAt = Date.now();
  }

  async function trash(id: string) {
    const w = desk.widgets[id];
    menuType = null;
    if (!w) return;
    const r = await ask(
      `Excluir “${w.title}”?`,
      'O widget salvo e todo o seu conteúdo serão apagados. Esta ação não pode ser desfeita.',
      [['y', 'Excluir', 'danger'], ['', 'Cancelar']]
    );
    if (r === 'y') removeWidget(id);
  }

  function outside(ev: PointerEvent) {
    const t = ev.target as HTMLElement;
    if (menuType && !t.closest('.menu') && !t.closest('.add')) menuType = null;
    if (acctOpen && !t.closest('.acct') && !t.closest('.menu')) acctOpen = false;
  }
</script>

<svelte:document onpointerdown={outside} onkeydown={(e) => { if (e.key === 'Escape') { menuType = null; acctOpen = false; } }} />

<header class="bar">
  <div class="brand">Mesa de Estudos<small>Arraste pelo título, redimensione pelo canto</small></div>
  <nav class="palette" aria-label="Acrescentar widget" onscroll={() => { if (Date.now() - openedAt > 300) menuType = null; }}>
    {#each registry.defs as d (d.type)}
      {@const n = savedOf(d.type).length}
      <button class="add" type="button" data-type={d.type} aria-haspopup={n ? 'menu' : undefined} title={n ? 'Novo ou reabrir salvo' : `Novo: ${d.name}`} onclick={(e) => pick(e, d.type)}>
        <Icon name={d.icon} /><b>{d.name}</b>
        {#if n}<span class="cnt" aria-label="{n} salvos">{n}</span><i>▾</i>{:else}<i>+</i>{/if}
      </button>
    {/each}
  </nav>
  <div class="bar-right">
    <span class="save" data-s={statusKind}>{STATUS[desk.status]}</span>
    <button class="btn" type="button" onclick={() => tidy(scroller?.clientWidth ?? 1200)}>Organizar</button>
    <button class="btn" type="button" onclick={onexts}>Extensões</button>
    <button class="btn" type="button" onclick={onbackup}>Backup</button>
    <div class="acct">
      <button class="btn" type="button" aria-haspopup="menu" aria-label="Conta" onclick={() => (acctOpen = !acctOpen)}>
        <Icon name="user" />
      </button>
    </div>
  </div>
</header>

{#if menuType}
  {@const def = registry.defs.find((d) => d.type === menuType)}
  <div class="menu" role="menu" style="top:{menuPos.top}px;left:{menuPos.left}px">
    <div class="mi">
      <button class="mi-b" type="button" role="menuitem" onclick={() => { addWidget(menuType!, at()); menuType = null; }}>+ Novo: {def?.name}</button>
    </div>
    <div class="menu-h">Salvos</div>
    {#each savedOf(menuType) as w (w.id)}
      <div class="mi">
        <button class="mi-b" type="button" role="menuitem" title="Reabrir" onclick={() => { reopen(w.id); menuType = null; }}>{w.title}</button>
        <button class="hb" type="button" aria-label="Excluir {w.title}" title="Excluir" onclick={() => trash(w.id)}><Icon name="trash" /></button>
      </div>
    {/each}
  </div>
{/if}

{#if acctOpen}
  <div class="menu right" role="menu" style="top:52px">
    {#if session.user}
      <div class="who"><b>{session.user.name || session.user.email}</b>{session.user.email} · {ROLE_LABEL[session.user.role]}</div>
      {#if session.user.role === 'admin'}
        <div class="mi"><button class="mi-b" type="button" role="menuitem" onclick={() => { acctOpen = false; onusers(); }}>Administração</button></div>
      {/if}
      <div class="mi"><button class="mi-b" type="button" role="menuitem" onclick={() => { acctOpen = false; logout(); }}>Sair</button></div>
    {:else}
      <div class="who"><b>Sem conta</b>A mesa fica só neste dispositivo.</div>
      {#if session.serverOk}
        <div class="mi"><button class="mi-b" type="button" role="menuitem" onclick={() => { acctOpen = false; goToLogin(); }}>Entrar ou criar conta</button></div>
      {/if}
    {/if}
    {#if isTauri() || !session.serverOk}
      <div class="mi"><button class="mi-b" type="button" role="menuitem" onclick={() => { acctOpen = false; onserver(); }}>Servidor…</button></div>
    {/if}
  </div>
{/if}
