<script lang="ts">
  import { SUGGESTED, isHex, look, setLook, sys } from '../core/appearance.svelte';
  import { deskName, desks } from '../core/desks.svelte';
  import { allThemes, current, deskLook, setDeskLook, themeCtx, themeUi } from '../core/theme.svelte';
  import { AUTO, resolveTheme, type Theme } from '../core/themes';
  import { themes } from '../core/appearance.svelte';
  import ThemeSwatch from './ThemeSwatch.svelte';

  /**
   * Aparência (0.8.0, M4): o tema da conta, e o tema, o fundo e a grade da mesa aberta.
   * Sem mesa (mapa global, mesa compartilhada), fundo e grade são os padrões da conta.
   */
  let { top, right, onclose }: { top: number; right: number; onclose: () => void } = $props();

  const key = $derived(themeCtx.desk && desks.items[themeCtx.desk] ? themeCtx.desk : null);
  const dl = $derived(deskLook(key));
  const list = $derived(allThemes());
  const autoTheme = $derived(resolveTheme(AUTO, [], sys.dark));
  const accountTheme = $derived(resolveTheme(look.theme, themes.custom, sys.dark));
  /** Fundo em uso aqui (da mesa ou o padrão da conta) e se é da mesa. */
  const bg = $derived(key && dl.bg !== undefined ? dl.bg : look.bg);
  const grid = $derived(key && dl.grid !== undefined ? dl.grid : look.grid);
  let hex = $state(current().bg ?? '');

  function setBg(v: string | null) {
    if (key) setDeskLook(key, { bg: v });
    else setLook({ bg: v });
    hex = v ?? '';
  }
  function setGrid(v: boolean) {
    if (key) setDeskLook(key, { grid: v });
    else setLook({ grid: v });
  }
  const label = (t: Theme) => t.name;
</script>

<div class="look" role="dialog" aria-label="Aparência" style="top:{top}px;right:{right}px">
  <h3>Tema da conta</h3>
  <div class="themes" role="radiogroup" aria-label="Tema da conta">
    <button type="button" role="radio" class="th" aria-checked={look.theme === AUTO} title="Claro ou Escuro, como o sistema" onclick={() => setLook({ theme: AUTO })}>
      <ThemeSwatch theme={autoTheme} size="s" /><span>Automático</span>
    </button>
    {#each list as t (t.id)}
      <button type="button" role="radio" class="th" aria-checked={look.theme === t.id} onclick={() => setLook({ theme: t.id })}>
        <ThemeSwatch theme={t} size="s" /><span>{label(t)}</span>
      </button>
    {/each}
  </div>

  {#if key}
    <h3>Esta mesa <span class="muted">· {deskName(key)}</span></h3>
    <label class="row">Tema
      <select class="inp" aria-label="Tema desta mesa" value={dl.theme ?? ''} onchange={(e) => setDeskLook(key, { theme: e.currentTarget.value || undefined })}>
        <option value="">O da conta ({look.theme === AUTO ? 'Automático' : accountTheme.name})</option>
        <option value={AUTO}>Automático</option>
        {#each list as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
      </select>
    </label>
  {:else}
    <p class="muted small">No mapa global e na mesa compartilhada vale o tema da conta. O fundo e a grade abaixo são os padrões das mesas.</p>
  {/if}

  <div class="row between">
    <b class="small">Fundo{key ? ' desta mesa' : ''}</b>
    {#if key && dl.bg !== undefined}<button class="linkbtn small" type="button" onclick={() => { setDeskLook(key, { bg: undefined }); hex = look.bg ?? ''; }}>usar o da conta</button>{/if}
  </div>
  <div class="swatches">
    <button type="button" class="bgsw theme" class:on={!bg} title="O fundo do tema" aria-label="Fundo do tema" aria-pressed={!bg} style="background:{current(key).theme.c.desk}" onclick={() => setBg(null)}></button>
    {#each SUGGESTED as c}
      <button type="button" class="bgsw" class:on={bg?.toLowerCase() === c.toLowerCase()} style="background:{c}" aria-label="Fundo {c}" aria-pressed={bg?.toLowerCase() === c.toLowerCase()} onclick={() => setBg(c)}></button>
    {/each}
  </div>
  <div class="row">
    <label for="look-hex">HEX</label>
    <input id="look-hex" class="inp hex" type="text" maxlength="7" placeholder="#DCE5E3" bind:value={hex} oninput={() => { if (isHex(hex)) setBg(hex.trim()); }} />
    <input type="color" aria-label="Escolher na paleta" value={bg && bg.length === 7 ? bg : '#dce5e3'} oninput={(e) => setBg(e.currentTarget.value)} />
  </div>
  <div class="err" role="status">{hex && !isHex(hex) ? 'Use o formato #RRGGBB ou #RGB.' : ''}</div>
  <label class="row" for="look-grid"><input id="look-grid" type="checkbox" checked={grid} onchange={(e) => setGrid(e.currentTarget.checked)} /> Mostrar a grade{key ? ' nesta mesa' : ''}</label>
  <hr />
  <label class="row" for="look-tools" title="Vale para widgets novos. Em cada widget, o botão de barra no cabeçalho mostra ou esconde a dele."><input id="look-tools" type="checkbox" checked={look.tools} onchange={(e) => setLook({ tools: e.currentTarget.checked })} /> <span>Widgets novos com a barra de ferramentas visível</span></label>
  <button class="btn" type="button" onclick={() => { onclose(); themeUi.open = true; }}>Gerenciar temas…</button>
</div>

<style>
  .themes { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; }
  .th { display: flex; align-items: center; gap: 6px; padding: 4px 6px; border: 1px solid transparent; border-radius: 8px; background: transparent; cursor: pointer; text-align: left; font-size: 12.5px; min-width: 0; }
  .th span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .th:hover { background: var(--panel-2); }
  .th[aria-checked='true'] { border-color: var(--accent); background: var(--panel-2); }
  .small { font-size: 12px; }
  .between { justify-content: space-between; }
  hr { border: 0; border-top: 1px solid var(--line); margin: 2px 0; width: 100%; }
  select.inp { flex: 1; min-width: 0; }
  label.row { gap: 8px; font-size: 13px; align-items: flex-start; }
  label.row input[type='checkbox'] { margin-top: 2px; flex: none; }
  label.row:has(select) { align-items: center; }
</style>
