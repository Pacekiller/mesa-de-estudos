<script lang="ts">
  import { GOOGLE_AGENDA, connect, disconnect, getToken, google, googleUi, isDesktop, reconnect, setPdfTo } from '../core/google.svelte';
  import { ROOT_NAME, BIB_NAME } from '../core/drive';
  import { session } from '../core/session.svelte';
  import { ask } from '../ui/dialogs.svelte';

  /** Conta Google desta conta da Mesa neste dispositivo: conectar, desconectar, destino dos PDFs. */
  let dlg: HTMLDialogElement;
  let msg = $state('');

  $effect(() => {
    if (googleUi.open && !dlg.open) {
      msg = '';
      dlg.showModal();
      // No app instalado, um token novo (sem abrir nada) diz se a permissão da Agenda ainda existe.
      if (!GOOGLE_AGENDA && isDesktop() && google.status === 'on') void getToken().catch(() => {});
    } else if (!googleUi.open && dlg.open) dlg.close();
  });

  const connected = $derived(google.status === 'on' || google.status === 'sleep');
  const statusText = $derived.by(() => {
    switch (google.status) {
      case 'on': return `Conectada${google.email && google.email !== '?' ? ` como ${google.email}` : ''}.`;
      case 'sleep': return `Conectada${google.email && google.email !== '?' ? ` como ${google.email}` : ''}. Na web, a autorização dura cerca de 1 hora e é renovada no próximo uso.`;
      case 'expired': return 'A conexão venceu ou foi revogada. Conecte de novo para abrir os PDFs do Drive.';
      case 'error': return google.error || 'O último uso do Google falhou.';
      case 'off': return 'Nenhuma conta Google conectada neste dispositivo.';
      default: return '';
    }
  });

  async function doConnect() {
    msg = isDesktop() ? 'Conclua a conexão na janela do navegador que abriu…' : '';
    try {
      await connect();
      msg = 'Conta Google conectada.';
    } catch (e) {
      msg = e instanceof Error ? e.message : 'Não foi possível conectar.';
    }
  }

  async function doReconnect() {
    msg = isDesktop() ? 'Conclua a conexão na janela do navegador que abriu…' : '';
    try {
      const r = await reconnect();
      msg = r === 'done' ? 'Conta Google reconectada, agora só com o Drive.' : 'A permissão antiga foi removida. Agora clique em "Conectar conta Google" para conectar só com o Drive.';
    } catch (e) {
      msg = e instanceof Error ? e.message : 'Não foi possível reconectar.';
    }
  }

  async function doDisconnect() {
    const r = await ask(
      'Desconectar a conta Google?',
      'Os PDFs continuam no seu Google Drive e as fichas continuam na Mesa. Para abri-los aqui de novo, será preciso conectar outra vez.',
      [['y', 'Desconectar', 'danger'], ['', 'Cancelar']]
    );
    if (r !== 'y') return;
    await disconnect();
    msg = 'Conta Google desconectada neste dispositivo.';
  }
</script>

<dialog bind:this={dlg} class="social" onclose={() => (googleUi.open = false)}>
  <h2>{GOOGLE_AGENDA ? 'Google Drive e Agenda' : 'Google Drive'}</h2>
  {#if google.status === 'unavailable'}
    {#if session.mode !== 'server' || !session.user}
      <p>A conexão com o Google está disponível com uma conta num servidor da Mesa.</p>
    {:else if session.user.role === 'admin'}
      <p>O Google ainda não está configurado neste servidor. Informe as credenciais do projeto no Google Cloud em <b>menu da conta → Administração → Google</b>{isDesktop() ? ' (o app instalado usa o "ID de cliente (App para computador)" e a chave secreta dele)' : ' (a web usa o "ID de cliente (Aplicativo da Web)")'}.</p>
    {:else}
      <p>O Administrador deste servidor ainda não configurou o Google{isDesktop() ? ' para o app instalado' : ' para a web'}.</p>
    {/if}
  {:else}
    <p>Os PDFs ficam no seu Google Drive, na pasta <b>{ROOT_NAME}/{BIB_NAME}</b>. O app só enxerga os arquivos que ele mesmo criou ou que você escolher no seletor do Drive.{GOOGLE_AGENDA ? ' A Agenda é só leitura: ligue-a no widget Calendário, no botão do globo.' : ''}</p>
    <p class="g-status" class:warn={google.status === 'expired' || google.status === 'error'} role="status">{statusText}</p>
    {#if connected && google.agendaGrant}
      <div class="g-agenda" role="note">
        <p>A Mesa agora usa o Google só para o Drive, mas esta conexão ainda dá permissão de ler a sua Google Agenda. Reconecte para remover essa permissão; os PDFs no Drive não mudam.</p>
        <button class="btn pri" type="button" disabled={google.busy} onclick={doReconnect}>Reconectar sem a Agenda</button>
      </div>
    {/if}
    <div class="row">
      {#if connected}
        <button class="btn" type="button" disabled={google.busy} onclick={doDisconnect}>Desconectar</button>
      {:else}
        <button class="btn pri" type="button" disabled={google.busy} onclick={doConnect}>{google.busy ? 'Conectando…' : google.status === 'expired' ? 'Conectar de novo' : 'Conectar conta Google'}</button>
      {/if}
    </div>
    {#if msg}<p role="status">{msg}</p>{/if}

    <h3>PDFs novos</h3>
    <div class="g-opts" role="radiogroup" aria-label="Onde guardar os PDFs novos">
      <label><input type="radio" name="pdfto" checked={google.pdfTo === 'drive'} disabled={!connected} onchange={() => void setPdfTo('drive')} /> No meu Google Drive <small>(não ocupa o servidor)</small></label>
      <label><input type="radio" name="pdfto" checked={google.pdfTo === 'server'} onchange={() => void setPdfTo('server')} /> No servidor da Mesa <small>(conta no limite da conta)</small></label>
    </div>

    <h3>Bom saber</h3>
    <ul class="g-notes">
      <li>A autorização fica só neste dispositivo{isDesktop() ? ', no cofre de senhas do sistema' : ', na memória desta aba'}; o servidor da Mesa e o Administrador não têm acesso a ela.</li>
      {#if isDesktop()}<li>Enquanto o app estiver em modo de teste no Google, a conexão vence em cerca de 7 dias: a Mesa avisa e basta conectar de novo.</li>{/if}
      <li>A Mesa não compartilha arquivos. Numa mesa compartilhada, quem vê a sua mesa só abre o PDF se você o compartilhar pelo Google Drive.</li>
    </ul>
  {/if}
  <div class="row" style="justify-content:flex-end;margin-top:12px">
    <button class="btn" type="button" onclick={() => (googleUi.open = false)}>Fechar</button>
  </div>
</dialog>

<style>
  .g-status { color: var(--ink); }
  .g-status.warn { color: var(--warn); }
  .g-agenda { border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; background: var(--panel-2); display: grid; gap: 6px; justify-items: start; }
  .g-agenda p { margin: 0; font-size: 13px; }
  .g-opts { display: flex; flex-direction: column; gap: 6px; font-size: 13px; }
  .g-opts small { color: var(--muted); }
  .g-notes { margin: 0; padding-left: 18px; font-size: 12.5px; color: var(--muted); display: grid; gap: 4px; }
</style>
