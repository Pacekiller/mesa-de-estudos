<script lang="ts">
  import { addDocument, downloadFile, fileStatus, fileUrl, files, fmtBytes, retryUpload, type FileStatus } from '../core/files.svelte';
  import { isTauri } from '../core/util';

  /**
   * Um PDF guardado à parte do widget (a chave fica em `file`). Com conta, sobe para o
   * servidor e uma cópia fica no dispositivo; sem conta, fica só no dispositivo.
   * Na fase 5 este widget passa a ter o leitor com anotações.
   */
  let { data }: { data: { file: string | null; name: string; size: number } } = $props();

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
    switch (status.where) {
      case 'local': return 'Só neste dispositivo (sem conta)';
      case 'pending': return status.error ? `Não subiu: ${status.error}` : files.online ? 'Na fila para subir à conta' : 'Esperando a rede para subir à conta';
      case 'sent': return 'Na conta e neste dispositivo';
      case 'cached': return 'Na conta, com cópia neste dispositivo';
      case 'remote': return status.storage === 'drive' ? 'No Google Drive (baixa ao abrir)' : 'Na conta (baixa ao abrir)';
      default: return files.account ? 'Não encontrado na conta (sem rede, ou foi apagado)' : 'Não encontrado neste dispositivo';
    }
  });

  async function take(file: File | undefined) {
    if (!file) return;
    busy = true;
    msg = '';
    try {
      const r = await addDocument(file, file.name);
      data.file = r.key;
      data.name = r.name;
      data.size = r.size;
    } catch (e) {
      msg = e instanceof Error ? e.message : 'Não foi possível guardar o PDF.';
    }
    busy = false;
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
    const url = await fileUrl(data.file);
    busy = false;
    if (!url) {
      msg = 'O PDF ainda não está neste dispositivo e não foi possível baixá-lo agora (sem rede?).';
      return;
    }
    // No app instalado, abrir em outra janela nem sempre é possível: baixa o arquivo.
    const win = isTauri() ? null : window.open(url, '_blank', 'noopener');
    if (!win) await download();
  }

  async function download() {
    if (!data.file) return;
    busy = true;
    msg = '';
    if (!(await downloadFile(data.file, data.name))) msg = 'Não foi possível baixar o PDF agora (sem rede?).';
    busy = false;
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
      <p>Solte um PDF aqui ou</p>
      <button class="btn pri" type="button" disabled={busy} onclick={() => input?.click()}>{busy ? 'Guardando…' : 'Escolher PDF'}</button>
      <small>{files.account ? 'O PDF sobe para a sua conta; uma cópia fica neste dispositivo.' : 'Sem conta, o PDF fica só neste dispositivo.'}</small>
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
</style>
