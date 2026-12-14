<script lang="ts">
  import { onMount } from 'svelte';
  import { KATEX, LATEX_MAX, SNIPPETS, loadKatex } from './math';

  /**
   * Editor de fórmulas (KaTeX): código LaTeX, na linha ou em bloco, prévia ao vivo e modelos.
   * Ctrl+Enter grava; Esc cancela.
   */
  let {
    latex: start = '',
    block: startBlock = false,
    editing = false,
    anchor,
    onsave,
    onremove,
    oncancel
  }: {
    latex?: string;
    block?: boolean;
    /** Editando uma fórmula que já existe (mostra "Remover"). */
    editing?: boolean;
    /** Elemento junto do qual a janela aparece. */
    anchor: HTMLElement;
    onsave: (latex: string, block: boolean) => void;
    onremove: () => void;
    oncancel: () => void;
  } = $props();

  let code = $state(start);
  let block = $state(startBlock);
  let area: HTMLTextAreaElement;
  let preview: HTMLDivElement;
  let error = $state('');
  let group = $state(SNIPPETS[0].group);
  const groups = [...new Set(SNIPPETS.map((s) => s.group))];
  let pos = $state({ top: 0, left: 0 });

  onMount(() => {
    const r = anchor.getBoundingClientRect();
    const W = Math.min(440, innerWidth - 16);
    pos = { left: Math.max(8, Math.min(r.left, innerWidth - W - 8)), top: Math.max(8, Math.min(r.top + 8, innerHeight - 420)) };
    area.focus();
    area.select();
  });

  // prévia ao vivo
  $effect(() => {
    const c = code;
    const b = block;
    void loadKatex().then((katex) => {
      if (!preview) return;
      if (!c.trim()) {
        preview.textContent = '';
        error = '';
        return;
      }
      try {
        katex.render(c, preview, { ...KATEX, throwOnError: true, displayMode: b });
        error = '';
      } catch (e) {
        katex.render(c, preview, { ...KATEX, displayMode: b });
        error = e instanceof Error ? e.message.replace(/^KaTeX parse error: /, '') : 'Código com erro.';
      }
    });
  });

  /** Põe o modelo no cursor; o primeiro grupo { } fica selecionado para digitar por cima. */
  function put(tex: string) {
    const a = area.selectionStart, b = area.selectionEnd;
    const sel = code.slice(a, b);
    let ins = tex;
    // com texto selecionado, ele vai para dentro do primeiro { }
    if (sel && /\{[^{}]*\}/.test(tex)) ins = tex.replace(/\{[^{}]*\}/, `{${sel}}`);
    code = (code.slice(0, a) + ins + code.slice(b)).slice(0, LATEX_MAX);
    queueMicrotask(() => {
      area.focus();
      const m = sel ? null : ins.match(/\{([^{}]*)\}/);
      if (m && m.index !== undefined) area.setSelectionRange(a + m.index + 1, a + m.index + 1 + m[1].length);
      else area.setSelectionRange(a + ins.length, a + ins.length);
    });
  }

  function keys(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      oncancel();
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      save();
    }
  }
  function save() {
    if (code.trim()) onsave(code, block);
    else if (editing) onremove();
    else oncancel();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="mx" role="dialog" aria-label="Fórmula" tabindex="-1" style="top:{pos.top}px;left:{pos.left}px" onkeydown={keys}>
  <div class="mx-h">
    <b>Fórmula</b>
    <span class="mx-seg" role="radiogroup" aria-label="Posição da fórmula">
      <button type="button" role="radio" aria-checked={!block} onclick={() => (block = false)}>Na linha</button>
      <button type="button" role="radio" aria-checked={block} onclick={() => (block = true)}>Em bloco</button>
    </span>
  </div>
  <textarea bind:this={area} class="inp mx-code" rows="3" maxlength={LATEX_MAX} spellcheck="false" aria-label="Código LaTeX da fórmula" placeholder={'\\frac{a}{b} + x^2'} bind:value={code}></textarea>
  <div class="mx-prev" class:empty={!code.trim()} aria-label="Prévia" bind:this={preview}></div>
  <div class="mx-err" role="status">{error}</div>
  <div class="mx-tabs" role="tablist" aria-label="Modelos">
    {#each groups as g (g)}
      <button type="button" role="tab" aria-selected={group === g} onclick={() => (group = g)}>{g}</button>
    {/each}
  </div>
  <div class="mx-snips">
    {#each SNIPPETS.filter((s) => s.group === group) as s (s.tex)}
      <button type="button" class="btn" title={s.tex} onclick={() => put(s.tex)}>{s.label}</button>
    {/each}
  </div>
  <div class="mx-foot">
    <small class="muted">No texto: <code>$x^2$</code> na linha, <code>$$…$$</code> em bloco. Ctrl+Enter grava.</small>
    <span class="row">
      {#if editing}<button class="btn danger" type="button" onclick={onremove}>Remover</button>{/if}
      <button class="btn" type="button" onclick={oncancel}>Cancelar</button>
      <button class="btn pri" type="button" disabled={!code.trim() && !editing} onclick={save}>{editing ? 'Atualizar' : 'Inserir'}</button>
    </span>
  </div>
</div>

<style>
  .mx { position: fixed; z-index: 99990; width: min(440px, calc(100vw - 16px)); background: var(--panel); color: var(--ink); border: 1px solid var(--line); border-radius: 12px; box-shadow: var(--shadow); padding: 10px; display: flex; flex-direction: column; gap: 6px; font: 13px/1.4 var(--f-ui); }
  .mx-h { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .mx-seg { display: inline-flex; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
  .mx-seg button { border: 0; background: transparent; padding: 3px 10px; cursor: pointer; font: inherit; color: inherit; }
  .mx-seg button[aria-checked='true'] { background: var(--accent); color: var(--accent-ink); }
  .mx-code { font: 13px/1.4 'IBM Plex Mono', monospace; resize: vertical; min-height: 54px; }
  .mx-prev { min-height: 44px; max-height: 160px; overflow: auto; padding: 6px 8px; border: 1px dashed var(--line); border-radius: 8px; background: var(--paper); display: flex; align-items: center; justify-content: center; font-size: 16px; }
  .mx-prev.empty::before { content: 'A prévia aparece aqui'; color: var(--muted); font-size: 12px; }
  .mx-err { min-height: 1em; color: var(--warn); font-size: 12px; }
  .mx-tabs { display: flex; gap: 2px; border-bottom: 1px solid var(--line); }
  .mx-tabs button { border: 0; background: transparent; padding: 3px 8px; cursor: pointer; font: inherit; color: var(--muted); border-bottom: 2px solid transparent; }
  .mx-tabs button[aria-selected='true'] { color: var(--ink); border-bottom-color: var(--accent); }
  .mx-snips { display: flex; flex-wrap: wrap; gap: 4px; max-height: 96px; overflow: auto; }
  .mx-snips .btn { padding: 2px 8px; min-width: 30px; }
  .mx-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  .mx-foot code { font-size: 11px; }
  .mx-foot .row { gap: 6px; margin-left: auto; }
</style>
