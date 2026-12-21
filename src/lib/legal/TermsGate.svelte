<script lang="ts">
  import { acceptTerms, logout, needsTerms, session } from '../core/session.svelte';
  import { legalUi } from './legal.svelte';
  import { LEGAL_VERSION } from './versao';

  /** Pede o aceite da versão atual da Política e dos Termos antes de usar a conta. */
  let dlg: HTMLDialogElement;
  let accepted = $state(false);
  let msg = $state('');
  let busy = $state(false);
  const first = $derived(!session.user?.termsVersion);

  $effect(() => {
    const need = needsTerms() && !legalUi.doc;
    if (need && !dlg.open) {
      accepted = false;
      msg = '';
      dlg.showModal();
    } else if (!need && dlg.open) dlg.close();
  });

  async function ok() {
    busy = true;
    msg = await acceptTerms();
    busy = false;
  }
</script>

<dialog bind:this={dlg} class="social" aria-labelledby="tg-title" oncancel={(e) => e.preventDefault()}>
  <h2 id="tg-title">{first ? 'Política de Privacidade e Termos de Uso' : 'A Política de Privacidade e os Termos mudaram'}</h2>
  <p>{first ? 'Para continuar usando a sua conta neste servidor, leia e aceite os documentos abaixo.' : 'Leia a nova versão e aceite para continuar usando a sua conta.'} Eles explicam quais dados a Mesa guarda, para quê, com quem compartilha e como você exporta ou apaga os seus dados.</p>
  <p><button class="linkbtn" type="button" onclick={() => (legalUi.doc = 'privacidade')}>Ler a Política de Privacidade</button> · <button class="linkbtn" type="button" onclick={() => (legalUi.doc = 'termos')}>Ler os Termos de Uso</button> <small>(versão {LEGAL_VERSION})</small></p>
  <label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" bind:checked={accepted} style="margin-top:3px" /> <span>Declaro ter 18 anos ou mais, li e aceito a Política de Privacidade e os Termos de Uso.</span></label>
  {#if msg}<p role="alert">{msg}</p>{/if}
  <div class="row" style="justify-content:flex-end;margin-top:12px">
    <button class="btn" type="button" onclick={logout}>Sair da conta</button>
    <button class="btn pri" type="button" disabled={!accepted || busy} onclick={ok}>{busy ? 'Aguarde…' : 'Aceitar e continuar'}</button>
  </div>
</dialog>
