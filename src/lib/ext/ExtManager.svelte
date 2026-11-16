<script lang="ts">
  import { session } from '../core/session.svelte';
  import { ROLE_LABEL } from '../core/types';
  import { ask } from '../ui/dialogs.svelte';
  import { LIMITS } from './sandbox';
  import {
    decide, exts, installFile, installFromCatalog, isQuarantined, isStaff, loadAudit, loadCatalog, loadQueue,
    online, removeExt, revive, shareExt, staffWithdraw, unshareExt, type AuditRow, type ExtInfo, type License
  } from './exts.svelte';

  let { open = $bindable() }: { open: boolean } = $props();

  type Tab = 'mine' | 'cat' | 'rev' | 'audit';
  let dlg: HTMLDialogElement;
  let tab = $state<Tab>('mine');
  let note = $state('');
  let needReload = $state(false);
  let busy = $state(false);
  let catalog = $state<ExtInfo[]>([]);
  let queue = $state<ExtInfo[]>([]);
  let audit = $state<AuditRow[]>([]);
  let history = $state<Record<string, AuditRow[]>>({});
  let file = $state<FileList | null>(null);
  let lic = $state<FileList | null>(null);
  let share = $state(false);
  let lateFor: ExtInfo | null = null;
  let lateInput: HTMLInputElement;

  const admin = $derived(session.user?.role === 'admin');
  const tabs = $derived(
    ([['mine', 'Minhas extensões'], ['cat', 'Catálogo do servidor']] as [Tab, string][])
      .concat(isStaff() ? [['rev', 'Avaliação']] : [])
      .concat(admin ? [['audit', 'Auditoria']] : [])
  );

  const EVENTS: Record<string, (d: any) => string> = {
    upload: (d) => 'Enviou a extensão' + (d?.share ? ' já pedindo o compartilhamento' : ' sem compartilhar'),
    share_later: () => 'Pediu o compartilhamento depois do envio',
    reshare: () => 'Voltou a compartilhar',
    withdraw: () => 'Retirou do catálogo',
    cancel_share: () => 'Cancelou o pedido de compartilhamento',
    removed: () => 'Removeu a extensão',
    forced_close: () => 'Widget fechado à força: a extensão parou de responder',
    approved: () => 'Aprovada para uso próprio',
    approved_public: () => 'Aprovada e publicada no catálogo',
    rejected: () => 'Recusada',
    admin_withdraw: () => 'Retirada do catálogo pela avaliação'
  };
  const when = (t: string) => {
    const d = new Date(t.replace(' ', 'T'));
    return isNaN(+d) ? '' : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  };

  function label(e: ExtInfo): [string, string] {
    if (isQuarantined(e.id)) return ['no', 'Em quarentena · travou a mesa'];
    if (e.origin === 'catalog') return ['ok', 'Instalada do catálogo'];
    if (e.status === 'local') return ['wait', 'Só neste dispositivo · uso limitado'];
    if (e.status === 'pending') return ['wait', 'Em avaliação · uso limitado'];
    if (e.status === 'rejected') return ['no', 'Recusada · bloqueada'];
    if (e.listed) return ['ok', 'Aprovada · no catálogo'];
    if (e.withdrawn) return ['ok', 'Aprovada · retirada do catálogo em ' + when(e.withdrawn)];
    return ['ok', 'Aprovada · uso próprio'];
  }

  $effect(() => {
    if (open && !dlg.open) {
      note = '';
      tab = 'mine';
      dlg.showModal();
    }
    if (!open && dlg.open) dlg.close();
  });

  async function go(t: Tab) {
    tab = t;
    note = '';
    try {
      if (t === 'cat') catalog = await loadCatalog();
      if (t === 'rev') queue = await loadQueue();
      if (t === 'audit') audit = await loadAudit();
    } catch {
      note = 'Não foi possível ler os dados do servidor agora.';
    }
  }

  async function run(fn: () => Promise<string | void>) {
    busy = true;
    try {
      note = (await fn()) || '';
    } catch (e: any) {
      note = e?.message || 'A operação falhou.';
    }
    busy = false;
  }

  async function readLicense(f: File): Promise<License> {
    if (f.size > LIMITS.license) throw new Error(`O arquivo de licença passa de ${LIMITS.license / 1000} KB.`);
    const text = await f.text();
    if (!text.trim()) throw new Error('O arquivo de licença está vazio.');
    return { name: f.name.slice(0, 80), text };
  }

  function install(ev: SubmitEvent) {
    ev.preventDefault();
    const f = file?.[0];
    if (!f) return;
    void run(async () => {
      const license = lic?.[0] ? await readLicense(lic[0]) : null;
      const { info, tested } = await installFile(await f.text(), license, share);
      needReload = true;
      const warn = info.warnings.length ? ' Avisos da verificação do código: ' + info.warnings.join(' ') : '';
      return `“${info.name}” passou ${tested ? 'na verificação e no teste de carga' : 'na verificação do código'} e foi instalada${info.status === 'pending' ? '; segue para avaliação' : ' só neste dispositivo'}.${warn}`;
    });
  }

  async function remove(e: ExtInfo) {
    const r = await ask(`Remover “${e.name}”?`,
      'A extensão sai da sua mesa. Os widgets criados com ela ficam guardados, mas não abrem até ela ser instalada de novo.' + (e.listed ? ' Ela também sai do catálogo; quem já instalou continua com a própria cópia.' : ''),
      [['y', 'Remover', 'danger'], ['', 'Cancelar']]);
    if (r === 'y') void run(async () => { await removeExt(e); return `“${e.name}” removida.`; });
  }

  async function shareLater(e: ExtInfo) {
    if (!e.licenseText) {
      const r = await ask('Falta o arquivo de licença',
        'Sem licença o compartilhamento fica bloqueado e a extensão segue só para uso próprio. Envie o arquivo de licença para pedir o compartilhamento.',
        [['y', 'Escolher arquivo de licença', 'pri'], ['', 'Cancelar']]);
      if (r === 'y') { lateFor = e; lateInput.value = ''; lateInput.click(); }
      return;
    }
    const r = await ask(`Compartilhar “${e.name}”?`,
      `Com a licença “${e.licenseName}”, a extensão ${e.withdrawn ? 'volta ao catálogo para todos os usuários.' : 'entra no catálogo para todos os usuários depois que o avaliador aprovar.'}`,
      [['y', e.withdrawn ? 'Voltar a compartilhar' : 'Pedir compartilhamento', 'pri'], ['', 'Cancelar']]);
    if (r === 'y') void run(async () => ((await shareExt(e)) ? 'A extensão voltou ao catálogo.' : 'Pedido de compartilhamento enviado ao avaliador.'));
  }

  function lateLicense() {
    const f = lateInput.files?.[0];
    const e = lateFor;
    if (!f || !e) return;
    void run(async () => { await shareExt(e, await readLicense(f)); return 'Licença anexada e pedido de compartilhamento enviado ao avaliador.'; });
  }

  async function unshare(e: ExtInfo) {
    const r = e.listed
      ? await ask(`Retirar “${e.name}” do catálogo?`,
          'Ela some do catálogo agora e ninguém mais poderá instalá-la. Atenção: a extensão continua disponível e ativa para os usuários que a instalaram antes desta data. Você pode voltar a compartilhar depois.',
          [['y', 'Retirar do catálogo', 'danger'], ['', 'Voltar']])
      : await ask(`Cancelar o pedido de “${e.name}”?`, 'O avaliador deixa de ver o pedido de compartilhamento. A extensão continua instalada para você.',
          [['y', 'Cancelar pedido', 'danger'], ['', 'Voltar']]);
    if (r === 'y') void run(async () => ((await unshareExt(e)) ? `Retirada do catálogo em ${when(e.withdrawn)}. Quem instalou antes continua com a extensão ativa.` : 'Pedido de compartilhamento cancelado.'));
  }

  async function showHistory(e: ExtInfo) {
    try {
      history[e.id] = await loadAudit(e.id);
    } catch {
      history[e.id] = [];
    }
  }
