<script lang="ts">
  import { look, setLook, setThemes, themes, THEMES_MAX } from '../core/appearance.svelte';
  import { deskName, desks } from '../core/desks.svelte';
  import { allThemes, setDeskLook, themeCtx, themeUi } from '../core/theme.svelte';
  import { AUTO, BUNDLED_FONTS, EDITABLE, FONT_LABEL, NAME_MAX, contrastIssues, derive, fontStack, isHex, newThemeId, okFont, type ColorKey, type FontRole, type Theme } from '../core/themes';
  import { canListFonts, fontAvailable, listSystemFonts } from '../core/fonts';
  import { ask } from '../ui/dialogs.svelte';
  import ThemeSwatch from './ThemeSwatch.svelte';

  /**
   * Gerenciador de temas (0.8.0, M4): ver os temas prontos e os próprios, duplicar um para
   * editar cores e fontes, aplicar na conta ou na mesa aberta, e excluir os próprios.
   */
  let dlg: HTMLDialogElement;
  let selId = $state('claro');
  let sysFonts = $state<string[] | null>(null);
  let fontsMsg = $state('');

  $effect(() => {
    if (themeUi.open && !dlg.open) {
      const cur = themeCtx.desk ? desks.items[themeCtx.desk]?.look?.theme : undefined;
      const want = cur ?? look.theme;
      selId = allThemes().some((t) => t.id === want) ? want : 'claro';
      dlg.showModal();
    } else if (!themeUi.open && dlg.open) dlg.close();
  });

  const list = $derived(allThemes());
  const sel = $derived(list.find((t) => t.id === selId) ?? list[0]);
  const editable = $derived(!sel.builtin);
  const issues = $derived(contrastIssues(sel));
  const deskKey = $derived(themeCtx.desk && desks.items[themeCtx.desk] ? themeCtx.desk : null);
  const usedBy = $derived(desks.list.filter((d) => d.look?.theme === sel.id).map((d) => d.name));

  function update(next: Theme) {
    setThemes(themes.custom.map((t) => (t.id === next.id ? next : t)));
  }
  function setColor(k: ColorKey, v: string) {
    if (!editable || !isHex(v)) return;
    update({ ...derive(sel, { [k]: v }), id: sel.id, name: sel.name, f: { ...sel.f } });
  }
  function setFont(role: FontRole, v: string) {
    if (!editable) return;
    const f = { ...sel.f };
    if (v && okFont(v)) f[role] = v.trim();
    else delete f[role];
    update({ ...sel, f });
  }
  function rename(v: string) {
    if (editable) update({ ...sel, name: v.slice(0, NAME_MAX) || 'Tema' });
  }

  function duplicate() {
    if (themes.custom.length >= THEMES_MAX) return void ask('Limite de temas', `São no máximo ${THEMES_MAX} temas próprios. Exclua algum para criar outro.`, [['', 'Ok']]);
    const id = newThemeId(list.map((t) => t.id));
    const copy: Theme = { ...derive(sel, {}), id, name: `${sel.name} (cópia)`.slice(0, NAME_MAX), f: { ...sel.f } };
    setThemes([...themes.custom, copy]);
    selId = id;
  }

  async function remove() {
    if (!editable) return;
    const where = [look.theme === sel.id ? 'a conta' : '', ...usedBy.map((n) => `a mesa “${n}”`)].filter(Boolean);
    const r = await ask(
      `Excluir o tema “${sel.name}”?`,
      where.length ? `Ele está em uso em ${where.join(', ')}, que volta${where.length > 1 ? 'm' : ''} ao tema automático.` : 'Esta ação não pode ser desfeita.',
      [['y', 'Excluir', 'danger'], ['', 'Cancelar']]
    );
    if (r !== 'y') return;
    const id = sel.id;
    if (look.theme === id) setLook({ theme: AUTO });
    for (const d of desks.list) if (d.look?.theme === id) setDeskLook(d.id, { theme: undefined });
    setThemes(themes.custom.filter((t) => t.id !== id));
    selId = 'claro';
  }

  async function loadFonts() {
    fontsMsg = 'Lendo as fontes do computador…';
    const got = await listSystemFonts();
    sysFonts = got;
    fontsMsg = got ? `${got.length} fontes encontradas neste computador.` : 'Não foi possível ler as fontes aqui. Digite o nome da fonte.';
  }

  /** Opções de cada fonte: padrão, as do app e as do computador (se lidas). */
  const fontOptions = $derived([...BUNDLED_FONTS, ...(sysFonts ?? []).filter((n) => !BUNDLED_FONTS.includes(n))]);
  const missing = (name?: string) => !!name && !fontAvailable(name);
