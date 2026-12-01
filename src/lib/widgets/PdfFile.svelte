<script lang="ts">
  import { addDocument, downloadFile, fileStatus, files, fmtBytes, imageBlob, linkFromDrive, openFile, retryUpload, type FileStatus } from '../core/files.svelte';
  import { google, googleReady, googleUi } from '../core/google.svelte';
  import { refs } from '../core/account.svelte';
  import { setPlace, touch } from '../core/desk.svelte';
  import type { WidgetRec } from '../core/types';
  import { untrack } from 'svelte';
  import { ask } from '../ui/dialogs.svelte';

  /**
   * Widget PDF: o leitor com anotações (fase 5). O PDF fica à parte do widget: a chave do
   * arquivo em `file`, ou a referência da bibliografia em `ref` (aí o arquivo, as anotações e o
   * progresso de leitura são os da referência). Com conta, o arquivo sobe para o servidor ou
   * para o Google Drive e uma cópia fica no dispositivo; sem conta, fica só no dispositivo.
   */
  interface Data {
    file: string | null;
    name: string;
    size: number;
    lost?: boolean;
    /** Referência da bibliografia (o PDF é o dela). */
    ref?: string;
    /** Página onde a leitura parou (PDF solto; com referência, vale o progresso dela). */
    page?: number;
  }
  let { data, widget, readonly = false }: { data: Data; widget?: WidgetRec; readonly?: boolean } = $props();

  const ref = $derived(data.ref ? refs.items[data.ref] : undefined);
  const key = $derived(ref ? ref.file || null : data.file);
  const docKey = $derived(data.ref ?? data.file ?? '');

  let status = $state<FileStatus | null>(null);
  let busy = $state(false);
  let msg = $state('');
  let dropping = $state(false);
  let input = $state<HTMLInputElement>();
  let blob = $state<Blob | null>(null);
  let loadErr = $state('');
  let page = $state(1);
  const Reader = import('../pdf/PdfReader.svelte');
  const shownName = $derived(data.name || status?.name || 'documento.pdf');

  // Página inicial: a da referência ou a guardada no widget. Só quando o arquivo muda: o
  // progresso muda a cada página virada e não pode puxar o leitor de volta.
  /** Página em que o leitor abriu; só navegar a partir dela conta como leitura. */
  let initial = 1;
  let moved = false;
  $effect.pre(() => {
    void key;
    untrack(() => {
      page = initial = Math.max(1, (ref ? ref.progress.page : data.page) || 1);
      moved = false;
    });
  });

  // Estado do arquivo, atualizado quando a fila de envio anda (ou o arquivo muda).
  $effect(() => {
    const k = key;
    void files.pending.length;
    void files.sending?.key;
    void files.online;
    void files.broken;
    if (!k || readonly) {
      status = null;
      return;
    }
    void fileStatus(k).then((s) => {
      if (key === k) status = s;
    });
  });

  // Bytes do PDF para o leitor (baixa uma vez; depois abre sem rede). Tenta de novo quando a
  // conexão com o Google muda (ex.: acabou de conectar). Vínculo perdido não abre pergunta
  // sozinho (vários PDFs assim encheriam a tela de diálogos): o widget mostra "Resolver vínculo".
  $effect(() => {
    const k = key;
    void google.status;
    blob = null;
    loadErr = '';
    if (!k || readonly) return;
    let gone = false;
    void imageBlob(k).then((got) => {
      if (gone || key !== k) return;
      if (got) blob = got.blob;
      else if (!files.broken[k]) loadErr = files.googleError[k] || 'O PDF ainda não está neste dispositivo e não foi possível baixá-lo agora (sem rede?).';
    });
    return () => (gone = true);
  });

  // Progresso: a página atual vai para o widget e, com referência, para ela (com o total).
  // Abrir o leitor não grava nada: um leitor só aberto em outro dispositivo não pode desfazer
  // o progresso feito aqui.
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const p = page;
    if (!blob) return;
    if (!moved && p === initial) return;
    moved = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (ref) {
        if (ref.progress.page !== p) {
          ref.progress = { ...ref.progress, page: p, at: Date.now() };
          refs.touch(ref.id);
        }
      } else if (data.page !== p) data.page = p;
    }, 800);
  });
  function pagesKnown(n: number) {
    if (ref && ref.progress.total !== n) {
      ref.progress = { ...ref.progress, total: n };
      refs.touch(ref.id);
    }
  }

  const where = $derived.by(() => {
    if (!status) return '';
    if (files.sending?.key === key) return `Enviando para a conta · ${Math.round((files.sending.loaded / (files.sending.total || 1)) * 100)}%`;
    if (status.storage === 'drive') {
      if (status.where === 'broken') return 'Não está mais no Google Drive';
      if (status.where === 'remote') return 'No Google Drive (baixa ao abrir)';
      if (status.where === 'missing') return 'Ficha do Drive não encontrada na conta';
      return 'No Google Drive, com cópia neste dispositivo';
    }
    switch (status.where) {
      case 'local': return 'Só neste dispositivo (sem conta)';
      case 'pending': return status.error ? `Não subiu: ${status.error}` : files.online ? 'Na fila para subir à conta' : 'Esperando a rede para subir à conta';
      case 'sent': return 'Na conta e neste dispositivo';
      case 'cached': return 'Na conta, com cópia neste dispositivo';
      case 'remote': return 'Na conta (baixa ao abrir)';
      default: return files.account ? 'Não encontrado na conta (sem rede, ou foi apagado)' : 'Não encontrado neste dispositivo';
    }
  });

  const toDrive = $derived(files.account && googleReady() && google.pdfTo === 'drive');
  const sendPct = $derived(busy && files.sending ? Math.round((files.sending.loaded / (files.sending.total || 1)) * 100) : null);

  /** Um PDF recém-anexado precisa de espaço para ser lido. */
  function grow() {
    if (widget && widget.h < 420) {
      setPlace(widget, { w: Math.max(widget.w, 720), h: 640 });
      touch(widget.id);
    }
  }

  function use(r: { key: string; name: string; size: number }) {
    if (ref) {
      ref.file = r.key;
      ref.lost = false;
      refs.touch(ref.id);
    } else data.file = r.key;
    data.name = r.name;
    data.size = r.size;
    data.lost = false;
    grow();
  }

  async function take(file: File | undefined) {
    if (!file) return;
    busy = true;
    msg = '';
    try {
      use(await addDocument(file, file.name, toDrive ? 'drive' : 'server'));
    } catch (e) {
      msg = e instanceof Error ? e.message : 'Não foi possível guardar o PDF.';
    }
    busy = false;
  }

  /** Vincular do Drive: um PDF que já está no Drive (seletor do Google). */
  async function pick() {
    busy = true;
    msg = '';
    try {
      const r = await linkFromDrive();
      if (r) use(r);
    } catch (e) {
      msg = e instanceof Error ? e.message : 'Não foi possível vincular do Drive.';
    }
    busy = false;
  }

  /** O PDF sumiu do Drive: vincular de novo ou manter sem arquivo (o nome e as anotações ficam). */
  async function lostLink() {
    const r = await ask(
      'O PDF não está mais no Google Drive',
      `“${shownName}” foi apagado do Drive ou o acesso a ele foi retirado. Você pode vincular de novo (escolher o PDF no Drive) ou manter o widget sem arquivo; o nome, as anotações e as citações continuam.`,
      [['link', 'Vincular de novo', 'pri'], ['keep', 'Manter sem arquivo'], ['', 'Agora não']]
    );
    if (r === 'link') await pick();
    else if (r === 'keep') {
      if (ref) {
        ref.file = '';
        ref.lost = true;
        refs.touch(ref.id);
      } else data.file = null;
      data.lost = true;
    }
  }

  function drop(ev: DragEvent) {
    dropping = false;
    const f = ev.dataTransfer?.files?.[0];
    if (!f || readonly) return;
    ev.preventDefault();
    void take(f);
  }

  async function download() {
    if (!key) return;
    busy = true;
    msg = '';
    const ok = await downloadFile(key, shownName);
    busy = false;
    if (ok) return;
    if (files.broken[key]) return void lostLink();
    msg = files.googleError[key] || 'Não foi possível baixar o PDF agora (sem rede?).';
  }

  async function newTab() {
    if (!key) return;
    const r = await openFile(key, shownName);
    if (r === 'broken') void lostLink();
    else msg = r;
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="pdf"
  class:over={dropping}
  class:reading={!!blob}
  ondragover={(e) => { if (!readonly && !blob && e.dataTransfer?.types.includes('Files')) { e.preventDefault(); dropping = true; } }}
  ondragleave={() => (dropping = false)}
  ondrop={drop}
>
  <input bind:this={input} type="file" accept="application/pdf,.pdf" hidden onchange={(e) => void take(e.currentTarget.files?.[0])} />
  {#if readonly}
    <p class="muted pad">{data.name || 'PDF'}: o arquivo fica na conta ou no Google Drive de quem compartilhou. Para ler, peça que a pessoa o compartilhe pelo Google Drive.</p>
  {:else if !key}
    <div class="pdf-empty">
      {#if ref}<p class="lost"><b>{ref.fields.title || ref.citekey}</b>{ref.lost ? ' · sem arquivo (o vínculo com o Drive foi perdido)' : ' · sem PDF'}</p>
      {:else if data.lost}<p class="lost"><b>{data.name || 'documento.pdf'}</b> · sem arquivo (o vínculo com o Drive foi perdido)</p>{/if}
      <p>Solte um PDF aqui ou</p>
      <div class="row" style="justify-content:center">
        <button class="btn pri" type="button" disabled={busy} onclick={() => input?.click()}>{busy ? (sendPct !== null ? `Enviando ${sendPct}%` : 'Guardando…') : 'Escolher PDF'}</button>
        {#if files.account && googleReady()}<button class="btn" type="button" disabled={busy} onclick={pick}>Vincular do Drive</button>{/if}
      </div>
      <small>
        {#if !files.account}Sem conta, o PDF fica só neste dispositivo.
        {:else if toDrive}O PDF vai para o seu Google Drive (pasta Mesa de Estudos/Bibliografia); uma cópia fica aqui.
        {:else}O PDF sobe para o servidor da Mesa; uma cópia fica aqui.{/if}
        {#if files.account && google.status !== 'unavailable'}<button class="linkbtn" type="button" onclick={() => (googleUi.open = true)}>Google Drive…</button>{/if}
      </small>
    </div>
  {:else if blob}
    {#await Reader}
      <p class="muted pad">Abrindo o leitor…</p>
    {:then R}
      <R.default {blob} doc={docKey} name={shownName} bind:page onpages={pagesKnown}>
        {#snippet actions()}
          {#if where}<span class="info" role="note" title={where} aria-label={`Onde está: ${where}`}>ⓘ</span>{/if}
          <button class="btn" type="button" disabled={busy} onclick={download}>Baixar</button>
          <button class="btn" type="button" onclick={newTab}>Abrir em outra aba</button>
          {#if status?.driveLink}<a class="btn" href={status.driveLink} target="_blank" rel="noopener noreferrer">Abrir no Drive</a>{/if}
          {#if !ref}<button class="btn" type="button" disabled={busy} onclick={() => input?.click()}>Trocar</button>{/if}
        {/snippet}
      </R.default>
    {:catch}
      <p class="err pad">Não foi possível carregar o leitor. Recarregue a página.</p>
    {/await}
  {:else}
    <div class="pdf-file">
      <span class="pdf-ico" aria-hidden="true">PDF</span>
      <div class="pdf-meta">
        <b title={shownName}>{shownName}</b>
        <small>{fmtBytes(data.size || status?.size || 0)}{where ? ` · ${where}` : ''}</small>
      </div>
    </div>
    {#if loadErr}<p class="err">{loadErr}</p>{:else if status?.where !== 'broken'}<p class="muted">Abrindo…</p>{/if}
    <div class="row">
      {#if status?.where === 'broken'}<button class="btn pri" type="button" onclick={lostLink}>Resolver vínculo</button>{/if}
      <button class="btn" type="button" disabled={busy} onclick={download}>Baixar</button>
      {#if status?.driveLink}<a class="btn" href={status.driveLink} target="_blank" rel="noopener noreferrer">Abrir no Drive</a>{/if}
      {#if status?.error}<button class="btn" type="button" onclick={() => retryUpload(key ?? undefined)}>Tentar de novo</button>{/if}
    </div>
  {/if}
  {#if msg && msg !== loadErr}<p class="err" role="status">{msg}</p>{/if}
</div>

<style>
  .pdf { display: flex; flex-direction: column; gap: 10px; padding: 12px; height: 100%; box-sizing: border-box; border-radius: 8px; }
  .pdf.reading { padding: 0; gap: 0; }
  .pdf.over { outline: 2px dashed var(--accent); outline-offset: -6px; }
  .pad { padding: 12px; margin: 0; }
  .pdf-empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; text-align: center; color: var(--muted); }
  .pdf-empty p { margin: 0; }
  .pdf-file { display: flex; gap: 10px; align-items: center; min-width: 0; }
  .pdf-ico { flex: none; width: 40px; height: 48px; display: grid; place-items: center; border: 1.5px solid var(--line); border-radius: 6px; font: 600 11px/1 var(--f-mono, monospace); color: #b3261e; background: var(--panel); }
  .pdf-meta { display: flex; flex-direction: column; min-width: 0; gap: 2px; }
  .pdf-meta b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pdf-meta small { color: var(--muted); }
  .err { margin: 0; font-size: 12px; color: #b3261e; }
  .lost { color: var(--ink); }
  .info { cursor: help; color: var(--muted); font-size: 15px; padding: 0 2px; }
  .row { flex-wrap: wrap; }
  p { margin: 0; }
</style>
