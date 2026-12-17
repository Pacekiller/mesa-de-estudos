<script lang="ts">
  import { desk } from '../core/desk.svelte';
  import {
    createInvite, deleteInvite, listAccounts, listInvites, loadSettings, saveSettings, session, setRole, setServerUrl,
    type Account, type Invite, type ServerSettings
  } from '../core/session.svelte';
  import { ROLE_HELP, ROLE_LABEL, type Role } from '../core/types';
  import { desks } from '../core/desks.svelte';
  import { applyImport, buildBackupZip, planImport, readBackupFile, type Plan } from '../core/importer';
  import { saveFile } from '../core/savefile';
  import { fmtBytes } from '../core/files.svelte';
  import MergeReview from './MergeReview.svelte';

  let {
    which = $bindable(),
    incoming = $bindable(null),
    onimported
  }: {
    which: '' | 'backup' | 'users' | 'server';
    /** Importação já planejada por fora (mesas deste dispositivo levadas para a conta) com conflitos a revisar. */
    incoming?: Plan | null;
    onimported?: () => void;
  } = $props();

  let dlg: HTMLDialogElement;
  let msg = $state('');
  let accounts = $state<Account[]>([]);
  let settings = $state<ServerSettings | null>(null);
  let invites = $state<Invite[]>([]);
  let inviteNote = $state('');
  let url = $state('');
  let fileInput = $state<HTMLInputElement>();
  const ROLES: Role[] = ['reader', 'user', 'reviewer', 'admin'];

  $effect(() => {
    if (incoming) {
      plan = incoming;
      incoming = null;
      which = 'backup';
    }
  });

  $effect(() => {
    if (which && !dlg.open) {
      msg = '';
      if (which === 'users') void loadUsers();
      if (which === 'server') url = session.serverUrl;
      dlg.showModal();
    }
    if (!which && dlg.open) dlg.close();
  });

  async function loadUsers() {
    try {
      accounts = await listAccounts();
      settings = await loadSettings();
      invites = await listInvites();
    } catch {
      msg = 'Não foi possível listar as contas. Só o Administrador tem acesso.';
    }
  }

  async function changeRole(a: Account, role: Role) {
    try {
      await setRole(a.id, role);
      a.role = role;
      msg = `${a.name || a.email || 'A conta'} agora é ${ROLE_LABEL[role]}.`;
    } catch {
      msg = 'O servidor recusou a mudança.';
      await loadUsers();
    }
  }

  async function applySettings(ev: SubmitEvent) {
    ev.preventDefault();
    if (!settings) return;
    try {
      await saveSettings($state.snapshot(settings));
      msg = 'Opções do servidor salvas.';
    } catch {
      msg = 'O servidor recusou as opções. Confira os valores.';
    }
  }

  async function newInvite() {
    try {
      const inv = await createInvite(inviteNote.trim(), 7);
      invites = [inv, ...invites];
      inviteNote = '';
      msg = `Convite criado: ${inv.code} (vale por 7 dias).`;
    } catch {
      msg = 'Não foi possível criar o convite.';
    }
  }

  async function dropInvite(inv: Invite) {
    try {
      await deleteInvite(inv.id);
      invites = invites.filter((i) => i.id !== inv.id);
    } catch {
      msg = 'Não foi possível apagar o convite.';
    }
  }

  /* ---- backup: baixar (com as imagens) e importar com merge ---- */
  let withImages = $state(true);
  let busy = $state(false);
  let plan = $state<Plan | null>(null);

  async function download() {
    busy = true;
    msg = 'Gerando o backup…';
    try {
      const r = await buildBackupZip(withImages, (done, total) => (msg = `Gerando o backup… arquivo ${Math.min(done + 1, total)} de ${total}`));
      msg = 'Salvando…';
      const where = await saveFile(r.blob, `mesa-de-estudos-${new Date().toISOString().slice(0, 10)}.zip`);
      if (where === null) {
        msg = 'Backup cancelado.';
        busy = false;
        return;
      }
      const n = (k: number, um: string, varios: string) => `${k} ${k === 1 ? um : varios}`;
      msg =
        `Backup gerado (${fmtBytes(r.blob.size)})${withImages ? ` com ${n(r.images, 'imagem', 'imagens')} e ${n(r.docs, 'PDF', 'PDFs')}` : ', sem as imagens e os PDFs'}${where ? ` em ${where}` : ''}.` +
        (r.missing ? ` ${n(r.missing, 'arquivo não estava disponível', 'arquivos não estavam disponíveis')} agora (sem rede, ou o Google Drive desconectado) e ${r.missing > 1 ? 'ficaram' : 'ficou'} de fora.` : '');
    } catch (e) {
      msg = `Não foi possível gerar o backup${e instanceof Error && e.message ? `: ${e.message}` : '.'}`;
    }
    busy = false;
  }

  async function importFile() {
    const f = fileInput?.files?.[0];
    if (fileInput) fileInput.value = '';
    if (!f) return;
    try {
      msg = 'Lendo o backup…';
      const p = planImport(await readBackupFile(f));
      if (p.conflicts.length) {
        plan = p;
        msg = '';
      } else await finish(p);
    } catch (e) {
      msg = e instanceof Error ? e.message : 'Não foi possível ler o arquivo.';
    }
  }

  async function finish(p: Plan) {
    busy = true;
    msg = 'Importando…';
    const s = await applyImport(p);
    plan = null;
    busy = false;
    const n = (k: number, um: string, varios: string) => `${k} ${k === 1 ? um : varios}`;
    const parts = [
      n(s.added, 'widget novo', 'widgets novos'),
      s.replaced ? n(s.replaced, 'substituído pelo importado', 'substituídos pelo importado') : '',
      s.both ? n(s.both, 'importado ao lado do atual', 'importados ao lado dos atuais') : '',
      s.kept ? n(s.kept, 'mantido como estava', 'mantidos como estavam') : '',
      s.same ? n(s.same, 'já estava igual', 'já estavam iguais') : '',
      s.desks ? n(s.desks, 'mesa nova', 'mesas novas') : '',
      s.images ? n(s.images, 'imagem', 'imagens') : '',
      s.docs ? n(s.docs, 'PDF', 'PDFs') : '',
      s.ideas ? n(s.ideas, 'ideia', 'ideias') : '',
      s.mapItems ? n(s.mapItems, 'item do mapa global', 'itens do mapa global') : '',
      s.refs ? n(s.refs, 'referência', 'referências') : '',
      s.themes ? n(s.themes, 'tema próprio', 'temas próprios') : ''
    ].filter(Boolean);
    msg = `Importação concluída: ${parts.join(', ')}. Nada que já existia foi apagado.`;
    onimported?.();
  }

  async function saveServer() {
    msg = 'Verificando…';
    await setServerUrl(url);
    msg = !url.trim() ? 'Sem servidor: a mesa fica neste dispositivo.' : session.serverOk ? 'Servidor encontrado.' : 'Não foi possível falar com este endereço. A mesa segue neste dispositivo.';
    if (session.serverOk) which = '';
  }