</script>

{#snippet license(e: ExtInfo)}
  {#if e.licenseText}
    <details><summary>Licença: {e.licenseName}</summary><pre>{e.licenseText}</pre></details>
  {:else}
    <span class="sub">Sem arquivo de licença: compartilhamento bloqueado, uso apenas próprio.</span>
  {/if}
{/snippet}

{#snippet events(rows: AuditRow[], names: boolean)}
  <ul class="x-log">
    {#each rows as r (r.id)}
      <li><span class="sub">{when(r.created)}</span> {(EVENTS[r.event] ?? (() => r.event))(r.detail)}{#if names && r.actorName} <span class="sub">· {r.actorName}</span>{/if}</li>
    {:else}
      <li class="sub">Nenhum evento registrado.</li>
    {/each}
  </ul>
{/snippet}

<dialog class="wide" bind:this={dlg} onclose={() => (open = false)}>
  <div class="row"><h2 style="flex:1">Extensões</h2><button class="btn" type="button" onclick={() => (open = false)}>Fechar</button></div>
  <div class="xrole sub">
    {#if session.user}Seu papel: <b>{ROLE_LABEL[session.user.role]}</b>{:else}Sem conta: as extensões ficam só neste dispositivo, em uso limitado.{/if}
  </div>
  <div class="seg" role="tablist" style="margin:8px 0">
    {#each tabs as [k, l]}
      <button type="button" role="tab" aria-selected={tab === k} onclick={() => go(k)}>{l}</button>
    {/each}
  </div>

  <div class="xbody">
    {#if tab === 'mine'}
      <h3>Instalar do seu computador</h3>
      <p>A extensão roda isolada, sem rede e sem acesso aos seus outros widgets. No envio ela passa por uma verificação do código e por um teste de carga; se travar, é recusada. Até o avaliador aprovar, o uso é limitado: até {LIMITS.openLimited} widgets abertos e {LIMITS.dataLimited / 1000} KB de dados por widget. O avaliador lê o código enviado.</p>
      <form class="form" style="padding:0" onsubmit={install}>
        <label for="x-file">Arquivo da extensão (.js, até {LIMITS.code / 1000} KB)<input id="x-file" type="file" accept=".js,text/javascript,application/javascript" required bind:files={file} /></label>
        <label for="x-lic">Arquivo de licença (obrigatório para compartilhar)<input id="x-lic" type="file" accept=".txt,.md,text/plain" bind:files={lic} onchange={() => { if (!lic?.length) share = false; }} /></label>
        <label class="chk" for="x-share"><input id="x-share" type="checkbox" bind:checked={share} disabled={!lic?.length || !online()} /> Permitir que todos os usuários instalem depois da aprovação</label>
        <div class="row"><button class="btn pri" type="submit" disabled={busy}>{busy ? 'Verificando…' : 'Instalar'}</button></div>
      </form>

      <h3>Instaladas</h3>
      <ul class="x-list">
        {#each exts.list as e (e.id)}
          {@const [kind, text] = label(e)}
          <li>
            <div class="row">
              <span class="nm">{e.name}</span><span class="sub">v{e.version}</span><span class="chip {kind}">{text}</span><span class="sp"></span>
              {#if isQuarantined(e.id)}
                <button class="btn" type="button" onclick={() => { revive(e.id); needReload = true; note = `“${e.name}” saiu da quarentena.`; }}>Reativar</button>
              {/if}
              {#if e.origin === 'own' && e.status !== 'rejected'}
                {#if e.share && !e.withdrawn}
                  <button class="btn" type="button" disabled={busy} onclick={() => unshare(e)}>{e.listed ? 'Retirar do catálogo' : 'Cancelar pedido de compartilhamento'}</button>
                {:else}
                  <button class="btn" type="button" disabled={busy} onclick={() => shareLater(e)}>{e.withdrawn ? 'Voltar a compartilhar' : 'Compartilhar…'}</button>
                {/if}
              {/if}
              <button class="btn danger" type="button" disabled={busy} onclick={() => remove(e)}>Remover</button>
            </div>
            {#if e.description}<span class="sub">{e.description}</span>{/if}
            {#if e.origin === 'own' && e.share && !e.listed && !e.withdrawn}<span class="sub">Compartilhamento pedido; aguarda o avaliador.</span>{/if}
            {#if e.warnings.length}<span class="sub" style="color:var(--warn)">Avisos da verificação do código: {e.warnings.join(' ')}</span>{/if}
            {@render license(e)}
            {#if e.origin === 'own'}
              <details ontoggle={(ev) => { if ((ev.currentTarget as HTMLDetailsElement).open) void showHistory(e); }}>
                <summary>Histórico</summary>
                {@render events(history[e.id] ?? [], false)}
              </details>
            {/if}
          </li>
        {:else}
          <li class="sub">Nenhuma extensão instalada.</li>
        {/each}
      </ul>
    {:else if tab === 'cat'}
      {#if !online()}<p>O catálogo precisa de uma conta com permissão de gravação no servidor.</p>{/if}
      <h3>Aprovadas e compartilhadas</h3>
      <ul class="x-list">
        {#each catalog as c (c.id)}
          <li>
            <div class="row">
              <span class="nm">{c.name}</span><span class="sub">v{c.version}</span><span class="sp"></span>
              {#if exts.list.some((e) => e.id === c.id)}
                <span class="chip ok">Instalada</span>
              {:else}
                <button class="btn pri" type="button" disabled={busy || !online()} onclick={() => run(async () => { const i = await installFromCatalog(c.id); needReload = true; return `“${i.name}” instalada do catálogo.`; })}>Instalar</button>
              {/if}
              {#if isStaff() && c.owner !== session.user?.id}
                <button class="btn danger" type="button" disabled={busy} onclick={() => run(async () => { await staffWithdraw(c.id); catalog = await loadCatalog(); return 'Extensão retirada do catálogo. Quem já instalou continua com a cópia.'; })}>Retirar do catálogo</button>
              {/if}
            </div>
            {#if c.description}<span class="sub">{c.description}</span>{/if}
            {@render license(c)}
          </li>
        {:else}
          <li class="sub">Nenhuma extensão compartilhada no momento.</li>
        {/each}
      </ul>
    {:else if tab === 'rev'}
      <h3>Aguardando decisão ({queue.length})</h3>
      <ul class="x-list">
        {#each queue as q (q.id)}
          {@const reshare = q.status === 'approved'}
          <li>
            <div class="row">
              <span class="nm">{q.name}</span><span class="sub">v{q.version} · {Math.ceil(q.code.length / 1000)} KB · enviada por {q.owner}</span><span class="sp"></span>
              <button class="btn pri" type="button" disabled={busy} onclick={() => run(async () => { await decide(q.id, true); queue = await loadQueue(); return 'Extensão aprovada. O dono passa a usá-la sem os limites ao recarregar a página.'; })}>{reshare ? 'Publicar no catálogo' : 'Aprovar'}</button>
              {#if !reshare}
                <button class="btn danger" type="button" disabled={busy} onclick={() => run(async () => { await decide(q.id, false); queue = await loadQueue(); return 'Extensão recusada. Ela fica bloqueada para o dono.'; })}>Recusar</button>
              {/if}
            </div>
            <span class="sub">{reshare ? 'Já aprovada para uso próprio; o dono agora pede o compartilhamento.' : q.share && q.licenseText ? 'O dono permite compartilhar: se aprovada, entra no catálogo para todos.' : 'Sem compartilhamento: se aprovada, libera o uso completo só para o dono.'}</span>
            {#if q.description}<span class="sub">{q.description}</span>{/if}
            {#if q.warnings.length}<span class="sub" style="color:var(--warn)">Avisos da verificação do código: {q.warnings.join(' ')}</span>{/if}
            {@render license(q)}
            <details><summary>Código</summary><pre>{q.code}</pre></details>
          </li>
        {:else}
          <li class="sub">Nada aguardando avaliação.</li>
        {/each}
      </ul>
    {:else}
      <h3>Histórico de todas as extensões ({audit.length} eventos)</h3>
      <p>Quem enviou, quando, se compartilhou no envio ou depois, e quando retirou.</p>
      <ul class="x-list">
        {#each [...new Set(audit.map((a) => a.ext))] as id (id)}
          {@const rows = audit.filter((a) => a.ext === id)}
          <li><span class="nm">{rows[0].extName || 'Sem nome'}</span>{@render events(rows, true)}</li>
        {:else}
          <li class="sub">Nenhum envio registrado.</li>
        {/each}
      </ul>
    {/if}
  </div>

  <p role="status" style="margin:10px 0 0;min-height:1.4em;color:var(--ink)">
    {note}
    {#if needReload} Recarregue a página para aplicar. <button class="btn" type="button" onclick={() => location.reload()}>Recarregar agora</button>{/if}
  </p>
  <input type="file" accept=".txt,.md,text/plain" hidden aria-label="Arquivo de licença" bind:this={lateInput} onchange={lateLicense} />
</dialog>
