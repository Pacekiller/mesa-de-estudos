<script lang="ts">
  import { calcUi } from '../calc/Calculator.svelte';
  import { closeBib, globalUi, openBib, toggleGlobal } from '../global/global.svelte';
  import { desk, savedIn, tidy } from '../core/desk.svelte';
  import { deskList, switchDesk } from '../core/desks.svelte';
  import DeskMenu from './DeskMenu.svelte';
  import { mapView } from './mapview.svelte';
  import { focusSide, setSide, sideUi } from './sidebar.svelte';
  import { closeShared, shared, social, socialUi } from '../core/social.svelte';
  import { goToLogin, logout, session } from '../core/session.svelte';
  import { ROLE_LABEL } from '../core/types';
  import { isTauri } from '../core/util';
  import { SUGGESTED, isHex, look, setLook } from '../core/appearance.svelte';
  import { GOOGLE_AGENDA, google, googleUi } from '../core/google.svelte';
  import Icon from '../ui/Icon.svelte';
  import ShortcutsDialog from './ShortcutsDialog.svelte';
  import { canFloat, floatUi, hideDesk } from '../float/float.svelte';
  import { comboFor, keysUi, matches, typing } from '../core/shortcuts.svelte';

  let { scroller, onbackup, onusers, onserver, onexts }: {
    scroller?: HTMLElement;
    onbackup: () => void;
    onusers: () => void;
    onserver: () => void;
    onexts: () => void;
  } = $props();

  let acctOpen = $state(false);
  let desksOpen = $state(false);
  let lookOpen = $state(false);
  let lookPos = $state({ top: 0, right: 0 });
  let hex = $state(look.bg ?? '');
  let lookBtn = $state<HTMLButtonElement>();

  const STATUS: Record<string, string> = {
    loading: 'Abrindo…',
    saving: 'Salvando…',
    local: 'Salvo neste dispositivo',
    server: 'Salvo na sua conta',
    offline: 'Sem conexão: alterações guardadas neste dispositivo',
    error: 'Não foi possível salvar: tentando de novo'
  };
  const statusKind = $derived(desk.status === 'error' || desk.status === 'offline' ? 'none' : desk.status === 'server' ? 'cloud' : desk.status);
  const totalSaved = $derived(Object.values(desk.widgets).filter((w) => savedIn(w)).length);

  function step(dir: 1 | -1) {
    closeShared();
    const list = deskList();
    if (list.length < 2) return;
    const i = list.findIndex((d) => d.id === desk.current);
    switchDesk(list[(i + dir + list.length) % list.length].id);
  }

  /** ☰: abre ou fecha a barra lateral de widgets (no mapa ou na mesa compartilhada, volta à mesa). */
  function toggleSide() {
    if (mapView.open || shared.open) {
      mapView.open = false;
      closeShared();
      setSide(true);
      focusSide();
      return;
    }
    setSide(!sideUi.open);
    if (sideUi.open) focusSide();
  }

  /** Atalho de acrescentar widget: abre a barra lateral (se fechada) e leva o foco a ela. */
  function showSide() {
    mapView.open = false;
    closeShared();
    setSide(true);
    focusSide();
  }

  function toggleLook() {
    if (lookOpen) {
      lookOpen = false;
      return;
    }
    const r = lookBtn!.getBoundingClientRect();
    lookPos = { top: r.bottom + 4, right: Math.max(8, window.innerWidth - r.right) };
    hex = look.bg ?? '';
    lookOpen = true;
    acctOpen = false;
  }

  function outside(ev: PointerEvent) {
    const t = ev.target as HTMLElement;
    if (lookOpen && !t.closest('.look') && !t.closest('.look-btn')) lookOpen = false;
    if (acctOpen && !t.closest('.acct') && !t.closest('.menu.right')) acctOpen = false;
  }

  function keys(ev: KeyboardEvent) {
    if (ev.key === 'Escape') {
      lookOpen = acctOpen = desksOpen = false;
      return;
    }
    if (keysUi.open) return;
    // Atalhos da mesa (personalizáveis). Sem Ctrl ou Alt, só valem fora de campos de texto.
    for (const id of ['desk.add', 'desk.help', 'desk.menu', 'desk.next', 'desk.prev', 'desk.map', 'global.toggle']) {
      if (!matches(ev, id)) continue;
      if (!/^(Ctrl|Alt)\+/.test(comboFor(id)) && typing(ev.target)) return;
      ev.preventDefault();
      if (id === 'desk.add') {
        desksOpen = lookOpen = acctOpen = false;
        showSide();
      } else if (id === 'desk.menu') {
        lookOpen = acctOpen = false;
        desksOpen = !desksOpen;
      } else if (id === 'desk.map') mapView.open = !mapView.open;
      else if (id === 'global.toggle') toggleGlobal();
      else if (id === 'desk.next') step(1);
      else if (id === 'desk.prev') step(-1);
      else {
        lookOpen = acctOpen = false;
        keysUi.open = true;
      }
      return;
    }
  }
