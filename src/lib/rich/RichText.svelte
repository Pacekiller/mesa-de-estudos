<script lang="ts">
  import { getContext, onMount, untrack } from 'svelte';
  import type { Editor } from '@tiptap/core';
  import { hint } from '../core/shortcuts.svelte';
  import { sanitize } from './convert';
  import { addImage, imageUrl } from '../core/files.svelte';
  import { toast } from '../ui/dialogs.svelte';

  import { closePicker, goTo, labelOf, openPicker, pickerKey, watchLabel } from '../core/mentions.svelte';
  import MathEditor from './MathEditor.svelte';
  import { renderMathIn } from './math';

  const imgHost = { add: addImage, url: (k: string) => imageUrl(k), error: (m: string) => toast(m) };
  const mentionApi = {
    label: (id: string, line: number | null) => labelOf(id, line),
    watch: watchLabel,
    go: (id: string, line?: number) => void goTo(id, line),
    open: openPicker,
    close: (owner: unknown) => closePicker(owner),
    key: pickerKey
  };

  type Lib = typeof import('./editor');

  let {
    html,
    onchange,
    toolbar = 'mini',
    placeholder = '',
    label = 'Texto',
    autofocus = false,
    images = false,
    cls = '',
    wrap = true,
    onwrap
  }: {
    html: string;
    onchange: (html: string) => void;
    /**
     * full: barra completa (Caderno); mini: formatação básica e listas; text: só negrito,
     * itálico, sublinhado e tachado (caixas de texto da Imagem); none: só atalhos.
     */
    toolbar?: 'full' | 'mini' | 'text' | 'none';
    placeholder?: string;
    label?: string;
    autofocus?: boolean;
    /** Aceita imagens: colar, soltar e botão "Imagem" (guardadas à parte, ver files.svelte.ts). */
    images?: boolean;
    cls?: string;
    /** Quebra de linha automática (desligada, as linhas longas rolam para o lado). */
    wrap?: boolean;
    /** Com isto, a barra completa mostra o botão de ligar/desligar a quebra de linha. */
    onwrap?: (on: boolean) => void;
  } = $props();

  /** Dentro da mesa compartilhada (somente leitura): sem edição e sem barra. */
  const readonly = getContext<boolean>('mesa:readonly') === true;
  const bar = $derived(readonly ? 'none' : toolbar);

  let host: HTMLDivElement;
  let root: HTMLDivElement;
  /** Fórmula sendo editada (pos -1: nova). */
  let math = $state<{ latex: string; block: boolean; pos: number } | null>(null);
  function openMath() {
    if (!ed || !lib) return;
    lib.run(ed, 'ed.math');
  }
  function saveMath(latex: string, block: boolean) {
    const hit = math;
    math = null;
    if (ed && lib && hit) lib.putMath(ed, latex, block, hit.pos >= 0 ? hit.pos : undefined);
  }
  function removeMath() {
    const hit = math;
    math = null;
    if (ed && lib && hit && hit.pos >= 0) lib.putMath(ed, '', hit.block, hit.pos);
  }
  // Enquanto o editor carrega, o HTML aparece como prévia: as fórmulas já desenhadas.
  const drawMath = (node: HTMLElement, _h?: string) => {
    renderMathIn(node);
    return { update: () => renderMathIn(node) };
  };
  let lib = $state<Lib | null>(null);
  let ed = $state<Editor | null>(null);
  let tick = $state(0);
  let last = untrack(() => html ?? '');
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: string | null = null;

  function flush() {
    clearTimeout(timer);
    timer = undefined;
    if (pending === null) return;
    const h = pending;
    pending = null;
    onchange(h);
  }

  onMount(() => {
    let dead = false;
    void import('./editor').then((m) => {
      if (dead) return;
      lib = m;
      ed = m.createRich({
        el: host,
        html: last,
        placeholder,
        label,
        images: images ? imgHost : undefined,
        editable: !readonly,
        mentions: mentionApi,
        onMath: readonly ? undefined : (hit) => (math = hit),
        onChange: (h) => {
          last = h;
          pending = h;
          clearTimeout(timer);
          timer = setTimeout(flush, 250);
        },
        // O editor pode perder o foco ao sair da tela, no meio de uma atualização: as reações
        // ficam para logo depois (gravar estado durante a atualização da tela é proibido).
        onTransaction: () => queueMicrotask(() => tick++),
        onBlur: () =>
          queueMicrotask(() => {
            flush();
            // Chegou alteração de outro dispositivo enquanto se escrevia e nada local ficou por gravar.
            const h = html ?? '';
            if (ed && !ed.isDestroyed && h !== last) {
              last = h;
              ed.commands.setContent(h, { emitUpdate: false });
            }
          })
      });
      if (autofocus) ed.commands.focus('end');
    });
    return () => {
      dead = true;
      flush();
      ed?.destroy();
    };
  });

  // Conteúdo alterado fora daqui (outro dispositivo, restauração): atualiza se não estiver escrevendo.
  $effect(() => {
    const h = html ?? '';
    if (!ed || h === last || pending !== null || ed.isFocused) return;
    last = h;
    ed.commands.setContent(h, { emitUpdate: false });
  });

  // `tick` muda a cada transação do editor e faz estes valores serem lidos de novo.
  const on = (name: string) => tick >= 0 && (ed?.isActive(name) ?? false);
  const list = $derived(tick >= 0 && ed && lib ? lib.activeList(ed) : null);
  const font = $derived(tick >= 0 ? (ed?.getAttributes('textStyle').fontFamily as string) || '' : '');
  const size = $derived(tick >= 0 ? (ed?.getAttributes('textStyle').fontSize as string) || '' : '');
  const color = $derived(tick >= 0 ? (ed?.getAttributes('textStyle').color as string) || '' : '');
  let colorOpen = $state(false);
  /** Cores básicas, legíveis no tema claro e no escuro. */
  const COLORS: [string, string][] = [
    ['', 'Cor padrão'], ['#D93025', 'Vermelho'], ['#E8710A', 'Laranja'], ['#1E8E3E', 'Verde'],
    ['#1A73E8', 'Azul'], ['#9334E6', 'Roxo'], ['#80868B', 'Cinza']
  ];
  function pickColor(c: string) {
    if (ed && lib) lib.setColor(ed, c);
    colorOpen = false;
  }

  const act = (id: string) => ed && lib && lib.run(ed, id);
  let picker = $state<HTMLInputElement>();
  function picked(ev: Event) {
    const inp = ev.currentTarget as HTMLInputElement;
    const list = [...(inp.files ?? [])];
    inp.value = '';
    if (ed && lib && list.length) void lib.insertImages(ed, imgHost, list);
  }
  const keep = (ev: MouseEvent) => {
    if ((ev.target as HTMLElement).closest('button')) ev.preventDefault();
  };
