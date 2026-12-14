<script lang="ts">
  import { BUNDLED_FONTS, FONT_DEFAULT, okFont, type FontRole } from '../core/themes';
  import { canListFonts, listSystemFonts } from '../core/fonts';
  import { isTauri } from '../core/util';

  /**
   * Seletor de fonte de um papel (títulos, texto, notas manuscritas) no gerenciador de temas.
   * Botão com a fonte atual escrita nela mesma; abre uma lista com busca: a padrão, as fontes
   * que vêm com o app e as do computador (no app instalado, lidas na hora; no Chrome e no
   * Edge, depois de um clique que pede permissão). Um nome digitado que não está na lista
   * também pode ser usado.
   */
  let {
    role,
    label,
    value = '',
    disabled = false,
    onpick
  }: {
    role: FontRole;
    label: string;
    value?: string;
    disabled?: boolean;
    onpick: (name: string) => void;
  } = $props();

  /** Nome da fonte padrão de cada papel (a primeira da pilha). */
  const DEFAULT_NAME: Record<FontRole, string> = { display: 'Bricolage Grotesque', ui: 'IBM Plex Sans', hand: 'Caveat' };
  const MAX_SHOWN = 200;

  let open = $state(false);
  let q = $state('');
  let sys = $state<string[] | null>(null);
  let sysMsg = $state('');
  let active = $state(0);
  let box = $state<HTMLDivElement>();
  let search = $state<HTMLInputElement>();
  let btn = $state<HTMLButtonElement>();
  /** Lista posicionada pela tela: abre para cima quando não cabe embaixo. */
  let at = $state('');
  const POP_H = 330;
  function place() {
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    const w = Math.max(r.width, 260);
    const left = Math.max(8, Math.min(r.left, innerWidth - w - 8));
    const below = innerHeight - r.bottom - 8 >= POP_H || r.top < POP_H;
    at = `left:${left}px;width:${w}px;` + (below ? `top:${r.bottom + 4}px` : `bottom:${innerHeight - r.top + 4}px`);
  }

  const stack = (name: string) => (name ? `"${name}",${FONT_DEFAULT[role]}` : FONT_DEFAULT[role]);

  type Item = { name: string; label: string; group: string };
  const items = $derived.by(() => {
    const term = q.trim().toLowerCase();
    const hit = (n: string) => !term || n.toLowerCase().includes(term);
    const out: Item[] = [];
    if (!term) out.push({ name: '', label: `Padrão (${DEFAULT_NAME[role]})`, group: '' });
    for (const n of BUNDLED_FONTS) if (hit(n)) out.push({ name: n, label: n, group: 'Do app' });
    let shown = 0;
    for (const n of sys ?? []) {
      if (shown >= MAX_SHOWN) break;
      if (!BUNDLED_FONTS.includes(n) && hit(n)) {
        out.push({ name: n, label: n, group: 'Do computador' });
        shown++;
      }
    }
    const typed = q.trim();
    if (typed && okFont(typed) && !out.some((i) => i.name.toLowerCase() === typed.toLowerCase()))
      out.push({ name: typed, label: `Usar “${typed}”`, group: 'Digitada' });
    return out;
  });

  async function loadSys() {
    sysMsg = 'Lendo as fontes do computador…';
    const got = await listSystemFonts();
    sys = got;
    sysMsg = got ? '' : 'Não foi possível ler as fontes deste computador. Digite o nome de uma fonte instalada.';
  }

  function toggle() {
    if (disabled) return;
    open = !open;
    if (!open) return;
    q = '';
    active = 0;
    place();
    // No app instalado a lista sai sem pedir nada; no navegador, só com um clique (permissão).
    if (!sys && isTauri()) void loadSys();
    queueMicrotask(() => search?.focus());
  }

  function pick(name: string) {
    onpick(name);
    open = false;
  }

  function keys(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      open = false;
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      active = Math.min(items.length - 1, active + 1);
      scrollActive();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      active = Math.max(0, active - 1);
      scrollActive();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const it = items[active];
      if (it) pick(it.name);
    }
  }
  const scrollActive = () => queueMicrotask(() => box?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }));

  $effect(() => {
    void q;
    active = 0;
  });

  $effect(() => {
    if (!open) return;
    // a área do gerenciador rola: a lista acompanha o botão
    const move = () => place();
    window.addEventListener('scroll', move, true);
    window.addEventListener('resize', move);
    const off = (e: PointerEvent) => {
      if (box && !box.contains(e.target as Node)) open = false;
    };
    document.addEventListener('pointerdown', off, true);
    return () => {
      document.removeEventListener('pointerdown', off, true);
      window.removeEventListener('scroll', move, true);
      window.removeEventListener('resize', move);
    };
  });
