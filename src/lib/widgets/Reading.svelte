<script lang="ts">
  import { mentionable } from '../core/mentions.svelte';
  import { refs, type RefRec } from '../core/account.svelte';
  import { authorsShort } from '../bib/bibtex';

  /**
   * Leitura: acompanha o progresso de um livro ou capítulo. Vinculado a uma referência da
   * bibliografia (fase 5), o progresso é o dela: o leitor de PDF o atualiza ao virar as
   * páginas, e o total vem do próprio PDF.
   */
  let { data, readonly = false }: { data: { book: string; total: number; page: number; ref?: string }; readonly?: boolean } = $props();

  const ref = $derived(data.ref ? refs.items[data.ref] : undefined);
  const total = $derived(Math.max(1, Math.round(+(ref ? ref.progress.total || data.total : data.total)) || 1));
  const page = $derived(Math.min(total, Math.max(0, Math.round(+(ref ? ref.progress.page : data.page)) || 0)));
  const pct = $derived(page / total);

  let picking = $state(false);
  let q = $state('');
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const found = $derived.by(() => {
    const t = norm(q.trim());
    return refs.list
      .filter((r) => !t || norm(`${r.citekey} ${r.fields.title ?? ''} ${r.fields.author ?? ''}`).includes(t))
      .sort((a, b) => b.addedAt - a.addedAt)
      .slice(0, 8);
  });

  function setPage(p: number) {
    const v = Math.min(total, Math.max(0, Math.round(p) || 0));
    if (ref) {
      ref.progress = { ...ref.progress, page: v, total: ref.progress.total || total, at: Date.now() };
      refs.touch(ref.id);
    } else data.page = v;
  }
  function setTotal(t: number) {
    const v = Math.max(1, Math.round(t) || 1);
    if (ref) {
      ref.progress = { ...ref.progress, total: v };
      refs.touch(ref.id);
    } else data.total = v;
  }

  function link(r: RefRec) {
    data.ref = r.id;
    if (!data.book) data.book = r.fields.title ?? r.citekey;
    // Sem progresso na referência ainda: leva o que o widget já tinha.
    if (!r.progress.total && !r.progress.page && (data.page || data.total !== 200)) {
      r.progress = { page: data.page, total: data.total, at: Date.now() };
      refs.touch(r.id);
    }
    picking = false;
    q = '';
  }

  async function openPdf() {
    if (!ref) return;
    const { openInReader } = await import('../bib/open');
    openInReader(ref.id);
  }
</script>

<div class="rd">
  {#if ref}
    <div class="rd-ref" title={ref.fields.title}>
      <b>{ref.fields.title || ref.citekey}</b>
      <small>{[authorsShort(ref.fields.author || ref.fields.editor || ''), ref.fields.year].filter(Boolean).join(' · ')}</small>
    </div>
  {:else if data.ref}
    <p class="muted small">A referência vinculada foi excluída da bibliografia.</p>
  {:else}
    <input class="inp" type="text" placeholder="Título do livro ou capítulo" aria-label="Título" use:mentionable={{ get: () => data.book, set: (v) => (data.book = v) }} />
  {/if}
  <div class="rd-num">{Math.round(pct * 100)}% <small>{page >= total ? 'leitura concluída' : `faltam ${total - page} páginas`}</small></div>
  <div class="meter"><i style="width:{pct * 100}%"></i></div>
  <div class="row" style="font-size:12px;color:var(--muted)">
    <label>Página <input class="inp" type="number" min="0" style="width:70px" value={page} onchange={(e) => setPage(+e.currentTarget.value)} /></label>
    <label>de <input class="inp" type="number" min="1" style="width:70px" value={total} readonly={!!ref?.progress.total && !!ref?.file} title={ref?.file ? 'O total vem do PDF' : ''} onchange={(e) => setTotal(+e.currentTarget.value)} /></label>
  </div>
  <div class="row">
    {#each [5, 10, 25] as k (k)}
      <button class="btn" type="button" onclick={() => setPage(page + k)}>+{k} pág.</button>
    {/each}
    {#if ref?.file}<button class="btn pri" type="button" onclick={openPdf}>Ler o PDF</button>{/if}
  </div>
  {#if !readonly}
    {#if picking}
      <div class="pick">
        <!-- svelte-ignore a11y_autofocus -->
        <input class="inp" type="search" placeholder="Buscar na bibliografia…" aria-label="Buscar referência" autofocus bind:value={q} onkeydown={(e) => { if (e.key === 'Escape') picking = false; }} />
        <ul>
          {#each found as r (r.id)}
            <li><button type="button" onclick={() => link(r)}><b>{r.fields.title || r.citekey}</b> <small>{[authorsShort(r.fields.author || ''), r.fields.year].filter(Boolean).join(' · ')}</small></button></li>
          {:else}
            <li class="muted small">{refs.list.length ? 'Nada encontrado.' : 'A bibliografia está vazia.'}</li>
          {/each}
        </ul>
      </div>
    {:else}
      <div class="row small">
        {#if data.ref}
          <button class="linkbtn" type="button" onclick={() => (data.ref = undefined)}>Desvincular da referência</button>
        {:else}
          <button class="linkbtn" type="button" onclick={() => (picking = true)}>Vincular a uma referência…</button>
        {/if}
      </div>
    {/if}
  {/if}
</div>

<style>
  .rd-ref { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .rd-ref b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rd-ref small { color: var(--muted); font-size: 11.5px; }
  .small { font-size: 12px; }
  .pick { display: flex; flex-direction: column; gap: 4px; }
  .pick ul { list-style: none; margin: 0; padding: 0; max-height: 160px; overflow: auto; border: 1px solid var(--line); border-radius: 6px; }
  .pick li button { all: unset; display: block; width: 100%; box-sizing: border-box; padding: 4px 6px; cursor: pointer; font-size: 12.5px; }
  .pick li button:hover { background: var(--panel-2); }
  .pick small { color: var(--muted); }
</style>
