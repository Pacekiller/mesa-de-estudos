<script lang="ts">
  import { desk, exportAll, replaceAll } from '../core/desk.svelte';
  import {
    createInvite, deleteInvite, listAccounts, listInvites, loadSettings, saveSettings, session, setRole, setServerUrl,
    type Account, type Invite, type ServerSettings
  } from '../core/session.svelte';
  import { MAIN_DESK, ROLE_HELP, ROLE_LABEL, type DeskRec, type Role, type WidgetRec } from '../core/types';
  import { uid } from '../core/util';
  import { normalize } from '../core/backend';
  import { desks, NAME_MAX, switchDesk } from '../core/desks.svelte';
  import { exportAccount, importAccount } from '../core/account.svelte';

  let { which = $bindable() }: { which: '' | 'backup' | 'users' | 'server' } = $props();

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

  function download() {
    const text = JSON.stringify({ app: 'mesa-de-estudos', v: 3, desks: desks.snapshot(), widgets: exportAll(), ...exportAccount() }, null, 1);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = `mesa-de-estudos-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    msg = 'Backup gerado.';
  }

  async function importFile() {
    const f = fileInput?.files?.[0];
    if (!f) return;
    let parsed: any;
    try {
      parsed = JSON.parse(await f.text());
    } catch {
      msg = 'Este arquivo não é um backup válido (JSON malformado).';
      return;
    }
    const raw = Array.isArray(parsed?.widgets) ? parsed.widgets : Object.values(parsed?.widgets ?? {});
    const list: WidgetRec[] = [];
    let z = 0;
    const okKey = (k: unknown) => typeof k === 'string' && /^[a-z0-9]{6,40}$/.test(k);
    // Mesas (backups a partir da fase 4). Backups antigos: tudo vai para a mesa principal.
    const deskRows: DeskRec[] = [];
    for (const d of Array.isArray(parsed?.desks) ? parsed.desks : []) {
      if (!d || !okKey(d.id) || deskRows.some((x) => x.id === d.id)) continue;
      deskRows.push({ id: d.id, name: String(d.name || 'Mesa').slice(0, NAME_MAX), order: +d.order || 0, updatedAt: Date.now() });
    }
    if (!deskRows.some((d) => d.id === MAIN_DESK)) deskRows.unshift({ id: MAIN_DESK, name: 'Principal', order: 0, updatedAt: Date.now() });
    for (const w of raw as any[]) {
      if (!w || typeof w.type !== 'string' || typeof w.data !== 'object' || !w.data) continue;
      const deskKey = okKey(w.desk) && deskRows.some((d) => d.id === w.desk) ? w.desk : MAIN_DESK;
      list.push(normalize({
        id: typeof w.id === 'string' && /^[a-z0-9]{6,40}$/.test(w.id) ? w.id : uid(),
        type: w.type,
        title: String(w.title || w.type).slice(0, 200),
        x: Math.max(0, +w.x || 0),
        y: Math.max(0, +w.y || 0),
        w: Math.max(120, +w.w || 300),
        h: Math.max(100, +w.h || 240),
        z: +w.z || ++z,
        closed: !!w.closed,
        kept: w.kept ?? !!w.closed,
        data: w.data,
        updatedAt: Date.now(),
        desk: deskKey,
        permanent: !!w.permanent,
        hiddenIn: Array.isArray(w.hiddenIn) ? w.hiddenIn.filter(okKey) : [],
        places: w.places && typeof w.places === 'object' ? w.places : {},
        mentions: Array.isArray(w.mentions) ? w.mentions.filter(okKey) : [],
        gone: !!w.gone,
        heir: okKey(w.heir) ? w.heir : ''
      }));
    }
    if (!list.length) {
      msg = 'Este arquivo não contém widgets. Use um backup gerado por esta aplicação.';
      return;
    }
    switchDesk(MAIN_DESK);
    desks.replaceAll(deskRows);
    replaceAll(list);
    importAccount(parsed);
    msg = `${list.length} widgets em ${deskRows.length} mesa${deskRows.length > 1 ? 's' : ''} importados. As mesas anteriores foram substituídas.`;
    if (fileInput) fileInput.value = '';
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
    <h2>Backup da mesa</h2>
    <p>O arquivo contém todas as suas mesas ({desks.list.length}) e todos os widgets, abertos e salvos ({Object.keys(desk.widgets).length} no total). Importar um backup substitui as mesas atuais.</p>
    <div class="row">
      <button class="btn pri" type="button" onclick={download}>Baixar backup</button>
      <label class="btn" for="bk-file">Importar de um arquivo…</label>
      <input id="bk-file" type="file" accept=".json,application/json" bind:this={fileInput} onchange={importFile} hidden />
    </div>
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
          </div>
          <label class="chk form" for="ad-ver" style="padding:8px 0;display:flex;flex-direction:row;gap:6px;align-items:center;font-size:13px;color:var(--ink)">
            <input id="ad-ver" type="checkbox" bind:checked={settings.requireVerified} /> Exigir e-mail confirmado para gravar (requer envio de e-mails configurado no painel do PocketBase)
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
