<script lang="ts">
  import { addDocument, downloadFile, fileStatus, fileUrl, files, fmtBytes, linkFromDrive, retryUpload, type FileStatus } from '../core/files.svelte';
  import { google, googleReady, googleUi } from '../core/google.svelte';
  import { ask } from '../ui/dialogs.svelte';
  import { isTauri } from '../core/util';

  /**
   * Um PDF guardado à parte do widget (a chave fica em `file`). Com conta, sobe para o
   * servidor e uma cópia fica no dispositivo; sem conta, fica só no dispositivo.
   * Na fase 5 este widget passa a ter o leitor com anotações.
   */
  let { data }: { data: { file: string | null; name: string; size: number; lost?: boolean } } = $props();

  let status = $state<FileStatus | null>(null);
  let busy = $state(false);
  let msg = $state('');
  let dropping = $state(false);
  let input = $state<HTMLInputElement>();

  // Atualiza o estado quando a fila de envio anda (ou o arquivo muda).
  $effect(() => {
    const key = data.file;
    void files.pending.length;
    void files.sending?.key;
    void files.online;
    void files.broken;
    if (!key) {
      status = null;
      return;
    }
    void fileStatus(key).then((s) => {
      if (data.file === key) status = s;
    });
  });

  const where = $derived.by(() => {
    if (!status) return '';
    if (files.sending?.key === data.file) return `Enviando para a conta · ${Math.round((files.sending.loaded / (files.sending.total || 1)) * 100)}%`;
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

  function use(r: { key: string; name: string; size: number }) {
    data.file = r.key;
    data.name = r.name;
    data.size = r.size;
    data.lost = false;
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

  /** O PDF sumiu do Drive: vincular de novo ou manter o widget sem arquivo (o nome fica). */
  async function lostLink() {
    const r = await ask(
      'O PDF não está mais no Google Drive',
      `“${data.name || 'documento.pdf'}” foi apagado do Drive ou o acesso a ele foi retirado. Você pode vincular de novo (escolher o PDF no Drive) ou manter o widget sem arquivo; o nome e as citações continuam.`,
      [['link', 'Vincular de novo', 'pri'], ['keep', 'Manter sem arquivo'], ['', 'Agora não']]
    );
    if (r === 'link') await pick();
    else if (r === 'keep') {
      data.file = null;
      data.lost = true;
    }
  }

  function drop(ev: DragEvent) {
    dropping = false;
    const f = ev.dataTransfer?.files?.[0];
    if (!f) return;
    ev.preventDefault();
    void take(f);
  }

  async function open() {
    if (!data.file) return;
    busy = true;
    msg = '';
    const key = data.file;
    const url = await fileUrl(key);
    busy = false;
    if (!url) {
      if (files.broken[key]) return void lostLink();
      msg = files.googleError[key] || 'O PDF ainda não está neste dispositivo e não foi possível baixá-lo agora (sem rede?).';
      return;
    }
    // No app instalado, abrir em outra janela nem sempre é possível: baixa o arquivo.
    // Sem 'noopener': com ele, window.open sempre devolve null e o PDF seria baixado também.
    const win = isTauri() ? null : window.open(url, '_blank');
    if (win) win.opener = null;
    else await download();
  }

  async function download() {
    if (!data.file) return;
    busy = true;
    msg = '';
    const key = data.file;
    const ok = await downloadFile(key, data.name);
    busy = false;
    if (ok) return;
    if (files.broken[key]) return void lostLink();
    msg = files.googleError[key] || 'Não foi possível baixar o PDF agora (sem rede?).';
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="pdf"
  class:over={dropping}
  ondragover={(e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); dropping = true; } }}
  ondragleave={() => (dropping = false)}
  ondrop={drop}
>
  <input bind:this={input} type="file" accept="application/pdf,.pdf" hidden onchange={(e) => void take(e.currentTarget.files?.[0])} />
  {#if !data.file}
    <div class="pdf-empty">
      {#if data.lost}<p class="lost"><b>{data.name || 'documento.pdf'}</b> · sem arquivo (o vínculo com o Drive foi perdido)</p>{/if}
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
  {:else}
    <div class="pdf-file">
      <span class="pdf-ico" aria-hidden="true">PDF</span>
      <div class="pdf-meta">
        <b title={data.name}>{data.name || 'documento.pdf'}</b>
        <small>{fmtBytes(data.size || status?.size || 0)}{where ? ` · ${where}` : ''}</small>
      </div>
    </div>
    <div class="row">
      <button class="btn pri" type="button" disabled={busy} onclick={open}>Abrir</button>
      <button class="btn" type="button" disabled={busy} onclick={download}>Baixar</button>
      <button class="btn" type="button" disabled={busy} onclick={() => input?.click()}>Trocar</button>
      {#if status?.driveLink}<a class="btn" href={status.driveLink} target="_blank" rel="noopener noreferrer">Abrir no Drive</a>{/if}
      {#if status?.where === 'broken'}<button class="btn" type="button" onclick={lostLink}>Resolver vínculo</button>{/if}
      {#if status?.error}<button class="btn" type="button" onclick={() => retryUpload(data.file ?? undefined)}>Tentar de novo</button>{/if}
    </div>
  {/if}
  {#if msg}<p class="err" role="status">{msg}</p>{/if}
</div>

<style>
  .pdf { display: flex; flex-direction: column; gap: 10px; padding: 12px; height: 100%; box-sizing: border-box; border-radius: 8px; }
  .pdf.over { outline: 2px dashed var(--accent); outline-offset: -6px; }
  .pdf-empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; text-align: center; color: var(--muted); }
  .pdf-empty p { margin: 0; }
  .pdf-file { display: flex; gap: 10px; align-items: center; min-width: 0; }
  .pdf-ico { flex: none; width: 40px; height: 48px; display: grid; place-items: center; border: 1.5px solid var(--line); border-radius: 6px; font: 600 11px/1 var(--f-mono, monospace); color: #b3261e; background: var(--panel); }
  .pdf-meta { display: flex; flex-direction: column; min-width: 0; gap: 2px; }
  .pdf-meta b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pdf-meta small { color: var(--muted); }
  .err { margin: 0; font-size: 12px; color: #b3261e; }
  .lost { color: var(--ink); }
  .row { flex-wrap: wrap; }
</style>
