<script lang="ts">
  import { LEGAL_TITLE, legalHtml, legalUi, legalFromHash, type LegalDoc } from './legal.svelte';
  import { LEGAL_VERSION } from './versao';

  /** Política de Privacidade e Termos de Uso, com ou sem login. */
  let dlg: HTMLDialogElement;

  $effect(() => {
    legalFromHash();
    const onHash = () => legalFromHash();
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  });

  $effect(() => {
    if (legalUi.doc && !dlg.open) dlg.showModal();
    else if (!legalUi.doc && dlg.open) dlg.close();
  });

  function close() {
    legalUi.doc = '';
    if (/^#\/?(privacidade|termos)$/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
  }
  const other = (d: LegalDoc): LegalDoc => (d === 'privacidade' ? 'termos' : 'privacidade');
</script>

<dialog bind:this={dlg} class="social legal" aria-labelledby="lg-title" onclose={close}>
  {#if legalUi.doc}
    <div class="lg-head">
      <span id="lg-title" class="sr">{LEGAL_TITLE[legalUi.doc]}</span>
      <small>Versão {LEGAL_VERSION}</small>
      <button class="linkbtn" type="button" onclick={() => (legalUi.doc = other(legalUi.doc as LegalDoc))}>Ver {LEGAL_TITLE[other(legalUi.doc)]}</button>
    </div>
    <div class="lg-body">{@html legalHtml(legalUi.doc)}</div>
  {/if}
  <div class="row" style="justify-content:flex-end;margin-top:12px">
    <button class="btn" type="button" onclick={close}>Fechar</button>
  </div>
</dialog>

<style>
  dialog.legal { width: min(760px, calc(100vw - 24px)); }
  .lg-head { display: flex; gap: 12px; align-items: center; justify-content: space-between; color: var(--muted); }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  .lg-body { max-height: min(70vh, 720px); overflow: auto; padding-right: 6px; line-height: 1.5; }
  .lg-body :global(h2) { font-size: 20px; margin: 8px 0 10px; }
  .lg-body :global(h3) { font-size: 15px; margin: 18px 0 6px; }
  .lg-body :global(p), .lg-body :global(li) { font-size: 14px; }
  .lg-body :global(ul) { padding-left: 20px; }
  .lg-body :global(.lg-fill) { background: var(--warn); color: var(--panel); border-radius: 3px; padding: 0 3px; }
  .lg-body :global(.lg-table) { overflow-x: auto; }
  .lg-body :global(table) { border-collapse: collapse; font-size: 13px; width: 100%; }
  .lg-body :global(th), .lg-body :global(td) { border: 1px solid var(--line); padding: 6px; text-align: left; vertical-align: top; }
</style>
