<script lang="ts">
  import { refs, tagByName, tags, type RefRec } from '../core/account.svelte';
  import { fileIndex, files, type FileBrief } from '../core/files.svelte';
  import { saveBlob } from '../core/util';
  import { ask, toast } from '../ui/dialogs.svelte';
  import { authorsShort, doiUrl, toBibtex } from './bibtex';
  import { abrirLink, externo } from '../core/abrir';
  import Icon from '../ui/Icon.svelte';
  import BibImport from './BibImport.svelte';
  import AttachBox from './AttachBox.svelte';
  import RefEditor from './RefEditor.svelte';
  import { addEntries, crossref, duplicateOf, entryOf, exportBib, missingFields, typeLabel, venue } from './library';
  import { openInReader } from './open';
  import { tick, untrack } from 'svelte';
  import { globalUi } from '../global/global.svelte';
  import { copyAbnt } from './cite';

  /**
   * Bibliografia (etapa 5, fase 4), inspirada no JabRef: a tabela de referências com a coluna
   * de arquivo, os grupos à esquerda e o editor em abas. A biblioteca é da conta: todo widget
   * Bibliografia, em qualquer mesa, mostra as mesmas referências. O widget guarda só a vista
   * (colunas, ordem, grupo e a referência selecionada).
   *
   * Numa mesa compartilhada (readonly), mostra as fichas de quem compartilhou, sem arquivos.
   */
  interface View {
    cols: string[];
    sort: { key: string; dir: 1 | -1 };
    group: string;
    sel: string;
    shared?: { refs: SharedRef[]; groups: { id: string; name: string }[] };
  }
  interface SharedRef {
    id: string;
    citekey: string;
    type: string;
    fields: Record<string, string>;
    tags: string[];
    hasFile: boolean;
    comment: string;
    addedAt: number;
  }
  type Row = { id: string; citekey: string; type: string; fields: Record<string, string>; tags: string[]; file: string; lost: boolean; hasFile: boolean; addedAt: number; comment: string; progress?: { page: number; total: number } };

  let { data, widget, readonly = false }: { data: View; widget?: { w: number }; readonly?: boolean } = $props();

  const COLS: { id: string; label: string; width?: string }[] = [
    { id: 'file', label: 'Arquivo', width: '62px' },
    { id: 'citekey', label: 'Chave' },
    { id: 'author', label: 'Autor(es)' },
    { id: 'title', label: 'Título' },
    { id: 'year', label: 'Ano', width: '58px' },
    { id: 'venue', label: 'Periódico / evento' },
    { id: 'type', label: 'Tipo' },
    { id: 'doi', label: 'DOI' },
    { id: 'groups', label: 'Grupos' },
    { id: 'progress', label: 'Leitura', width: '74px' },
    { id: 'added', label: 'Adicionada', width: '96px' }
  ];
  const ALL_GROUP = '';
  const NO_GROUP = '__none';
  const INCOMPLETE = '__incomplete';
  const NO_FILE = '__nofile';

  let query = $state('');
  let editing = $state(false);
  let edTab = $state<'main' | 'files' | 'comment' | 'bibtex'>('main');
  let mode = $state<'' | 'import' | 'queue'>('');
  let queue = $state<string[]>([]);
  let qi = $state(0);
  let colsOpen = $state(false);
  let doiOpen = $state(false);
  let doiText = $state('');
  let busy = $state(false);
  let msg = $state('');
  let newGroup = $state('');
  let dropOn = $state('');
  let dropped = $state<{ id: string; file: File } | null>(null);
  let index = $state<Record<string, FileBrief>>({});
  let tbody = $state<HTMLElement>();

  const narrow = $derived((widget?.w ?? 1000) < 780);
  const cols = $derived(COLS.filter((c) => (data.cols ?? []).includes(c.id)));
  const groupList = $derived(
    readonly
      ? (data.shared?.groups ?? [])
      : tags.list.filter((t) => t.scope === 'bib').map((t) => ({ id: t.id, name: t.name })).sort((a, b) => a.name.localeCompare(b.name))
  );
  const groupName = (id: string) => groupList.find((g) => g.id === id)?.name ?? '';

  const all = $derived<Row[]>(
    readonly
      ? (data.shared?.refs ?? []).map((r) => ({ ...r, file: '', lost: false }))
      : refs.list.map((r) => ({ id: r.id, citekey: r.citekey, type: r.type, fields: r.fields, tags: r.tags, file: r.file, lost: r.lost, hasFile: !!r.file, addedAt: r.addedAt, comment: r.comment, progress: r.progress }))
  );

  const incomplete = (r: Row) => missingFields(r as unknown as RefRec).length > 0;

  function inGroup(r: Row, g: string) {
    if (g === ALL_GROUP) return true;
    if (g === NO_GROUP) return !r.tags.some((t) => groupName(t));
    if (g === INCOMPLETE) return incomplete(r);
    if (g === NO_FILE) return !r.hasFile;
    return r.tags.includes(g);
  }

  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function cell(r: Row, c: string): string {
    switch (c) {
      case 'citekey': return r.citekey;
      case 'author': return authorsShort(r.fields.author || r.fields.editor || '');
      case 'title': return r.fields.title ?? '';
      case 'year': return r.fields.year ?? '';
      case 'venue': return venue(r);
      case 'type': return typeLabel(r.type);
      case 'doi': return r.fields.doi ?? '';
      case 'groups': return r.tags.map(groupName).filter(Boolean).join(', ');
      case 'added': return r.addedAt ? new Date(r.addedAt).toLocaleDateString('pt-BR') : '';
      case 'file': return r.hasFile ? '1' : '0';
      case 'progress': return r.progress?.total ? `${Math.round((Math.min(r.progress.page, r.progress.total) / r.progress.total) * 100)}%` : '';
      default: return '';
    }
  }

  const rows = $derived.by(() => {
    const g = data.group ?? ALL_GROUP;
    const q = norm(query.trim());
    let list = all.filter((r) => inGroup(r, g));
    if (q) list = list.filter((r) => norm([r.citekey, r.fields.title, r.fields.author, r.fields.editor, venue(r), r.fields.year, r.fields.doi, r.comment].join(' ')).includes(q));
    const { key, dir } = data.sort ?? { key: 'added', dir: -1 };
    const val = (r: Row) =>
      key === 'added' ? r.addedAt : key === 'year' ? Number(r.fields.year) || 0 : key === 'progress' ? (r.progress?.total ? r.progress.page / r.progress.total : -1) : norm(cell(r, key));
    return list.slice().sort((a, b) => {
      const x = val(a);
      const y = val(b);
      return (x < y ? -1 : x > y ? 1 : 0) * dir || a.addedAt - b.addedAt;
    });
  });

  const selRef = $derived(!readonly && data.sel ? refs.items[data.sel] : undefined);

  // Referência pedida por uma menção ref@: mostra a linha (tirando busca e grupo que a
  // escondam), abre o editor e realça por alguns segundos.
  let flashId = $state('');
  let flashTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const id = globalUi.bibFocus;
    if (!id || readonly) return;
    untrack(() => {
      globalUi.bibFocus = '';
      if (!refs.items[id]) return;
      mode = '';
      if (!rows.some((r) => r.id === id)) {
        query = '';
        data.group = ALL_GROUP;
      }
      data.sel = id;
      editing = true;
      edTab = 'main';
      flashId = id;
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => (flashId = ''), 2600);
      void tick().then(() => tbody?.querySelector<HTMLElement>(`tr[data-id="${id}"]`)?.scrollIntoView({ block: 'center' }));
    });
  });
  const selShared = $derived(readonly && data.sel ? all.find((r) => r.id === data.sel) : undefined);
  /** Página do DOI da referência selecionada ('' sem DOI válido). */
  const selDoi = $derived(doiUrl((selRef ?? selShared)?.fields.doi ?? ''));
  const doiOf = (id: string) => doiUrl(all.find((r) => r.id === id)?.fields.doi ?? '');

  // Coluna de arquivo: o estado de todos os PDFs numa só consulta.
  let indexSeq = 0;
  function reindex() {
    if (readonly) return;
    const keys = refs.list.map((r) => r.file).filter(Boolean);
    const seq = ++indexSeq;
    void fileIndex(keys).then((ix) => {
      if (seq === indexSeq) index = ix;
    });
  }
  $effect(() => {
    void refs.list.map((r) => r.file).join();
    void files.pending.length;
    void files.broken;
    reindex();
  });

  function count(g: string) {
    return all.filter((r) => inGroup(r, g)).length;
  }

  function setSort(key: string) {
    const cur = data.sort ?? { key: 'added', dir: -1 };
    data.sort = { key, dir: cur.key === key ? (cur.dir === 1 ? -1 : 1) : key === 'added' || key === 'year' ? -1 : 1 };
  }

  /* Copiar ABNT: a selecionada (botão), ou pelo menu do botão direito (uma ou a vista toda). */
  let ctx = $state<{ x: number; y: number; id: string } | null>(null);
  const refsOf = (ids: string[]) => ids.map((id) => refs.items[id]).filter(Boolean);
  function rowMenu(ev: MouseEvent, id: string) {
    if (readonly) return;
    ev.preventDefault();
    data.sel = id;
    ctx = { x: ev.clientX, y: ev.clientY, id };
  }
  $effect(() => {
    if (!ctx) return;
    const off = (e: Event) => {
      if (!(e.target as HTMLElement).closest('.bib-ctx')) ctx = null;
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') ctx = null;
    };
    document.addEventListener('pointerdown', off, true);
    document.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('pointerdown', off, true);
      document.removeEventListener('keydown', esc, true);
    };
  });

  function select(id: string, open = false) {
    data.sel = id;
    if (open) {
      editing = true;
      edTab = 'main';
    }
  }

  function keys(ev: KeyboardEvent) {
    if (mode) return;
    const i = rows.findIndex((r) => r.id === data.sel);
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      const next = rows[Math.max(0, Math.min(rows.length - 1, i + (ev.key === 'ArrowDown' ? 1 : -1)))];
      if (next) {
        data.sel = next.id;
        tbody?.querySelector<HTMLElement>(`tr[data-id="${next.id}"]`)?.scrollIntoView({ block: 'nearest' });
      }
    } else if (ev.key === 'Enter' && data.sel && !readonly) {
      ev.preventDefault();
      editing = true;
    } else if (ev.key === 'Escape' && editing) {
      ev.preventDefault();
      editing = false;
    }
  }

  async function fileClick(r: Row) {
    if (readonly) return;
    data.sel = r.id;
    const b = index[r.file];
    if (!r.file || b?.broken || files.broken[r.file]) {
      editing = true;
      edTab = 'files';
      return;
    }
    // Abre no leitor da mesa (as anotações e o progresso são os da referência).
    openInReader(r.id);
  }

  function fileState(r: Row): { label: string; cls: string; title: string } {
    if (readonly) return r.hasFile ? { label: 'PDF', cls: 'away', title: 'O PDF está na conta ou no Google Drive de quem compartilhou' } : { label: '—', cls: 'none', title: 'Sem arquivo' };
    if (!r.file) return r.lost ? { label: '!', cls: 'lost', title: 'Sem arquivo: o vínculo com o Google Drive foi perdido. Clique para anexar.' } : { label: '+', cls: 'none', title: 'Sem arquivo. Clique (ou solte um PDF na linha) para anexar.' };
    const b = index[r.file];
    if (files.broken[r.file] || b?.broken) return { label: '!', cls: 'broken', title: 'O PDF não está mais no Google Drive. Clique para resolver.' };
    if (!b) return { label: 'PDF', cls: 'wait', title: 'PDF' };
    if (b.pending) return { label: 'PDF', cls: 'pending', title: 'Na fila para subir à conta' };
    if (b.missing) return { label: '?', cls: 'broken', title: 'O arquivo não foi encontrado na conta (sem rede?)' };
    const where = b.storage === 'drive' ? 'No Google Drive' : b.storage === 'device' ? 'Só neste dispositivo' : 'No servidor da Mesa';
    return { label: b.storage === 'drive' ? 'Drive' : 'PDF', cls: b.here ? 'here' : 'remote', title: `${where}${b.here ? ', com cópia aqui' : ' (baixa ao abrir)'}. Clique para ler na mesa.` };
  }

  /* ---------------------------------------------------------------- grupos */

  function addGroup() {
    const n = newGroup.trim();
    if (!n) return;
    const t = tagByName(n, 'bib');
    newGroup = '';
    if (t) data.group = t.id;
  }

  async function dropGroup(id: string) {
    const name = groupName(id);
    const r = await ask(`Apagar o grupo “${name}”?`, 'As referências continuam na bibliografia; só deixam de estar neste grupo.', [['y', 'Apagar grupo', 'danger'], ['', 'Cancelar']]);
    if (r !== 'y') return;
    for (const ref of refs.list) {
      if (ref.tags.includes(id)) {
        ref.tags = ref.tags.filter((t) => t !== id);
        refs.touch(ref.id);
      }
    }
    tags.remove(id);
    if (data.group === id) data.group = ALL_GROUP;
  }

  async function renameGroup(id: string) {
    const t = tags.items[id];
    if (!t) return;
    const n = window.prompt('Novo nome do grupo', t.name)?.trim();
    if (!n || n === t.name) return;
    t.name = n.slice(0, 40);
    tags.touch(id);
  }

  /* --------------------------------------------------------------- entrada */

  function imported(list: RefRec[]) {
    mode = '';
    if (!list.length) return;
    toast(`${list.length} ${list.length === 1 ? 'referência importada' : 'referências importadas'}.`);
    const needPdf = list.filter((r) => !r.file).map((r) => r.id);
    data.sel = list[0].id;
    if (needPdf.length) {
      queue = needPdf;
      qi = 0;
      mode = 'queue';
    }
  }

  function nextInQueue() {
    if (qi + 1 < queue.length) qi++;
    else {
      mode = '';
      queue = [];
      reindex();
    }
  }

  async function byDoi() {
    const doi = doiText.trim();
    if (!doi) return;
    busy = true;
    msg = '';
    try {
      const e = await crossref(doi);
      const dup = duplicateOf(e);
      if (dup) {
        const r = await ask('Esta referência já existe', `“${dup.fields.title || dup.citekey}” já tem este DOI ou o mesmo título e ano.`, [['open', 'Ver a existente', 'pri'], ['add', 'Acrescentar mesmo assim'], ['', 'Cancelar']]);
        if (r === 'open') {
          doiOpen = false;
          doiText = '';
          select(dup.id, true);
        }
        if (r !== 'add') {
          busy = false;
          return;
        }
      }
      const g = data.group && !data.group.startsWith('__') ? [data.group] : [];
      const [created] = addEntries([e], g);
      doiOpen = false;
      doiText = '';
      data.sel = created.id;
      editing = true;
      edTab = 'files';
    } catch (err) {
      msg = err instanceof Error ? err.message : 'Não foi possível consultar a Crossref.';
    }
    busy = false;
  }

  function exportList() {
    const list = rows.map((r) => (readonly ? ({ ...r, lost: false } as unknown as RefRec) : refs.items[r.id])).filter(Boolean);
    if (!list.length) return void (msg = 'Nada para exportar nesta vista.');
    const g = data.group && !data.group.startsWith('__') ? groupName(data.group) : '';
    saveBlob(new Blob([exportBib(list)], { type: 'application/x-bibtex' }), `${g || 'bibliografia'}.bib`);
  }

  /* --------------------------------------------------- soltar PDF na linha */

  function rowDrop(ev: DragEvent, r: Row) {
    dropOn = '';
    const f = ev.dataTransfer?.files?.[0];
    if (!f || readonly) return;
    ev.preventDefault();
    data.sel = r.id;
    editing = true;
    edTab = 'files';
    dropped = { id: r.id, file: f };
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="bib" class:narrow onkeydown={keys}>
  {#if readonly}
    <p class="shared-note" role="note">Bibliografia de quem compartilhou esta mesa, só para leitura. Os PDFs ficam na conta ou no Google Drive dessa pessoa: para ver um PDF, peça que ela o compartilhe pelo Google Drive.</p>
  {/if}
  <div class="bar">
    {#if !readonly}
      <button class="btn pri" type="button" onclick={() => (mode = 'import')}>Importar BibTeX</button>
      <span class="pop">
        <button class="btn" type="button" aria-expanded={doiOpen} onclick={() => (doiOpen = !doiOpen)}>Por DOI</button>
        {#if doiOpen}
          <div class="popbox">
            <input class="inp" type="text" placeholder="10.1038/… ou https://doi.org/…" aria-label="DOI" bind:value={doiText} onkeydown={(e) => { if (e.key === 'Enter') void byDoi(); if (e.key === 'Escape') doiOpen = false; }} />
            <button class="btn pri" type="button" disabled={busy || !doiText.trim()} onclick={byDoi}>{busy ? 'Buscando…' : 'Buscar'}</button>
          </div>
        {/if}
      </span>
    {/if}
    {#if narrow}
      <select class="inp" aria-label="Grupo" value={data.group ?? ''} onchange={(e) => (data.group = e.currentTarget.value)}>
        <option value={ALL_GROUP}>Todas ({count(ALL_GROUP)})</option>
        {#if !readonly}<option value={NO_FILE}>Sem arquivo</option><option value={INCOMPLETE}>Incompletas</option>{/if}
        <option value={NO_GROUP}>Sem grupo</option>
        {#each groupList as g (g.id)}<option value={g.id}>{g.name}</option>{/each}
      </select>
    {/if}
    <input class="inp search" type="search" placeholder="Buscar…" aria-label="Buscar referências" bind:value={query} />
    <span class="pop">
      <button class="btn" type="button" aria-expanded={colsOpen} onclick={() => (colsOpen = !colsOpen)}>Colunas</button>
      {#if colsOpen}
        <div class="popbox col">
          {#each COLS as c (c.id)}
            <label class="row"><input type="checkbox" checked={(data.cols ?? []).includes(c.id)} onchange={(e) => { data.cols = e.currentTarget.checked ? COLS.map((x) => x.id).filter((id) => id === c.id || (data.cols ?? []).includes(id)) : (data.cols ?? []).filter((x) => x !== c.id); }} /> {c.label}</label>
          {/each}
        </div>
      {/if}
    </span>
    {#if !readonly}
      <button class="btn" type="button" disabled={!selRef} title="Copia a referência selecionada no formato da ABNT (NBR 6023:2025), com formatação. Botão direito numa linha: copiar toda a vista" onclick={() => selRef && void copyAbnt([selRef])}>Copiar ABNT</button>
    {/if}
    <button class="btn ic" type="button" aria-label="Abrir DOI" disabled={!selDoi} title={selDoi ? `Abrir a página do DOI da referência selecionada (${selDoi})` : 'Abrir DOI: selecione uma referência com DOI'} onclick={() => void abrirLink(selDoi)}><Icon name="ext" /></button>
    <button class="btn" type="button" onclick={exportList}>Exportar .bib</button>
    <span class="muted cnt">{rows.length} de {all.length}</span>
  </div>
  {#if msg}<p class="msg" role="status">{msg} <button class="linkbtn" type="button" onclick={() => (msg = '')}>ok</button></p>{/if}

  <div class="main">
    {#if !narrow}
      <nav class="groups" aria-label="Grupos">
        <button type="button" class:on={(data.group ?? '') === ALL_GROUP} onclick={() => (data.group = ALL_GROUP)}>Todas <small>{count(ALL_GROUP)}</small></button>
        {#if !readonly}
          <button type="button" class:on={data.group === NO_FILE} onclick={() => (data.group = NO_FILE)}>Sem arquivo <small>{count(NO_FILE)}</small></button>
          <button type="button" class:on={data.group === INCOMPLETE} onclick={() => (data.group = INCOMPLETE)}>Incompletas <small>{count(INCOMPLETE)}</small></button>
        {/if}
        <button type="button" class:on={data.group === NO_GROUP} onclick={() => (data.group = NO_GROUP)}>Sem grupo <small>{count(NO_GROUP)}</small></button>
        <div class="gsep">Grupos</div>
        {#each groupList as g (g.id)}
          <div class="g">
            <button type="button" class:on={data.group === g.id} ondblclick={() => !readonly && renameGroup(g.id)} onclick={() => (data.group = g.id)} title={readonly ? g.name : 'Clique duas vezes para renomear'}>{g.name} <small>{count(g.id)}</small></button>
            {#if !readonly}<button class="gx" type="button" aria-label={`Apagar o grupo ${g.name}`} title="Apagar o grupo" onclick={() => dropGroup(g.id)}>✕</button>{/if}
          </div>
        {/each}
        {#if !readonly}
          <input class="inp" type="text" placeholder="+ novo grupo" aria-label="Novo grupo" bind:value={newGroup} onkeydown={(e) => { if (e.key === 'Enter') addGroup(); }} />
        {/if}
      </nav>
    {/if}

    <div class="tablewrap">
      {#if mode === 'import'}
        <BibImport group={data.group ?? ''} onclose={() => (mode = '')} onimported={imported} />
      {:else if mode === 'queue' && refs.items[queue[qi]]}
        {@const q = refs.items[queue[qi]]}
        <div class="queue">
          <div class="row between">
            <b>Anexar PDFs · {qi + 1} de {queue.length}</b>
            <button class="btn" type="button" onclick={() => { mode = ''; queue = []; }}>Concluir</button>
          </div>
          <p class="qref"><b>{q.fields.title || q.citekey}</b><br /><small class="muted">{[authorsShort(q.fields.author || ''), q.fields.year, venue(q)].filter(Boolean).join(' · ')}</small></p>
          {#key q.id}<AttachBox ref={q} ondone={nextInQueue} />{/key}
          <div class="row"><button class="btn" type="button" onclick={nextInQueue}>Pular esta</button></div>
        </div>
      {:else}
        <table>
          <thead>
            <tr>
              {#each cols as c (c.id)}
                <th style:width={c.width} aria-sort={data.sort?.key === c.id ? (data.sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
                  <button type="button" onclick={() => setSort(c.id)}>{c.label}{data.sort?.key === c.id ? (data.sort.dir === 1 ? ' ▲' : ' ▼') : ''}</button>
                </th>
              {/each}
            </tr>
          </thead>
          <tbody bind:this={tbody}>
            {#each rows as r (r.id)}
              {@const fs = fileState(r)}
              <tr
                data-id={r.id}
                class:sel={data.sel === r.id}
                class:flash={flashId === r.id}
                class:inc={!readonly && incomplete(r)}
                class:drop={dropOn === r.id}
                onclick={() => select(r.id)}
                ondblclick={() => select(r.id, !readonly)}
                oncontextmenu={(e) => rowMenu(e, r.id)}
                ondragover={(e) => { if (!readonly && e.dataTransfer?.types.includes('Files')) { e.preventDefault(); dropOn = r.id; } }}
                ondragleave={() => { if (dropOn === r.id) dropOn = ''; }}
                ondrop={(e) => rowDrop(e, r)}
              >
                {#each cols as c (c.id)}
                  {#if c.id === 'file'}
                    <td><button class={`fcell ${fs.cls}`} type="button" title={fs.title} aria-label={fs.title} onclick={(e) => { e.stopPropagation(); void fileClick(r); }}>{fs.label}</button></td>
                  {:else if c.id === 'title'}
                    <td class="title" title={cell(r, c.id)}><div class="clamp">{cell(r, c.id)}</div></td>
                  {:else if c.id === 'doi' && doiUrl(r.fields.doi ?? '')}
                    <td class="doi" title={`Abrir ${doiUrl(r.fields.doi ?? '')}`}><a href={doiUrl(r.fields.doi ?? '')} use:externo onclick={(e) => e.stopPropagation()}>{cell(r, c.id)}</a></td>
                  {:else}
                    <td class={c.id} title={cell(r, c.id)}>{cell(r, c.id)}</td>
                  {/if}
                {/each}
              </tr>
            {:else}
              <tr><td colspan={cols.length} class="empty">{all.length ? 'Nada nesta vista.' : readonly ? 'Nenhuma referência.' : 'Nenhuma referência ainda. Importe um BibTeX ou busque por DOI.'}</td></tr>
            {/each}
          </tbody>
        </table>
      {/if}
    </div>

    {#if editing && selRef && !mode}
      <aside class="side" class:over={narrow}>
        {#key selRef.id}
          <RefEditor ref={selRef} brief={index[selRef.file]} bind:tab={edTab} onclose={() => (editing = false)} onchanged={reindex} />
        {/key}
        {#if dropped && dropped.id === selRef.id}
          {@const d = dropped}
          <div class="dropping">{#key d}<AttachBox ref={selRef} initial={d.file} ondone={() => { dropped = null; reindex(); }} />{/key}</div>
        {/if}
      </aside>
    {:else if selShared}
      <aside class="side" class:over={narrow}>
        <div class="ro">
          <div class="row between"><b>{selShared.citekey}</b><button class="btn ic" type="button" aria-label="Fechar" onclick={() => (data.sel = '')}>✕</button></div>
          <pre>{toBibtex(entryOf(selShared as unknown as RefRec))}</pre>
          {#if selShared.comment}<p class="muted">{selShared.comment}</p>{/if}
        </div>
      </aside>
    {/if}
  </div>
</div>

{#if ctx}
  {@const c = ctx}
  <div class="menu bib-ctx" role="menu" aria-label="Referência" style="left:{Math.min(c.x, innerWidth - 240)}px;top:{Math.min(c.y, innerHeight - 170)}px">
    <button type="button" role="menuitem" onclick={() => { const id = c.id; ctx = null; void copyAbnt(refsOf([id])); }}>Copiar referência ABNT</button>
    {#if rows.length > 1}
      <button type="button" role="menuitem" onclick={() => { ctx = null; void copyAbnt(refsOf(rows.map((r) => r.id))); }}>Copiar as {rows.length} desta vista (ABNT)</button>
    {/if}
    {#if doiOf(c.id)}
      <button type="button" role="menuitem" onclick={() => { const u = doiOf(c.id); ctx = null; void abrirLink(u); }}>Abrir DOI</button>
    {/if}
    <button type="button" role="menuitem" onclick={() => { const id = c.id; ctx = null; select(id, true); }}>Editar</button>
  </div>
{/if}

<style>
  .bib { display: flex; flex-direction: column; height: 100%; min-height: 0; font-size: 13px; }
  .shared-note { margin: 0; padding: 6px 10px; font-size: 12px; background: var(--panel-2); border-bottom: 1px solid var(--line); }
  .bar { display: flex; gap: 6px; align-items: center; padding: 8px; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
  .search { flex: 1; min-width: 120px; }
  .cnt { font-size: 12px; white-space: nowrap; }
  .pop { position: relative; }
  .popbox { position: absolute; z-index: 5; top: calc(100% + 4px); left: 0; display: flex; gap: 6px; padding: 8px; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; box-shadow: var(--shadow); min-width: 300px; }
  .popbox.col { flex-direction: column; min-width: 180px; }
  .msg { margin: 0; padding: 4px 10px; font-size: 12.5px; color: var(--warn); }
  .main { flex: 1; display: flex; min-height: 0; position: relative; }
  .groups { width: 168px; flex: none; overflow: auto; border-right: 1px solid var(--line); padding: 6px; display: flex; flex-direction: column; gap: 2px; }
  .groups button { text-align: left; border: none; background: none; padding: 4px 6px; border-radius: 6px; cursor: pointer; font: inherit; display: flex; justify-content: space-between; gap: 6px; width: 100%; color: var(--ink); }
  .groups button:hover { background: var(--panel-2); }
  .groups button.on { background: var(--accent); color: var(--accent-ink); }
  .groups small { opacity: 0.7; }
  .gsep { margin: 8px 6px 2px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
  .g { display: flex; align-items: center; }
  .g .gx { width: auto; padding: 2px 6px; opacity: 0; color: var(--muted); }
  .g:hover .gx, .g .gx:focus-visible { opacity: 1; }
  .groups .inp { margin-top: 6px; font-size: 12px; }
  .tablewrap { flex: 1; overflow: auto; min-width: 0; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  thead th { position: sticky; top: 0; background: var(--panel-2); z-index: 1; text-align: left; border-bottom: 1px solid var(--line); padding: 0; }
  thead th button { all: unset; display: block; width: 100%; box-sizing: border-box; padding: 6px 8px; font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  td { padding: 5px 8px; border-bottom: 1px solid var(--line); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  td.title { white-space: normal; }
  td.doi a { color: inherit; text-decoration: underline; text-decoration-color: var(--muted); text-underline-offset: 2px; }
  td.doi a:hover { color: var(--accent); }
  td.title .clamp { display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  tbody tr { cursor: default; }
  tbody tr:hover { background: var(--panel-2); }
  tbody tr.sel { background: color-mix(in srgb, var(--accent) 16%, transparent); }
  tbody tr.flash { animation: refflash 0.9s ease-in-out 3; }
  @keyframes refflash { 50% { background: color-mix(in srgb, var(--accent) 38%, transparent); } }
  tbody tr.inc td:nth-child(2) { box-shadow: inset 3px 0 0 var(--warn); }
  tbody tr.drop { outline: 2px dashed var(--accent); outline-offset: -2px; }
  .empty { text-align: center; color: var(--muted); padding: 24px 8px; white-space: normal; }
  .fcell { font: 600 10.5px/1 var(--f-mono); padding: 4px 6px; border-radius: 5px; border: 1px solid var(--line); background: var(--panel); cursor: pointer; min-width: 34px; }
  .fcell.here { border-color: var(--ok); color: var(--ok); }
  .fcell.remote { border-style: dashed; color: var(--ink); }
  .fcell.pending, .fcell.wait { color: var(--muted); }
  .fcell.none { color: var(--muted); border-style: dotted; }
  .fcell.broken, .fcell.lost { color: var(--warn); border-color: var(--warn); }
  .fcell.away { color: var(--muted); cursor: default; }
  .side { width: 360px; flex: none; border-left: 1px solid var(--line); display: flex; flex-direction: column; min-height: 0; overflow: auto; }
  .side.over { position: absolute; inset: 0 0 0 auto; width: min(100%, 380px); box-shadow: var(--shadow); z-index: 4; background: var(--panel); }
  .dropping { padding: 8px; border-top: 1px solid var(--line); }
  .queue { padding: 12px; display: flex; flex-direction: column; gap: 10px; }
  .qref { margin: 0; }
  .between { justify-content: space-between; }
  .ro { padding: 10px; display: flex; flex-direction: column; gap: 8px; }
  .ro pre { margin: 0; white-space: pre-wrap; font: 12px/1.45 var(--f-mono); background: var(--panel-2); padding: 8px; border-radius: 6px; }
</style>
