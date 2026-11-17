<script lang="ts">
  import { onMount } from 'svelte';

  let { data }: { data: { html: string } } = $props();

  let ed: HTMLDivElement;
  let range: Range | null = null;
  let timer: ReturnType<typeof setTimeout>;

  /** Remove tudo o que não é formatação de texto (scripts, links, eventos). */
  function clean(html: string) {
    const doc = new DOMParser().parseFromString('<div>' + (html || '') + '</div>', 'text/html');
    doc.querySelectorAll('script,style,iframe,object,embed,link,meta,form,input,button,img,svg,video,audio').forEach((n) => n.remove());
    doc.querySelectorAll('*').forEach((n) =>
      [...n.attributes].forEach((a) => {
        if (/^on/i.test(a.name) || a.name === 'href' || a.name === 'src') n.removeAttribute(a.name);
      })
    );
    return (doc.body.firstChild as HTMLElement | null)?.innerHTML ?? '';
  }

  onMount(() => {
    ed.innerHTML = clean(data.html);
    const onSel = () => {
      const s = document.getSelection();
      if (s && s.rangeCount && ed.contains(s.anchorNode)) range = s.getRangeAt(0).cloneRange();
    };
    document.addEventListener('selectionchange', onSel);
    return () => {
      document.removeEventListener('selectionchange', onSel);
      clearTimeout(timer);
      if (pending) data.html = ed.innerHTML;
    };
  });

  let pending = false;
  // Conteúdo alterado em outro dispositivo: atualiza a folha, a não ser que se esteja escrevendo nela.
  $effect(() => {
    const html = clean(data.html);
    if (ed && !pending && document.activeElement !== ed && html !== ed.innerHTML) ed.innerHTML = html;
  });

  const changed = () => {
    pending = true;
    clearTimeout(timer);
    timer = setTimeout(() => {
      pending = false;
      data.html = ed.innerHTML;
    }, 400);
  };
  function restore() {
    ed.focus();
    if (range) {
      const s = document.getSelection();
      s?.removeAllRanges();
      s?.addRange(range);
    }
  }
  // execCommand é a única API de edição rica disponível em todos os navegadores e WebViews.
  const exec = (c: string, v?: string) => {
    try {
      document.execCommand(c, false, v);
    } catch {}
  };
  function cmd(c: string) {
    restore();
    if (c === 'hilite') {
      exec('styleWithCSS', 'true');
      exec('hiliteColor', 'rgba(255,214,51,.55)');
      exec('styleWithCSS', 'false');
    } else exec(c);
    changed();
  }
  function font(name: string) {
    restore();
    exec('styleWithCSS', 'false');
    exec('fontName', name);
    changed();
  }
  function size(px: string) {
    restore();
    exec('styleWithCSS', 'false');
    exec('fontSize', '7');
    ed.querySelectorAll('font[size="7"]').forEach((f) => {
      const sp = document.createElement('span');
      sp.style.fontSize = px + 'px';
      while (f.firstChild) sp.appendChild(f.firstChild);
      f.replaceWith(sp);
    });
    changed();
  }
  function paste(ev: ClipboardEvent) {
    ev.preventDefault();
    exec('insertText', ev.clipboardData?.getData('text/plain') ?? '');
  }
  const keep = (ev: MouseEvent) => {
    if ((ev.target as HTMLElement).closest('button')) ev.preventDefault();
  };
</script>

<div class="nb">
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="nb-bar" role="toolbar" aria-label="Formatação" tabindex="-1" onmousedown={keep}>
    <button class="btn" type="button" title="Negrito" aria-label="Negrito" onclick={() => cmd('bold')}><b>N</b></button>
    <button class="btn" type="button" title="Itálico" aria-label="Itálico" onclick={() => cmd('italic')}><i>I</i></button>
    <button class="btn" type="button" title="Sublinhado" aria-label="Sublinhado" onclick={() => cmd('underline')}><u>S</u></button>
    <button class="btn" type="button" title="Tachado" aria-label="Tachado" onclick={() => cmd('strikeThrough')}><s>T</s></button>
    <button class="btn" type="button" title="Marca-texto" aria-label="Marca-texto" onclick={() => cmd('hilite')}><span style="background:rgba(255,214,51,.6);padding:0 4px;border-radius:2px">M</span></button>
    <span class="sep"></span>
    <button class="btn" type="button" title="Lista com marcadores" onclick={() => cmd('insertUnorderedList')}>• Lista</button>
    <button class="btn" type="button" title="Lista numerada" onclick={() => cmd('insertOrderedList')}>1. Lista</button>
    <span class="sep"></span>
    <select class="btn" aria-label="Tipo de fonte" onchange={(e) => font(e.currentTarget.value)}>
      <option value="Literata">Serifada</option>
      <option value="IBM Plex Sans">Sem serifa</option>
      <option value="Caveat">Manuscrita</option>
      <option value="IBM Plex Mono">Monoespaçada</option>
    </select>
    <select class="btn" aria-label="Tamanho da fonte" value="17" onchange={(e) => size(e.currentTarget.value)}>
      <option value="13">Pequena</option>
      <option value="17">Normal</option>
      <option value="21">Grande</option>
      <option value="25">Título</option>
    </select>
    <button class="btn" type="button" title="Limpar formatação" onclick={() => cmd('removeFormat')}>Limpar</button>
  </div>
  <div class="nb-page" bind:this={ed} contenteditable="true" role="textbox" aria-multiline="true" aria-label="Folha do caderno" spellcheck="true" tabindex="0" oninput={changed} onpaste={paste}></div>
</div>
