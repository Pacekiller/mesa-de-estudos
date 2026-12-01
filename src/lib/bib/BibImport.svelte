<script lang="ts">
  import { tags, type RefRec } from '../core/account.svelte';
  import { parseBibtex, type BibEntry } from './bibtex';
  import { addEntries, duplicateOf, sameRef, typeLabel } from './library';
  import { authorsShort } from './bibtex';

  /**
   * Importar referências: texto BibTeX colado (uma citação copiada) ou arquivo .bib. Mostra o
   * que foi lido, marca duplicatas (mesmo DOI, chave, ou título e ano) e os erros.
   */
  let { group = '', onclose, onimported }: { group?: string; onclose: () => void; onimported: (list: RefRec[]) => void } = $props();

  let text = $state('');
  let read = $state<{ e: BibEntry; dup: RefRec | undefined; twin: BibEntry | undefined; on: boolean }[] | null>(null);
  let errors = $state<string[]>([]);
  // O grupo aberto na hora de importar é só o ponto de partida.
  // svelte-ignore state_referenced_locally
  let into = $state(group.startsWith('__') ? '' : group);
  let msg = $state('');
  let fileInput = $state<HTMLInputElement>();
  const groups = $derived(tags.list.filter((t) => t.scope === 'bib').sort((a, b) => a.name.localeCompare(b.name)));
  const chosen = $derived(read?.filter((x) => x.on).length ?? 0);

  function parse() {
    msg = '';
    const p = parseBibtex(text);
    errors = p.errors;
    if (!p.entries.length) {
      msg = p.errors.length ? 'Nenhuma entrada pôde ser lida.' : 'Nenhuma entrada BibTeX encontrada. Uma entrada começa com @tipo{chave, …}.';
      return;
    }
    // Já na biblioteca, ou repetida neste mesmo texto (fica a primeira).
    read = p.entries.map((e, i) => {
      const dup = duplicateOf(e);
      const twin = dup ? undefined : p.entries.slice(0, i).find((o) => sameRef(e, o));
      return { e, dup, twin, on: !dup && !twin };
    });
  }

  async function fromFile(f: File | undefined) {
    if (!f) return;
    text = await f.text();
    parse();
  }

  function go() {
    if (!read) return;
    const list = addEntries(read.filter((x) => x.on).map((x) => x.e), into ? [into] : []);
    onimported(list);
  }
</script>

<div class="imp">
  <div class="imp-head">
    <b>Importar BibTeX</b>
    <button class="btn ic" type="button" aria-label="Fechar" onclick={onclose}>✕</button>
  </div>
  {#if !read}
    <p class="muted">Cole uma ou mais citações BibTeX (como as que o Google Acadêmico ou a editora oferecem) ou escolha um arquivo <code>.bib</code>.</p>
    <textarea class="inp src" aria-label="Texto BibTeX" spellcheck="false" placeholder={'@article{Silva2020,\n  author = {Silva, João},\n  title = {…},\n  year = {2020},\n  doi = {10.…}\n}'} bind:value={text}></textarea>
    <input bind:this={fileInput} type="file" accept=".bib,text/plain,application/x-bibtex" hidden onchange={(e) => void fromFile(e.currentTarget.files?.[0])} />
    <div class="row">
      <button class="btn pri" type="button" disabled={!text.trim()} onclick={parse}>Ler</button>
      <button class="btn" type="button" onclick={() => fileInput?.click()}>Escolher arquivo .bib</button>
    </div>
  {:else}
    <p>{read.length} {read.length === 1 ? 'entrada lida' : 'entradas lidas'}{read.some((x) => x.dup || x.twin) ? '; as que já existem ou se repetem ficam de fora, a não ser que você as marque' : ''}.</p>
    <ul class="list">
      {#each read as x, i (i)}
        <li class:dup={!!x.dup || !!x.twin}>
          <label>
            <input type="checkbox" bind:checked={x.on} />
            <span class="t">
              <b>{x.e.fields.title || '(sem título)'}</b>
              <small>{[authorsShort(x.e.fields.author || x.e.fields.editor || ''), x.e.fields.year, typeLabel(x.e.type), x.e.citekey].filter(Boolean).join(' · ')}</small>
              {#if x.dup}<small class="warn">Já existe: {x.dup.citekey}{x.dup.fields.title ? ` (${x.dup.fields.title.slice(0, 60)})` : ''}</small>
              {:else if x.twin}<small class="warn">Repetida neste texto: igual a {x.twin.citekey || x.twin.fields.title?.slice(0, 60)}</small>{/if}
            </span>
          </label>
        </li>
      {/each}
    </ul>
    {#if errors.length}
      <details class="errs"><summary>{errors.length} {errors.length === 1 ? 'entrada com erro foi pulada' : 'entradas com erro foram puladas'}</summary><ul>{#each errors as e, i (i)}<li>{e}</li>{/each}</ul></details>
    {/if}
    <label class="row">Colocar no grupo
      <select class="inp" bind:value={into}>
        <option value="">(nenhum)</option>
        {#each groups as g (g.id)}<option value={g.id}>{g.name}</option>{/each}
      </select>
    </label>
    <div class="row">
      <button class="btn pri" type="button" disabled={!chosen} onclick={go}>Importar {chosen}</button>
      <button class="btn" type="button" onclick={() => (read = null)}>Voltar</button>
    </div>
  {/if}
  {#if msg}<p class="warn" role="status">{msg}</p>{/if}
</div>

<style>
  .imp { display: flex; flex-direction: column; gap: 8px; padding: 12px; height: 100%; box-sizing: border-box; overflow: auto; background: var(--panel); }
  .imp-head { display: flex; justify-content: space-between; align-items: center; }
  .imp p { margin: 0; font-size: 13px; }
  .src { min-height: 160px; flex: 1; font: 12px/1.45 var(--f-mono); resize: vertical; }
  .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; overflow: auto; flex: 1; min-height: 80px; }
  .list li { border: 1px solid var(--line); border-radius: 8px; padding: 6px 8px; }
  .list li.dup { opacity: 0.75; border-style: dashed; }
  .list label { display: flex; gap: 8px; align-items: flex-start; cursor: pointer; }
  .t { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .t b { font-size: 13px; }
  .t small { color: var(--muted); font-size: 11.5px; }
  .warn { color: var(--warn) !important; }
  .errs { font-size: 12px; color: var(--warn); }
  .errs ul { margin: 4px 0 0; padding-left: 18px; }
</style>