</script>

<svelte:document onpointerdown={outside} onkeydown={keys} />

<header class="bar">
  <button class="btn ic side-btn" type="button" aria-label="Widgets" aria-expanded={sideUi.open && !mapView.open && !shared.open} title="Barra de widgets: acrescentar ou reabrir{comboFor('desk.add') ? ` (${comboFor('desk.add')})` : ''}{totalSaved ? ` · ${totalSaved} salvo${totalSaved > 1 ? 's' : ''}` : ''}" onclick={toggleSide}>
    <Icon name="menu" />
    {#if totalSaved}<span class="side-cnt" aria-hidden="true">{totalSaved}</span>{/if}
  </button>
  <DeskMenu bind:open={desksOpen} />
  <span class="sp"></span>
  <div class="bar-right">
    <span class="save" data-s={statusKind}>{STATUS[desk.status]}</span>
    <button class="btn" type="button" aria-pressed={mapView.open} onclickcapture={() => closeShared()} title="Mapa mental global, com widgets de todas as mesas{comboFor('desk.map') ? ` (${comboFor('desk.map')})` : ''}" onclick={() => (mapView.open = !mapView.open)}>Mapa global</button>
    {#if !mapView.open && !shared.open}<button class="btn" type="button" onclick={() => tidy(scroller?.clientWidth ?? 1200)}>Organizar</button>{/if}
    {#if globalUi.hidden && (calcUi.open || globalUi.bib)}
      <button class="btn gp-back" type="button" title="Os painéis globais estão escondidos{comboFor('global.toggle') ? ` (${comboFor('global.toggle')} mostra de novo)` : ''}" onclick={toggleGlobal}>Painéis escondidos</button>
    {/if}
    <button class="btn ic gbtn" type="button" aria-label="Bibliografia" aria-pressed={globalUi.bib} title="Bibliografia da conta (fica por cima de qualquer mesa)" onclick={() => (globalUi.bib ? closeBib() : openBib())}><Icon name="books" /></button>
    <button class="btn ic gbtn" type="button" aria-label="Calculadora" aria-pressed={calcUi.open} title="Calculadora (fica por cima de qualquer mesa)" onclick={() => { globalUi.hidden = false; calcUi.open = !calcUi.open; }}><Icon name="calc" /></button>
    {#if canFloat() && Object.keys(floatUi.open).length}
      <button class="btn" type="button" title="Esconde a mesa e deixa só as janelas dos widgets; o ícone da Mesa na bandeja do sistema a traz de volta" onclick={() => void hideDesk()}>Esconder mesa</button>
    {/if}
    <button class="btn ic gbtn" type="button" aria-label="Extensões" title="Extensões" onclick={onexts}><Icon name="puzzle" /></button>
    <button class="btn ic gbtn look-btn" type="button" bind:this={lookBtn} aria-label="Aparência" title="Aparência" aria-haspopup="dialog" aria-expanded={lookOpen} onclick={toggleLook}><Icon name="palette" /></button>
    <button class="btn ic gbtn" type="button" aria-label="Backup" title="Backup: guardar ou importar a mesa" onclick={onbackup}><Icon name="floppy" /></button>
    <button class="btn keys-btn" type="button" aria-label="Atalhos de teclado" title="Atalhos de teclado{comboFor('desk.help') ? ` (${comboFor('desk.help')})` : ''}" onclick={() => (keysUi.open = true)}>?</button>
    <div class="acct">
      <button class="btn" type="button" aria-haspopup="menu" aria-label="Conta" onclick={() => { acctOpen = !acctOpen; lookOpen = false; }}>
        <Icon name="user" />
      </button>
    </div>
  </div>
</header>

{#if lookOpen}
  <div class="look" role="dialog" aria-label="Aparência da mesa" style="top:{lookPos.top}px;right:{lookPos.right}px">
    <h3>Fundo da mesa</h3>
    <div class="swatches">
      <button type="button" class="bgsw theme" class:on={!look.bg} title="Seguir o tema claro ou escuro" aria-label="Seguir o tema" aria-pressed={!look.bg} onclick={() => { setLook({ bg: null }); hex = ''; }}></button>
      {#each SUGGESTED as c}
        <button type="button" class="bgsw" class:on={look.bg?.toLowerCase() === c.toLowerCase()} style="background:{c}" aria-label="Fundo {c}" aria-pressed={look.bg?.toLowerCase() === c.toLowerCase()} onclick={() => { setLook({ bg: c }); hex = c; }}></button>
      {/each}
    </div>
    <div class="row">
      <label for="look-hex">HEX</label>
      <input id="look-hex" class="inp hex" type="text" maxlength="7" placeholder="#DCE5E3" bind:value={hex} oninput={() => { if (isHex(hex)) setLook({ bg: hex.trim() }); }} />
      <input type="color" aria-label="Escolher na paleta" value={look.bg && look.bg.length === 7 ? look.bg : '#dce5e3'} oninput={(e) => { hex = e.currentTarget.value; setLook({ bg: hex }); }} />
    </div>
    <div class="err" role="status">{hex && !isHex(hex) ? 'Use o formato #RRGGBB ou #RGB.' : ''}</div>
    <label class="row" for="look-grid"><input id="look-grid" type="checkbox" checked={look.grid} onchange={(e) => setLook({ grid: e.currentTarget.checked })} /> Mostrar a grade</label>
    <label class="row" for="look-tools" title="Vale para widgets novos. Em cada widget, o botão de barra no cabeçalho mostra ou esconde a dele."><input id="look-tools" type="checkbox" checked={look.tools} onchange={(e) => setLook({ tools: e.currentTarget.checked })} /> Widgets novos com a barra de ferramentas visível</label>
  </div>
{/if}

{#if acctOpen}
  <div class="menu right" role="menu" style="top:52px">
    {#if session.user}
      <div class="who"><b>{session.user.name || session.user.email}</b>{session.user.email} · {ROLE_LABEL[session.user.role]}</div>
      {#if social.ready}
        <div class="mi"><button class="mi-b" type="button" role="menuitem" onclick={() => { acctOpen = false; socialUi.which = 'friends'; }}>Amigos{social.friends.some((f) => f.status === 'pending' && !f.outgoing) ? ' (pedido novo)' : ''}</button></div>
      {/if}
      {#if google.status !== 'unavailable' || session.user.role === 'admin'}
        <div class="mi"><button class="mi-b" type="button" role="menuitem" onclick={() => { acctOpen = false; googleUi.open = true; }}>{GOOGLE_AGENDA ? 'Google Drive e Agenda' : 'Google Drive'}{google.status === 'expired' ? ' (reconectar)' : google.status === 'on' || google.status === 'sleep' ? ' · conectado' : ''}</button></div>
      {/if}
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

<ShortcutsDialog />
