<script lang="ts">
  import { desk, exportAll, replaceAll } from '../core/desk.svelte';
  import { listAccounts, session, setRole, setServerUrl, type Account } from '../core/session.svelte';
  import { ROLE_HELP, ROLE_LABEL, type Role, type WidgetRec } from '../core/types';
  import { uid } from '../core/util';

  let { which = $bindable() }: { which: '' | 'backup' | 'users' | 'server' } = $props();

  let dlg: HTMLDialogElement;
  let msg = $state('');
  let accounts = $state<Account[]>([]);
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

  function download() {
    const text = JSON.stringify({ app: 'mesa-de-estudos', v: 1, widgets: exportAll() }, null, 1);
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
    for (const w of raw as any[]) {
      if (!w || typeof w.type !== 'string' || typeof w.data !== 'object' || !w.data) continue;
      list.push({
        id: /^[a-z0-9]{15}$/.test(w.id) ? w.id : uid(),
        type: w.type,
        title: String(w.title || w.type).slice(0, 200),
        x: Math.max(0, +w.x || 0),
        y: Math.max(0, +w.y || 0),
        w: Math.max(120, +w.w || 300),
        h: Math.max(100, +w.h || 240),
        z: +w.z || ++z,
        closed: !!w.closed,
        data: w.data,
        updatedAt: Date.now()
      });
    }
    if (!list.length) {
      msg = 'Este arquivo não contém widgets. Use um backup gerado por esta aplicação.';
      return;
    }
    replaceAll(list);
    msg = `${list.length} widgets importados. A mesa anterior foi substituída.`;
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
    <p>O arquivo contém todos os seus widgets, abertos e salvos ({Object.keys(desk.widgets).length} no total). Importar um backup substitui a mesa atual.</p>
    <div class="row">
      <button class="btn pri" type="button" onclick={download}>Baixar backup</button>
      <label class="btn" for="bk-file">Importar de um arquivo…</label>
      <input id="bk-file" type="file" accept=".json,application/json" bind:this={fileInput} onchange={importFile} hidden />
    </div>
  {:else if which === 'users'}
    <h2>Usuários e papéis</h2>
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
