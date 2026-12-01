<script lang="ts">
  import type { RefRec } from '../core/account.svelte';
  import { files } from '../core/files.svelte';
  import { google, googleReady, googleUi } from '../core/google.svelte';
  import { attachPdf, linkRefFromDrive, pdfDestination, planAttach, type AttachPlan } from './library';

  /**
   * Anexar o PDF de uma referência: soltar, escolher ou vincular do Drive. Com DOI, o nome é
   * o DOI; sem DOI (nem no PDF), a pessoa confirma ou edita o nome sugerido.
   */
  let { ref, initial, ondone }: { ref: RefRec; initial?: File; ondone?: (attached: boolean) => void } = $props();

  let plan = $state<AttachPlan | null>(null);
  let name = $state('');
  let busy = $state(false);
  let msg = $state('');
  let dropping = $state(false);
  let input = $state<HTMLInputElement>();
  const pct = $derived(busy && files.sending ? Math.round((files.sending.loaded / (files.sending.total || 1)) * 100) : null);

  async function take(f: File | undefined) {
    if (!f) return;
    msg = '';
    busy = true;
    try {
      const p = await planAttach(ref, f);
      if (p.foundDoi) msg = `DOI encontrado no PDF: ${p.foundDoi}. Ele entra na referência.`;
      if (p.needsName) {
        plan = p;
        name = p.name;
        busy = false;
        return;
      }
      await attachPdf(ref, p);
      ondone?.(true);
    } catch (e) {
      msg = e instanceof Error ? e.message : 'Não foi possível guardar o PDF.';
    }
    busy = false;
  }

  async function confirmName() {
    if (!plan) return;
    busy = true;
    msg = '';
    try {
      await attachPdf(ref, plan, name.trim() || plan.name);
      plan = null;
      ondone?.(true);
    } catch (e) {
      msg = e instanceof Error ? e.message : 'Não foi possível guardar o PDF.';
    }
    busy = false;
  }

  async function fromDrive() {
    busy = true;
    msg = '';
    try {
      if (await linkRefFromDrive(ref)) ondone?.(true);
    } catch (e) {
      msg = e instanceof Error ? e.message : 'Não foi possível vincular do Drive.';
    }
    busy = false;
  }

  // PDF solto numa linha da tabela: começa já com ele.
  let started = false;
  $effect(() => {
    if (initial && !started) {
      started = true;
      void take(initial);
    }
  });

  function drop(ev: DragEvent) {
    dropping = false;
    const f = ev.dataTransfer?.files?.[0];
    if (!f) return;
    ev.preventDefault();
    void take(f);
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="attach"
  class:over={dropping}
  ondragover={(e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); dropping = true; } }}
  ondragleave={() => (dropping = false)}
  ondrop={drop}
>
  <input bind:this={input} type="file" accept="application/pdf,.pdf" hidden onchange={(e) => void take(e.currentTarget.files?.[0])} />
  {#if plan}
    <label class="att-name">
      <span>Sem DOI: confirme o nome do arquivo</span>
      <input class="inp" type="text" bind:value={name} onkeydown={(e) => { if (e.key === 'Enter') void confirmName(); }} />
    </label>
    <div class="row">
      <button class="btn pri" type="button" disabled={busy} onclick={confirmName}>{busy ? (pct !== null ? `Enviando ${pct}%` : 'Guardando…') : 'Guardar PDF'}</button>
      <button class="btn" type="button" disabled={busy} onclick={() => (plan = null)}>Cancelar</button>
    </div>
  {:else}
    <p class="att-hint">Solte o PDF aqui ou</p>
    <div class="row">
      <button class="btn pri" type="button" disabled={busy} onclick={() => input?.click()}>{busy ? (pct !== null ? `Enviando ${pct}%` : 'Lendo…') : 'Escolher PDF'}</button>
      {#if files.account && googleReady()}<button class="btn" type="button" disabled={busy} onclick={fromDrive}>Vincular do Drive</button>{/if}
    </div>
    <small class="muted">
      {#if !files.account}Sem conta, o PDF fica só neste dispositivo.
      {:else if pdfDestination() === 'drive'}Vai para o seu Google Drive (Mesa de Estudos/Bibliografia).
      {:else}Vai para o servidor da Mesa.{/if}
      {#if files.account && google.status !== 'unavailable'}<button class="linkbtn" type="button" onclick={() => (googleUi.open = true)}>Google Drive…</button>{/if}
    </small>
  {/if}
  {#if msg}<p class="att-msg" role="status">{msg}</p>{/if}
</div>

<style>
  .attach { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1.5px dashed var(--line); border-radius: 8px; }
  .attach.over { border-color: var(--accent); background: var(--panel-2); }
  .att-hint { margin: 0; color: var(--muted); }
  .att-name { display: flex; flex-direction: column; gap: 4px; font-size: 12.5px; }
  .att-msg { margin: 0; font-size: 12px; }
</style>
