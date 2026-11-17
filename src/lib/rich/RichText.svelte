<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { Editor } from '@tiptap/core';
  import { hint } from '../core/shortcuts.svelte';
  import { sanitize } from './convert';

  type Lib = typeof import('./editor');

  let {
    html,
    onchange,
    toolbar = 'mini',
    placeholder = '',
    label = 'Texto',
    autofocus = false,
    cls = ''
  }: {
    html: string;
    onchange: (html: string) => void;
    /** full: barra completa (Caderno); mini: formatação básica, aparece com o foco; none: só atalhos. */
    toolbar?: 'full' | 'mini' | 'none';
    placeholder?: string;
    label?: string;
    autofocus?: boolean;
    cls?: string;
  } = $props();

  let host: HTMLDivElement;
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
        onChange: (h) => {
          last = h;
          pending = h;
          clearTimeout(timer);
          timer = setTimeout(flush, 250);
        },
        onTransaction: () => tick++,
        onBlur: () => {
          flush();
          // Chegou alteração de outro dispositivo enquanto se escrevia e nada local ficou por gravar.
          const h = html ?? '';
          if (ed && h !== last) {
            last = h;
            ed.commands.setContent(h, { emitUpdate: false });
          }
        }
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

  const act = (id: string) => ed && lib && lib.run(ed, id);
  const keep = (ev: MouseEvent) => {
    if ((ev.target as HTMLElement).closest('button')) ev.preventDefault();
  };
</script>

<div class="rt rt-{toolbar} {cls}">
  {#if toolbar !== 'none'}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="rt-bar" role="toolbar" aria-label="Formatação" tabindex="-1" onmousedown={keep}>
      <button class="btn" type="button" title={hint('ed.bold')} aria-label="Negrito" aria-pressed={on('bold')} onclick={() => act('ed.bold')}><b>N</b></button>
      <button class="btn" type="button" title={hint('ed.italic')} aria-label="Itálico" aria-pressed={on('italic')} onclick={() => act('ed.italic')}><i>I</i></button>
      <button class="btn" type="button" title={hint('ed.underline')} aria-label="Sublinhado" aria-pressed={on('underline')} onclick={() => act('ed.underline')}><u>S</u></button>
      <button class="btn" type="button" title={hint('ed.strike')} aria-label="Tachado" aria-pressed={on('strike')} onclick={() => act('ed.strike')}><s>T</s></button>
      <button class="btn" type="button" title={hint('ed.highlight')} aria-label="Marca-texto" aria-pressed={on('highlight')} onclick={() => act('ed.highlight')}><span class="rt-hl">M</span></button>
      <span class="sep"></span>
      <button class="btn" type="button" title={hint('ed.bullet')} aria-label="Lista com marcadores" aria-pressed={list === 'bullet'} onclick={() => act('ed.bullet')}>•</button>
      {#if toolbar === 'full'}
        <button class="btn" type="button" title={hint('ed.dash')} aria-label="Lista com travessão" aria-pressed={list === 'dash'} onclick={() => act('ed.dash')}>–</button>
        <button class="btn" type="button" title={hint('ed.ordered')} aria-label="Lista numerada" aria-pressed={list === 'ordered'} onclick={() => act('ed.ordered')}>1.</button>
        <button class="btn" type="button" title={hint('ed.alpha')} aria-label="Lista com letras" aria-pressed={list === 'alpha'} onclick={() => act('ed.alpha')}>a)</button>
      {/if}
      <button class="btn" type="button" title={hint('ed.task')} aria-label="Lista de checkbox" aria-pressed={list === 'task'} onclick={() => act('ed.task')}>☐</button>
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
        <button class="btn" type="button" title={hint('ed.clear')} onclick={() => act('ed.clear')}>Limpar</button>
      {/if}
    </div>
  {/if}
  <div class="rt-host rich" bind:this={host}>
    {#if !ed}<div class="rt-loading" aria-hidden="true">{@html sanitize(html || '')}</div>{/if}
  </div>
</div>
