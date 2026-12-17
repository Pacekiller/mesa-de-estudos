<script lang="ts" module>
  /** Diálogo "Minha conta" (menu da conta). */
  export const accountUi = $state({ open: false });
</script>

<script lang="ts">
  import { deleteAccount, logoutAndPurge, session } from '../core/session.svelte';
  import { disconnect, google } from '../core/google.svelte';
  import { legalUi } from '../legal/legal.svelte';

  let dlg: HTMLDialogElement;
  let delOpen = $state(false);
  let delPass = $state('');
  let delMsg = $state('');
  let busy = $state(false);

  $effect(() => {
    if (accountUi.open && !dlg.open) {
      delOpen = false;
      delPass = '';
      delMsg = '';
      dlg.showModal();
    } else if (!accountUi.open && dlg.open) dlg.close();
  });

  async function doDelete(ev: SubmitEvent) {
    ev.preventDefault();
    const user = session.user;
    if (!user || !delPass) return;
    busy = true;
    delMsg = await deleteAccount(delPass);
    if (delMsg) {
      busy = false;
      return;
    }
    // Conta apagada no servidor: revoga o Google neste dispositivo e limpa os dados locais.
    if (google.status === 'on' || google.status === 'sleep' || google.status === 'expired') await disconnect().catch(() => {});
    await logoutAndPurge(user.id);
  }
</script>

<dialog bind:this={dlg} class="social" aria-labelledby="ac-title" onclose={() => (accountUi.open = false)}>
  <h2 id="ac-title">Minha conta</h2>
  {#if session.user}
    <p><b>{session.user.name || '(sem nome)'}</b> · {session.user.email}</p>

    <h3>Seus dados</h3>
    <ul class="g-notes">
      <li>Para baixar tudo o que a conta guarda, use o botão <b>Backup</b> (disquete) na barra: o .zip leva todas as mesas, widgets, Gaveta, mapa, Bibliografia, anotações e, se quiser, imagens e PDFs.</li>
      <li>Como a Mesa trata os seus dados: <button class="linkbtn" type="button" onclick={() => (legalUi.doc = 'privacidade')}>Política de Privacidade</button> · <button class="linkbtn" type="button" onclick={() => (legalUi.doc = 'termos')}>Termos de Uso</button>.</li>
    </ul>

    <h3>Excluir minha conta</h3>
    {#if !delOpen}
      <p>Apaga a conta e tudo o que ela guarda no servidor. Não dá para desfazer.</p>
      <button class="btn danger" type="button" onclick={() => (delOpen = true)}>Excluir minha conta…</button>
    {:else}
      <form class="form ac-del" onsubmit={doDelete}>
        <p><b>Isto apaga agora, sem volta:</b> a conta, todas as mesas e widgets, a Gaveta, o mapa global, a Bibliografia com as anotações, as imagens e PDFs guardados no servidor, as extensões que você enviou, as amizades e os compartilhamentos. Nos históricos de outras pessoas, você aparece como "conta excluída".</p>
        <ul class="g-notes">
          <li>As cópias de segurança do servidor guardam os últimos 7 dias: a conta some delas em até 7 dias.</li>
          <li>Os PDFs que estão no seu Google Drive continuam lá (eles são seus); a conexão com o Google neste dispositivo é desfeita.</li>
          <li>Os dados desta conta neste dispositivo também são apagados. Em outros dispositivos, eles saem quando você abrir o app lá e sair da conta.</li>
          <li>Quer guardar uma cópia? Faça um <b>Backup</b> antes.</li>
        </ul>
        <label for="ac-pass">Digite a sua senha para confirmar<input class="inp" id="ac-pass" type="password" autocomplete="current-password" bind:value={delPass} required /></label>
        {#if delMsg}<p role="alert" class="err">{delMsg}</p>{/if}
        <div class="row">
          <button class="btn" type="button" onclick={() => { delOpen = false; delPass = ''; delMsg = ''; }}>Cancelar</button>
          <button class="btn danger" type="submit" disabled={busy || !delPass}>{busy ? 'Excluindo…' : 'Excluir a conta para sempre'}</button>
        </div>
      </form>
    {/if}
  {/if}
  <div class="row" style="justify-content:flex-end;margin-top:12px">
    <button class="btn" type="button" onclick={() => (accountUi.open = false)}>Fechar</button>
  </div>
</dialog>

<style>
  .ac-del { border: 1px solid var(--warn); border-radius: 8px; padding: 10px; }
  .g-notes { margin: 0; padding-left: 18px; font-size: 12.5px; color: var(--muted); display: grid; gap: 4px; }
</style>