</script>

<div class="rt rt-{bar} {cls}" class:nowrap={!wrap} bind:this={root}>
  {#if bar !== 'none'}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="rt-bar" role="toolbar" aria-label="Formatação" tabindex="-1" onmousedown={keep}>
      <button class="btn" type="button" title={hint('ed.bold')} aria-label="Negrito" aria-pressed={on('bold')} onclick={() => act('ed.bold')}><b>N</b></button>
      <button class="btn" type="button" title={hint('ed.italic')} aria-label="Itálico" aria-pressed={on('italic')} onclick={() => act('ed.italic')}><i>I</i></button>
      <button class="btn" type="button" title={hint('ed.underline')} aria-label="Sublinhado" aria-pressed={on('underline')} onclick={() => act('ed.underline')}><u>S</u></button>
      <button class="btn" type="button" title={hint('ed.strike')} aria-label="Tachado" aria-pressed={on('strike')} onclick={() => act('ed.strike')}><s>T</s></button>
      <button class="btn rt-math" type="button" title={hint('ed.math')} aria-label="Fórmula" aria-expanded={!!math} onclick={openMath}>∑</button>
      {#if toolbar !== 'text'}
      <button class="btn" type="button" title={hint('ed.highlight')} aria-label="Marca-texto" aria-pressed={on('highlight')} onclick={() => act('ed.highlight')}><span class="rt-hl">M</span></button>
      <span class="sep"></span>
      <button class="btn" type="button" title={hint('ed.bullet')} aria-label="Lista com marcadores" aria-pressed={list === 'bullet'} onclick={() => act('ed.bullet')}>•</button>
      {#if toolbar === 'full'}
        <button class="btn" type="button" title={hint('ed.dash')} aria-label="Lista com travessão" aria-pressed={list === 'dash'} onclick={() => act('ed.dash')}>–</button>
        <button class="btn" type="button" title={hint('ed.ordered')} aria-label="Lista numerada" aria-pressed={list === 'ordered'} onclick={() => act('ed.ordered')}>1.</button>
        <button class="btn" type="button" title={hint('ed.alpha')} aria-label="Lista com letras" aria-pressed={list === 'alpha'} onclick={() => act('ed.alpha')}>a)</button>
      {/if}
      <button class="btn" type="button" title={hint('ed.task')} aria-label="Lista de checkbox" aria-pressed={list === 'task'} onclick={() => act('ed.task')}>☐</button>
      {/if}
      {#if toolbar === 'full'}
        <span class="sep"></span>
        <button class="btn" type="button" title="Diminuir recuo (Shift+Tab)" aria-label="Diminuir recuo" onclick={() => act('outdent')}>⇤</button>
        <button class="btn" type="button" title="Aumentar recuo (Tab)" aria-label="Aumentar recuo" onclick={() => act('indent')}>⇥</button>
        <span class="sep"></span>
        <select class="btn" aria-label="Tipo de fonte" value={font} onchange={(e) => ed && lib?.setFont(ed, e.currentTarget.value)}>
          <option value="">Fonte padrão</option>
          <option value="Literata">Serifada</option>
          <option value="IBM Plex Sans">Sem serifa</option>
          <option value="Caveat">Manuscrita</option>
          <option value="IBM Plex Mono">Monoespaçada</option>
        </select>
        <select class="btn" aria-label="Tamanho da fonte" value={size} onchange={(e) => ed && lib?.setSize(ed, e.currentTarget.value)}>
          <option value="">Normal</option>
          <option value="13px">Pequena</option>
          <option value="21px">Grande</option>
          <option value="25px">Título</option>
        </select>
        <button class="btn rt-color" type="button" title="Cor do texto" aria-label="Cor do texto" aria-expanded={colorOpen} onclick={() => (colorOpen = !colorOpen)}>A<i style="background:{color || 'currentColor'}"></i></button>
        {#if colorOpen}
          <span class="rt-colors" role="radiogroup" aria-label="Cor do texto">
            {#each COLORS as [c, name] (c)}
              <button type="button" role="radio" aria-checked={color.toLowerCase() === c.toLowerCase()} aria-label={name} title={name} class="sw" class:def={!c} style={c ? `background:${c}` : ''} onclick={() => pickColor(c)}></button>
            {/each}
          </span>
        {/if}
        <button class="btn" type="button" title={hint('ed.clear')} onclick={() => act('ed.clear')}>Limpar</button>
        {#if onwrap}
          <button class="btn" type="button" aria-pressed={!wrap} title={wrap ? 'Desligar a quebra de linha (linhas longas rolam para o lado)' : 'Ligar a quebra de linha'} onclick={() => onwrap(!wrap)}>Sem quebra</button>
        {/if}
        {#if images}
          <span class="sep"></span>
          <button class="btn" type="button" title="Inserir imagem (também dá para colar ou arrastar)" onclick={() => picker?.click()}>Imagem</button>
          <input bind:this={picker} type="file" accept="image/*" multiple hidden onchange={picked} />
        {/if}
      {/if}
    </div>
  {/if}
  <div class="rt-host rich" bind:this={host}>
    {#if !ed}<div class="rt-loading" aria-hidden="true" use:drawMath={html}>{@html sanitize(html || '')}</div>{/if}
  </div>
  {#if math && root}
    <MathEditor latex={math.latex} block={math.block} editing={math.pos >= 0} anchor={root} onsave={saveMath} onremove={removeMath} oncancel={() => { math = null; ed?.commands.focus(); }} />
  {/if}
</div>
