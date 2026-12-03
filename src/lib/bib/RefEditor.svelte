<script lang="ts">
  import { refs, tags, type RefRec } from '../core/account.svelte';
  import { downloadFile, fileStatus, files, fmtBytes, openFile, type FileBrief, type FileStatus } from '../core/files.svelte';
  import { ask } from '../ui/dialogs.svelte';
  import { cleanDoi, doiUrl, toBibtex } from './bibtex';
  import { abrirLink, externo } from '../core/abrir';
  import Icon from '../ui/Icon.svelte';
  import AttachBox from './AttachBox.svelte';
  import { openInReader } from './open';
  import { citersOfRef, goTo } from '../core/mentions.svelte';
  import { whereName } from '../core/desks.svelte';
  import { getDef } from '../core/registry.svelte';
  import { LABELS, TYPES, applyBibtex, crossref, detachPdf, entryOf, fillMissing, linkRefFromDrive, mainFields, makeCitekey, missingFields } from './library';

  /** Editor da referência, em abas como no JabRef. */
  let {
    ref,
    brief,
    tab = $bindable('main'),
    onclose,
    onchanged
  }: {
    ref: RefRec;
    brief?: FileBrief;
    tab?: 'main' | 'files' | 'comment' | 'bibtex';
    onclose: () => void;
    /** Algo no arquivo mudou (a tabela recalcula a coluna de arquivo). */
    onchanged?: () => void;
  } = $props();

  let msg = $state('');
  let busy = $state(false);
  let newField = $state('');
  let replacing = $state(false);
  let src = $state('');
  let status = $state<FileStatus | null>(null);

  const touch = () => refs.touch(ref.id);
  const shown = $derived([...mainFields(ref.type), ...Object.keys(ref.fields).filter((k) => !mainFields(ref.type).includes(k)).sort()]);
  const groups = $derived(tags.list.filter((t) => t.scope === 'bib').sort((a, b) => a.name.localeCompare(b.name)));
  const missing = $derived(missingFields(ref));
  const doi = $derived(cleanDoi(ref.fields.doi ?? ''));
  /** Widgets que citam esta referência com ref@. */
  const citers = $derived(citersOfRef(ref.id));

  // Ao trocar de referência: limpa mensagens e recarrega o BibTeX e o estado do arquivo.
  $effect(() => {
    void ref.id;
    msg = '';
    replacing = false;
    src = toBibtex(entryOf(ref));
  });
  $effect(() => {
    const key = ref.file;
    void files.broken;
    void files.pending.length;
    status = null;
    if (key) void fileStatus(key).then((s) => { if (ref.file === key) status = s; });
  });

  function setField(k: string, v: string) {
    if (v) ref.fields[k] = v;
    else delete ref.fields[k];
    touch();
  }

  function addField() {
    const k = newField.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!k) return;
    if (!(k in ref.fields)) ref.fields[k] = '';
    newField = '';
  }

  function toggleGroup(id: string) {
    ref.tags = ref.tags.includes(id) ? ref.tags.filter((t) => t !== id) : [...ref.tags, id];
    touch();
  }

  async function fromDoi() {
    busy = true;
    msg = '';
    try {
      const added = fillMissing(ref, await crossref(ref.fields.doi ?? ''));
      msg = added.length ? `Preenchido pela Crossref: ${added.join(', ')}.` : 'A Crossref não tinha nada além do que já está aqui.';
      src = toBibtex(entryOf(ref));
    } catch (e) {
      msg = e instanceof Error ? e.message : 'Não foi possível consultar a Crossref.';
    }
    busy = false;
  }

  function applySrc() {
    try {
      applyBibtex(ref, src);
      msg = 'BibTeX aplicado.';
    } catch (e) {
      msg = e instanceof Error ? e.message : 'BibTeX inválido.';
    }
  }

  async function open() {
    busy = true;
    msg = '';
    const r = await openFile(ref.file, status?.name);
    busy = false;
    if (r === 'broken') return void lostLink();
    msg = r;
  }

  async function download() {
    busy = true;
    msg = '';
    if (!(await downloadFile(ref.file, status?.name))) msg = files.broken[ref.file] ? '' : files.googleError[ref.file] || 'Não foi possível baixar agora (sem rede?).';
    busy = false;
    if (files.broken[ref.file]) void lostLink();
  }

  /** Vínculo perdido: vincular de novo ou manter a referência sem arquivo (ela continua). */
  async function lostLink() {
    const r = await ask(
      'O PDF não está mais no Google Drive',
      `O PDF de “${ref.fields.title || ref.citekey}” foi apagado do Drive ou o acesso a ele foi retirado. A referência continua (e as citações também). Vincular de novo, escolhendo o PDF no Drive, ou manter sem arquivo?`,
      [['link', 'Vincular de novo', 'pri'], ['keep', 'Manter sem arquivo'], ['', 'Agora não']]
    );
    if (r === 'link') {
      try {
        if (await linkRefFromDrive(ref)) onchanged?.();
      } catch (e) {
        msg = e instanceof Error ? e.message : 'Não foi possível vincular do Drive.';
      }
    } else if (r === 'keep') {
      detachPdf(ref, true);
      onchanged?.();
    }
  }

  async function unlink() {
    const r = await ask('Tirar o PDF desta referência?', 'A referência continua. O arquivo não é apagado na hora: se nada mais o usar, sai sozinho depois de alguns dias (no Google Drive, ele fica).', [['y', 'Tirar o PDF', 'danger'], ['', 'Cancelar']]);
    if (r !== 'y') return;
    detachPdf(ref);
    onchanged?.();
  }

  async function remove() {
    const cited = citers.length ? ` ${citers.length === 1 ? 'Um widget a cita' : `${citers.length} widgets a citam`}: a menção passa a mostrar “referência removida”.` : '';
    const r = await ask('Excluir esta referência?', `“${ref.fields.title || ref.citekey}” sai da bibliografia (de todas as mesas). O PDF não é apagado do Google Drive.${cited}`, [['y', 'Excluir', 'danger'], ['', 'Cancelar']]);
    if (r !== 'y') return;
    refs.remove(ref.id);
    onclose();
  }

  const where = $derived.by(() => {
    if (!ref.file) return ref.lost ? 'Sem arquivo: o vínculo com o Google Drive foi perdido.' : 'Sem arquivo.';
    if (files.broken[ref.file] || status?.where === 'broken') return 'O PDF não está mais no Google Drive.';
    if (!status && !brief) return '…';
    const st = status?.storage ?? brief?.storage;
    const here = status ? ['local', 'pending', 'sent', 'cached'].includes(status.where) : !!brief?.here;
    const place = st === 'drive' ? 'No Google Drive' : st === 'device' ? 'Só neste dispositivo' : 'No servidor da Mesa';
    if (status?.where === 'pending') return 'Na fila para subir à conta.';
    if (status?.where === 'missing') return 'O arquivo não foi encontrado na conta (sem rede?).';
    return st === 'device' ? place : `${place}${here ? ', com cópia neste dispositivo' : ' (baixa ao abrir)'}.`;
  });