</script>

<dialog bind:this={dlg} onclose={() => (which = '')}>
  {#if which === 'backup'}
    {#if !plan}<h2>Backup da mesa</h2>{/if}
    {#if plan}
      <MergeReview {plan} onapply={() => plan && finish(plan)} oncancel={() => { plan = null; msg = 'Importação cancelada: nada mudou.'; }} />
    {:else}
      <p>O arquivo (.zip) leva todas as suas mesas ({desks.list.length}), todos os widgets, abertos e salvos ({Object.keys(desk.widgets).length}), a Gaveta de ideias, o mapa global, a Bibliografia com as anotações e, se marcado, as imagens e os PDFs (das referências e dos widgets PDF, inclusive os do Google Drive). Serve para levar a mesa inteira a outro computador, com ou sem conta.</p>
      <p>Importar não apaga nada: entra o que não existe, o que já está igual é ignorado, e os conflitos (o mesmo widget em outra versão, ou outro com o mesmo tipo e título) abrem uma revisão lado a lado.</p>
      <label class="row" for="bk-img"><input id="bk-img" type="checkbox" bind:checked={withImages} /> Incluir as imagens e os PDFs (o arquivo fica maior)</label>
      <div class="row">
        <button class="btn pri" type="button" disabled={busy} onclick={download}>Baixar backup</button>
        <label class="btn" for="bk-file">Importar de um arquivo…</label>
        <input id="bk-file" type="file" accept=".zip,.json,application/zip,application/json" bind:this={fileInput} onchange={importFile} hidden />
      </div>
    {/if}
  {:else if which === 'users'}
    <h2>Administração</h2>
    <div class="adm">
      {#if settings}
        <h3>Opções do servidor</h3>
        <form onsubmit={applySettings}>
          <div class="grid form" style="padding:0">
            <label for="ad-signup">Cadastro
              <select id="ad-signup" bind:value={settings.signup}>
                <option value="open">Aberto</option>
                <option value="invite">Só com convite</option>
                <option value="closed">Fechado</option>
              </select>
            </label>
            <label for="ad-maxw">Widgets por conta<input class="inp" id="ad-maxw" type="number" min="1" max="5000" bind:value={settings.maxWidgets} /></label>
            <label for="ad-maxd">Dados por conta (MB)<input class="inp" id="ad-maxd" type="number" min="1" max="2000" bind:value={settings.maxDataMB} /></label>
            <label for="ad-maxpdf" title="Vale para PDFs guardados no servidor. PDFs no Google Drive não ocupam o servidor.">PDF no servidor, por arquivo (MB)<input class="inp" id="ad-maxpdf" type="number" min="1" max="200" bind:value={settings.maxPdfMB} /></label>
          </div>
          <label class="chk form" for="ad-ver" style="padding:8px 0;display:flex;flex-direction:row;gap:6px;align-items:center;font-size:13px;color:var(--ink)">
            <input id="ad-ver" type="checkbox" bind:checked={settings.requireVerified} /> Exigir e-mail confirmado para gravar (requer envio de e-mails configurado no painel do PocketBase)
          </label>
          <h3>Google Drive</h3>
          <p class="muted" style="font-size:12px;margin:0 0 6px">Credenciais do projeto no Google Cloud, informadas uma vez. Não são de nenhum usuário: cada pessoa conecta a própria conta Google no menu da conta, e a autorização fica só no dispositivo dela.</p>
          <div class="grid form" style="padding:0">
            <label for="ad-gweb">ID de cliente (Aplicativo da Web)<input class="inp" id="ad-gweb" type="text" autocomplete="off" spellcheck="false" placeholder="…apps.googleusercontent.com" bind:value={settings.googleWebClientId} /></label>
            <label for="ad-gdesk">ID de cliente (App para computador)<input class="inp" id="ad-gdesk" type="text" autocomplete="off" spellcheck="false" placeholder="…apps.googleusercontent.com" bind:value={settings.googleDesktopClientId} /></label>
            <label for="ad-gsec">Chave secreta do cliente (App para computador)<input class="inp" id="ad-gsec" type="text" autocomplete="off" spellcheck="false" placeholder="GOCSPX-…" bind:value={settings.googleDesktopSecret} /></label>
            <label for="ad-gkey">Chave de API (seletor do Drive)<input class="inp" id="ad-gkey" type="text" autocomplete="off" spellcheck="false" placeholder="AIza…" bind:value={settings.googleApiKey} /></label>
            <label for="ad-gapp">Número do projeto<input class="inp" id="ad-gapp" type="text" inputmode="numeric" autocomplete="off" placeholder="123456789012" bind:value={settings.googleAppId} /></label>
          </div>
          <h3>Leitura em voz alta</h3>
          <p class="muted" style="font-size:12px;margin:0 0 6px">A voz neural (Phonon 40M, português e inglês) roda no dispositivo de cada pessoa, que copia os arquivos (~160 MB) uma vez. O jeito mais simples é o próprio servidor entregá-los: rode <code>scripts/baixar-voz.sh server/voz</code> (pede uma conta no Hugging Face; licença CC BY-NC 4.0, uso não comercial). Um espelho próprio, com CORS liberado, também serve: informe o endereço da pasta que contém <code>phonon/</code>.</p>
          <div class="grid form" style="padding:0">
            <label for="ad-tts">Espelho do modelo de voz (opcional)<input class="inp" id="ad-tts" type="url" autocomplete="off" spellcheck="false" placeholder="https://…/pasta-com-phonon/" bind:value={settings.ttsModelUrl} /></label>
          </div>
          <label class="chk form" for="ad-com" style="padding:8px 0;display:flex;flex-direction:row;gap:6px;align-items:center;font-size:13px;color:var(--ink)">
            <input id="ad-com" type="checkbox" bind:checked={settings.commercial} /> Servidor de uso comercial (desliga a voz neural Phonon, de licença não comercial, e a leitura usa só as vozes locais do sistema)
          </label>
          <button class="btn pri" type="submit">Salvar opções</button>
        </form>

        <h3>Convites</h3>
        <div class="row">
          <input class="inp" type="text" placeholder="Para quem é (opcional)" aria-label="Anotação do convite" maxlength="120" style="flex:1;min-width:0" bind:value={inviteNote} />
          <button class="btn" type="button" onclick={newInvite}>Gerar convite</button>
        </div>
        <ul class="users" style="margin-top:6px;max-height:22vh">
          {#each invites as inv (inv.id)}
            <li>
              <span class="em"><code>{inv.code}</code><small>{inv.note || 'sem anotação'} · {inv.usedBy ? 'usado' : `vale até ${inv.expires.slice(0, 10)}`}</small></span>
              <button class="btn danger" type="button" onclick={() => dropInvite(inv)}>Apagar</button>
            </li>
          {:else}
            <li><span class="em"><small>Nenhum convite gerado.</small></span></li>
          {/each}
        </ul>
      {/if}
      <h3>Usuários e papéis</h3>
    </div>
    <p>O papel vale a partir do próximo acesso da pessoa.</p>
    <ul class="users">
      {#each accounts as a (a.id)}
        <li>
          <span class="em">{a.name || a.email}<small>{a.email}</small></span>
          <select class="btn" aria-label="Papel de {a.email}" value={a.role} disabled={a.id === session.user?.id} onchange={(e) => changeRole(a, e.currentTarget.value as Role)}>
            {#each ROLES as r}<option value={r}>{ROLE_LABEL[r]}</option>{/each}
          </select>
        </li>
      {/each}
    </ul>
    <details style="margin-top:10px"><summary style="cursor:pointer;font-size:13px">O que cada papel pode</summary>
      <ul style="font-size:13px;padding-left:18px">{#each ROLES as r}<li><b>{ROLE_LABEL[r]}:</b> {ROLE_HELP[r]}</li>{/each}</ul>
    </details>
  {:else if which === 'server'}
    <h2>Servidor</h2>
    <p>Endereço do servidor da Mesa de Estudos. Deixe vazio para usar a mesa só neste dispositivo.</p>
    <form class="form" style="padding:0" onsubmit={(e) => { e.preventDefault(); void saveServer(); }}>
      <label for="sv-url">Endereço<input class="inp" id="sv-url" type="url" placeholder="https://mesa.exemplo.org" bind:value={url} /></label>
      <div class="row"><button class="btn pri" type="submit">Salvar</button></div>
    </form>
  {/if}
  <p role="status" style="margin:10px 0 0;min-height:1.4em;color:var(--ink)">{msg}</p>
  <div class="row" style="justify-content:flex-end"><button class="btn" type="button" onclick={() => (which = '')}>Fechar</button></div>
</dialog>