</script>

<div class="fp" bind:this={box}>
  <button
    type="button"
    bind:this={btn}
    class="inp fp-btn"
    {disabled}
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-label="Fonte: {label}"
    title={disabled ? 'Tema pronto: duplique para escolher outra fonte' : 'Escolher a fonte'}
    style="font-family:{stack(value)}"
    onclick={toggle}
  >
    <span>{value || `Padrão (${DEFAULT_NAME[role]})`}</span><span class="fp-caret" aria-hidden="true">▾</span>
  </button>

  {#if open}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="fp-pop" style={at} onkeydown={keys}>
      <input bind:this={search} class="inp fp-q" type="search" placeholder="Buscar ou digitar o nome de uma fonte" aria-label="Buscar fonte" bind:value={q} />
      <div class="fp-list" role="listbox" aria-label="Fontes para {label}">
        {#each items as it, i (it.group + it.name)}
          {#if i === 0 || items[i - 1].group !== it.group}{#if it.group}<div class="fp-h" role="presentation">{it.group}</div>{/if}{/if}
          <button
            type="button"
            role="option"
            class="fp-item"
            aria-selected={i === active}
            class:cur={(value || '') === it.name}
            style="font-family:{stack(it.name)}"
            onmouseenter={() => (active = i)}
            onclick={() => pick(it.name)}>{it.label}</button
          >
        {:else}
          <p class="fp-empty">Nenhuma fonte com esse nome.</p>
        {/each}
      </div>
      <div class="fp-foot">
        {#if !sys && canListFonts() && !isTauri()}
          <button class="btn" type="button" onclick={loadSys}>Mostrar as fontes do computador</button>
        {/if}
        {#if sysMsg}<span class="muted small" role="status">{sysMsg}</span>
        {:else if sys}<span class="muted small">{sys.length} fontes neste computador.</span>
        {:else if !canListFonts()}<span class="muted small">Este navegador não lista as fontes do computador: digite o nome de uma fonte instalada.</span>{/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .fp { position: relative; min-width: 0; }
  .fp-btn { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px; cursor: pointer; text-align: left; font-size: 14px; }
  .fp-btn span:first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .fp-btn:disabled { cursor: not-allowed; opacity: 0.65; }
  .fp-caret { flex: none; font-size: 10px; color: var(--muted); }
  .fp-pop { position: fixed; z-index: 10; max-height: 330px; box-sizing: border-box; background: var(--panel); border: 1px solid var(--line); border-radius: 10px; box-shadow: var(--shadow); padding: 6px; display: flex; flex-direction: column; gap: 6px; }
  .fp-q { width: 100%; box-sizing: border-box; }
  .fp-list { flex: 1; min-height: 0; max-height: 240px; overflow: auto; display: flex; flex-direction: column; }
  .fp-h { font: 600 11px/1.6 var(--f-ui); text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); padding: 6px 6px 2px; }
  .fp-item { border: 0; background: transparent; color: var(--ink); text-align: left; padding: 5px 8px; border-radius: 6px; cursor: pointer; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .fp-item[aria-selected='true'] { background: var(--panel-2); }
  .fp-item.cur { box-shadow: inset 3px 0 0 var(--accent); }
  .fp-empty { margin: 6px; color: var(--muted); font-size: 12px; }
  .fp-foot { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .small { font-size: 12px; }
</style>
