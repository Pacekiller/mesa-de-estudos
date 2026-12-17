<script lang="ts" module>
  /** Diálogo "Minha conta" (menu da conta). */
  export const accountUi = $state({ open: false });
</script>

<script lang="ts">
  import { deleteAccount, logoutAndPurge, requestEmailChange, session, updateName } from '../core/session.svelte';
  import { disconnect, google } from '../core/google.svelte';
  import { legalUi } from '../legal/legal.svelte';

  let dlg: HTMLDialogElement;
  let delOpen = $state(false);
  let delPass = $state('');
  let delMsg = $state('');
  let busy = $state(false);
  let name = $state('');
  let nameMsg = $state('');
  let newEmail = $state('');
  let emailMsg = $state('');

  $effect(() => {
    if (accountUi.open && !dlg.open) {
      delOpen = false;
      delPass = '';
      delMsg = '';
      name = session.user?.name ?? '';
      nameMsg = '';
      newEmail = '';
      emailMsg = '';
      dlg.showModal();
    } else if (!accountUi.open && dlg.open) dlg.close();
  });

  async function saveName(ev: SubmitEvent) {
    ev.preventDefault();
    busy = true;
    nameMsg = (await updateName(name)) || 'Nome salvo.';
    busy = false;
  }

  async function changeEmail(ev: SubmitEvent) {
    ev.preventDefault();
    busy = true;
    const err = await requestEmailChange(newEmail);
    emailMsg = err || `Enviamos um link de confirmação para ${newEmail.trim()}. Abra-o e confirme com a sua senha; até lá, o e-mail da conta continua ${session.user?.email}. Depois da troca, entre de novo com o e-mail novo.`;
    if (!err) newEmail = '';
    busy = false;
  }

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

    <h3>Nome</h3>
    <form class="form ac-row" onsubmit={saveName}>
      <label for="ac-name" class="sr">Nome</label>
      <input class="inp" id="ac-name" type="text" autocomplete="name" maxlength="80" required bind:value={name} />
      <button class="btn" type="submit" disabled={busy || !name.trim() || name.trim() === session.user.name}>Salvar nome</button>
    </form>
    {#if nameMsg}<p role="status">{nameMsg}</p>{/if}

    <h3>E-mail</h3>
    <form class="form ac-row" onsubmit={changeEmail}>
      <label for="ac-email" class="sr">Novo e-mail</label>
      <input class="inp" id="ac-email" type="email" autocomplete="email" placeholder="novo e-mail" required bind:value={newEmail} />
      <button class="btn" type="submit" disabled={busy || !newEmail.trim()}>Trocar e-mail</button>
    </form>
    {#if emailMsg}<p role="status">{emailMsg}</p>{/if}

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
  .form.ac-row { flex-direction: row; gap: 8px; align-items: center; padding: 0; }
  .ac-row .inp { flex: 1; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  .ac-del { border: 1px solid var(--warn); border-radius: 8px; padding: 10px; }
  .g-notes { margin: 0; padding-left: 18px; font-size: 12.5px; color: var(--muted); display: grid; gap: 4px; }
</style>