</script>

<dialog bind:this={dlg} class="social thm" aria-label="Temas" onclose={() => (themeUi.open = false)}>
  <h2>Temas</h2>
  <div class="thm-body">
    <div class="thm-list" role="listbox" aria-label="Temas">
      {#each list as t (t.id)}
        <button type="button" role="option" class="thm-item" aria-selected={t.id === selId} onclick={() => (selId = t.id)}>
          <ThemeSwatch theme={t} /><span>{t.name}{#if !t.builtin}<small class="muted"> · próprio</small>{/if}</span>
        </button>
      {/each}
    </div>

    <div class="thm-ed">
      <div class="row wrap">
        {#if editable}
          <input class="inp thm-name" type="text" aria-label="Nome do tema" maxlength={NAME_MAX} value={sel.name} onchange={(e) => rename(e.currentTarget.value.trim())} />
        {:else}
          <b class="thm-title">{sel.name}</b><span class="muted small">tema pronto: duplique para editar</span>
        {/if}
      </div>

      <div class="thm-preview" style="background:{sel.c.desk};font-family:{fontStack('ui', sel.f.ui)}">
        <div class="thm-card" style="background:{sel.c.panel};color:{sel.c.ink};border-color:{sel.c.line}">
          <div class="thm-head" style="background:{sel.c.panel2};border-color:{sel.c.line};font-family:{fontStack('display', sel.f.display)}">Caderno</div>
          <p>Texto de exemplo <span style="color:{sel.c.muted}">e texto secundário.</span></p>
          <span class="thm-btn" style="background:{sel.c.accent};color:{sel.c.accentInk}">Destaque</span>
          <span class="thm-hand" style="font-family:{fontStack('hand', sel.f.hand)}">nota à mão</span>
        </div>
      </div>

      <h3>Cores</h3>
      <div class="thm-colors">
        {#each EDITABLE as { k, label } (k)}
          <label class="thm-color">
            <input type="color" value={sel.c[k]} disabled={!editable} aria-label={label} oninput={(e) => setColor(k, e.currentTarget.value)} />
            <span>{label}</span>
            <code>{sel.c[k]}</code>
          </label>
        {/each}
      </div>
      {#if issues.length}
        <ul class="thm-warn" role="status">{#each issues as i (i)}<li>{i}</li>{/each}</ul>
      {/if}

      <h3>Fontes</h3>
      <div class="thm-fonts">
        {#each ['display', 'ui', 'hand'] as const as role (role)}
          <label class="thm-font">
            <span>{FONT_LABEL[role]}</span>
            <input class="inp" type="text" list="thm-fontlist" placeholder="Padrão" disabled={!editable} value={sel.f[role] ?? ''} aria-label="Fonte: {FONT_LABEL[role]}" onchange={(e) => setFont(role, e.currentTarget.value)} />
            {#if missing(sel.f[role])}<small class="warn-txt">Não instalada aqui: usa a padrão.</small>{/if}
          </label>
        {/each}
        <datalist id="thm-fontlist">{#each fontOptions as n (n)}<option value={n}></option>{/each}</datalist>
      </div>
      {#if editable}
        <div class="row wrap">
          {#if canListFonts() && !sysFonts}<button class="btn" type="button" onclick={loadFonts}>Usar fontes do computador</button>{/if}
          <span class="muted small" role="status">{fontsMsg || 'Digite o nome de uma fonte instalada ou escolha na lista.'}</span>
        </div>
      {/if}

      <div class="row wrap thm-actions">
        <button class="btn pri" type="button" disabled={look.theme === sel.id} onclick={() => setLook({ theme: sel.id })}>{look.theme === sel.id ? 'Tema da conta' : 'Usar na conta'}</button>
        {#if deskKey}
          <button class="btn" type="button" disabled={desks.items[deskKey]?.look?.theme === sel.id} onclick={() => setDeskLook(deskKey, { theme: sel.id })}>Usar em “{deskName(deskKey)}”</button>
        {/if}
        <button class="btn" type="button" onclick={duplicate}>Duplicar</button>
        {#if editable}<button class="btn danger" type="button" onclick={remove}>Excluir</button>{/if}
      </div>
      {#if usedBy.length}<p class="muted small">Em uso nas mesas: {usedBy.join(', ')}.</p>{/if}
    </div>
  </div>
  <div class="row" style="justify-content:flex-end;margin-top:12px">
    <button class="btn" type="button" onclick={() => (themeUi.open = false)}>Fechar</button>
  </div>
</dialog>

<style>
  .thm { width: min(760px, calc(100vw - 24px)); }
  .thm-body { display: grid; grid-template-columns: 200px 1fr; gap: 14px; }
  .thm-list { display: flex; flex-direction: column; gap: 2px; max-height: 60vh; overflow: auto; }
  .thm-item { display: flex; align-items: center; gap: 8px; padding: 5px 6px; border: 1px solid transparent; border-radius: 8px; background: transparent; cursor: pointer; text-align: left; font-size: 13px; }
  .thm-item span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .thm-item:hover { background: var(--panel-2); }
  .thm-item[aria-selected='true'] { border-color: var(--accent); background: var(--panel-2); }
  .thm-ed { display: flex; flex-direction: column; gap: 8px; min-width: 0; max-height: 60vh; overflow: auto; padding-right: 4px; }
  .thm-ed h3 { margin: 6px 0 0; font: 700 13px var(--f-display); }
  .thm-name { flex: 1; min-width: 0; font-weight: 600; }
  .thm-title { font: 700 15px var(--f-display); }
  .thm-preview { border-radius: 10px; padding: 14px; border: 1px solid var(--line); }
  .thm-card { border: 1px solid; border-radius: 8px; overflow: hidden; max-width: 320px; }
  .thm-head { padding: 4px 8px; font-weight: 600; font-size: 13px; border-bottom: 1px solid; }
  .thm-card p { margin: 6px 8px; font-size: 13px; }
  .thm-btn { display: inline-block; margin: 0 8px 8px; padding: 3px 10px; border-radius: 6px; font-size: 12px; font-weight: 600; }
  .thm-hand { font-size: 18px; margin-left: 4px; }
  .thm-colors { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 4px 10px; }
  .thm-color { display: flex; align-items: center; gap: 8px; font-size: 13px; }
  .thm-color span { flex: 1; }
  .thm-color code { font-size: 11px; color: var(--muted); }
  .thm-color input[type='color'] { width: 34px; height: 26px; padding: 0; border: 1px solid var(--line); border-radius: 6px; background: transparent; }
  .thm-warn { margin: 0; padding: 6px 8px 6px 24px; border-radius: 8px; background: var(--panel-2); color: var(--warn); font-size: 12px; }
  .thm-fonts { display: grid; gap: 6px; }
  .thm-font { display: grid; grid-template-columns: 130px 1fr; align-items: center; gap: 4px 8px; font-size: 13px; }
  .thm-font small { grid-column: 2; }
  .warn-txt { color: var(--warn); }
  .small { font-size: 12px; }
  .wrap { flex-wrap: wrap; gap: 6px; align-items: center; }
  .thm-actions { margin-top: 6px; }
  @media (max-width: 640px) { .thm-body { grid-template-columns: 1fr; } .thm-list { max-height: 150px; } }
</style>