</script>

<div class="ed">
  <div class="ed-head">
    <b title={ref.fields.title}>{ref.citekey || 'Referência'}</b>
    {#if ref.progress.total}<small class="muted prog" title="Progresso de leitura">p. {ref.progress.page} de {ref.progress.total}</small>{/if}
    <button class="btn ic" type="button" aria-label="Fechar o editor" title="Fechar (Esc)" onclick={onclose}>✕</button>
  </div>
  <div class="ed-tabs" role="tablist">
    {#each [['main', 'Principal'], ['files', 'Arquivos e links'], ['comment', 'Comentários'], ['bibtex', 'BibTeX']] as [id, label] (id)}
      <button type="button" role="tab" aria-selected={tab === id} class:on={tab === id} onclick={() => { tab = id as typeof tab; if (id === 'bibtex') src = toBibtex(entryOf(ref)); }}>{label}</button>
    {/each}
  </div>
  <div class="ed-body">
    {#if tab === 'main'}
      {#if missing.length}<p class="warn">Faltam: {missing.join(', ')}.</p>{/if}
      <div class="grid2">
        <label>Tipo
          <select class="inp" value={ref.type} onchange={(e) => { ref.type = e.currentTarget.value; touch(); }}>
            {#each TYPES as t (t.id)}<option value={t.id}>{t.label}</option>{/each}
            {#if !TYPES.some((t) => t.id === ref.type)}<option value={ref.type}>{ref.type}</option>{/if}
          </select>
        </label>
        <label>Chave de citação
          <span class="row nowrap">
            <input class="inp" type="text" value={ref.citekey} oninput={(e) => { ref.citekey = e.currentTarget.value.replace(/[\s,{}]/g, ''); touch(); }} />
            <button class="btn" type="button" title="Gerar a partir do autor, ano e título" onclick={() => { ref.citekey = makeCitekey(ref, ref.id); touch(); }}>Gerar</button>
          </span>
        </label>
      </div>
      {#each shown as k (k)}
        <label class="fld">{LABELS[k] ?? k}
          {#if k === 'title' || k === 'abstract' || k === 'author' || k === 'editor'}
            <textarea class="inp" rows={k === 'abstract' ? 5 : 2} value={ref.fields[k] ?? ''} oninput={(e) => setField(k, e.currentTarget.value)}></textarea>
          {:else if k === 'doi'}
            <span class="row nowrap">
              <input class="inp" type="text" value={ref.fields[k] ?? ''} oninput={(e) => setField(k, e.currentTarget.value)} />
              <button class="btn ic" type="button" aria-label="Abrir DOI" title={doi ? `Abrir a página do DOI (${doiUrl(doi)})` : 'Abrir DOI: o campo não tem um DOI válido'} disabled={!doi} onclick={() => void abrirLink(doiUrl(doi))}><Icon name="ext" /></button>
            </span>
          {:else}
            <input class="inp" type="text" value={ref.fields[k] ?? ''} oninput={(e) => setField(k, e.currentTarget.value)} />
          {/if}
          {#if k === 'author' || k === 'editor'}<small class="muted">Separe os nomes com “and”: Silva, João and Souza, Maria</small>{/if}
        </label>
      {/each}
      <div class="row">
        <input class="inp" type="text" placeholder="outro campo (ex.: isbn)" aria-label="Nome de outro campo" bind:value={newField} onkeydown={(e) => { if (e.key === 'Enter') addField(); }} />
        <button class="btn" type="button" onclick={addField}>Adicionar campo</button>
        {#if doi}<button class="btn" type="button" disabled={busy} onclick={fromDoi}>{busy ? 'Consultando…' : 'Completar pelo DOI'}</button>{/if}
      </div>
      <fieldset class="grp">
        <legend>Grupos</legend>
        {#each groups as g (g.id)}
          <label class="row nowrap"><input type="checkbox" checked={ref.tags.includes(g.id)} onchange={() => toggleGroup(g.id)} /> {g.name}</label>
        {:else}
          <small class="muted">Nenhum grupo ainda. Crie grupos na coluna da esquerda.</small>
        {/each}
      </fieldset>
      <fieldset class="grp cited">
        <legend>Citado em</legend>
        {#each citers as c (c.id)}
          <button class="lnk" type="button" title="Abrir o widget" onclick={() => void goTo(c.id)}>{c.title} <small class="muted">· {whereName(c)} · {getDef(c.type)?.name ?? 'Widget'}</small></button>
        {:else}
          <small class="muted">Nenhum widget cita esta referência. Para citar, digite ref@ num texto.</small>
        {/each}
      </fieldset>
      <div class="row end"><button class="btn danger" type="button" onclick={remove}>Excluir referência</button></div>
    {:else if tab === 'files'}
      <p class="where" class:warn={!!ref.file && (files.broken[ref.file] || status?.where === 'broken')}>{where}</p>
      {#if ref.file}
        {#if status?.name}<p class="muted fname">{status.name}{status.size ? ` · ${fmtBytes(status.size)}` : ''}</p>{/if}
        <div class="row">
          {#if files.broken[ref.file] || status?.where === 'broken'}
            <button class="btn pri" type="button" onclick={lostLink}>Resolver vínculo</button>
          {:else}
            <button class="btn pri" type="button" onclick={() => openInReader(ref.id)}>Ler</button>
            <button class="btn" type="button" disabled={busy} onclick={open}>Abrir em outra aba</button>
            <button class="btn" type="button" disabled={busy} onclick={download}>Baixar</button>
          {/if}
          {#if status?.driveLink}<a class="btn" href={status.driveLink} use:externo>Abrir no Drive</a>{/if}
          <button class="btn" type="button" onclick={() => (replacing = !replacing)}>Trocar</button>
          <button class="btn danger" type="button" onclick={unlink}>Tirar o PDF</button>
        </div>
        {#if replacing}<AttachBox {ref} ondone={() => { replacing = false; onchanged?.(); }} />{/if}
      {:else}
        <AttachBox {ref} ondone={() => onchanged?.()} />
      {/if}
      <h4>Links</h4>
      <ul class="links">
        {#if doi}<li>DOI: <a href={doiUrl(doi)} use:externo>{doi}</a></li>{/if}
        {#if ref.fields.url}<li>URL: <a href={ref.fields.url} use:externo>{ref.fields.url}</a></li>{/if}
        {#if !doi && !ref.fields.url}<li class="muted">Sem DOI nem URL.</li>{/if}
      </ul>
      <p class="muted small">A Mesa não compartilha arquivos. Numa mesa compartilhada, quem vê esta bibliografia só abre o PDF se você o compartilhar pelo Google Drive.</p>
    {:else if tab === 'comment'}
      <textarea class="inp grow" aria-label="Comentários" placeholder="Anotações sobre esta referência…" value={ref.comment} oninput={(e) => { ref.comment = e.currentTarget.value; touch(); }}></textarea>
    {:else}
      <textarea class="inp grow mono" aria-label="Código BibTeX" spellcheck="false" bind:value={src}></textarea>
      <div class="row">
        <button class="btn pri" type="button" onclick={applySrc}>Aplicar</button>
        <button class="btn" type="button" onclick={() => (src = toBibtex(entryOf(ref)))}>Desfazer edição</button>
        <button class="btn" type="button" onclick={() => void navigator.clipboard?.writeText(toBibtex(entryOf(ref))).then(() => (msg = 'BibTeX copiado.'))}>Copiar</button>
      </div>
    {/if}
    {#if msg}<p class="msg" role="status">{msg}</p>{/if}
  </div>
</div>

<style>
  .cited { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; }
  .lnk { border: 0; background: transparent; padding: 2px 0; color: var(--accent); cursor: pointer; text-align: left; font: inherit; }
  .lnk:hover { text-decoration: underline; }
  .ed { display: flex; flex-direction: column; min-height: 0; height: 100%; background: var(--panel); }
  .ed-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; border-bottom: 1px solid var(--line); }
  .ed-head b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
  .prog { white-space: nowrap; font-size: 11.5px; }
  .ed-tabs { display: flex; gap: 2px; padding: 6px 8px 0; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
  .ed-tabs button { border: 1px solid transparent; border-bottom: none; background: none; padding: 5px 8px; border-radius: 6px 6px 0 0; cursor: pointer; font: inherit; font-size: 12.5px; color: var(--muted); }
  .ed-tabs button.on { border-color: var(--line); background: var(--panel-2); color: var(--ink); font-weight: 600; }
  .ed-body { flex: 1; overflow: auto; padding: 10px; display: flex; flex-direction: column; gap: 8px; min-height: 0; }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  label, .fld { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: var(--muted); }
  label :is(input, select, textarea) { color: var(--ink); font-size: 13px; }
  .row.nowrap { flex-wrap: nowrap; flex-direction: row; align-items: center; color: var(--ink); }
  .row.end { justify-content: flex-end; }
  .grp { border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px; display: flex; flex-direction: column; gap: 4px; }
  .grp legend { font-size: 12px; color: var(--muted); padding: 0 4px; }
  .warn { color: var(--warn); margin: 0; font-size: 12.5px; }
  .where { margin: 0; }
  .fname { margin: 0; font-size: 12px; overflow-wrap: anywhere; }
  .links { margin: 0; padding-left: 18px; font-size: 12.5px; overflow-wrap: anywhere; }
  h4 { margin: 6px 0 0; font-size: 12.5px; }
  .small { font-size: 12px; }
  .grow { flex: 1; min-height: 180px; resize: vertical; }
  .mono { font: 12px/1.45 var(--f-mono); }
  .msg { margin: 0; font-size: 12.5px; }
</style>
