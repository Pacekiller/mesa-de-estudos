<script lang="ts">
  import { onMount } from 'svelte';
  import { LocalBackend, PocketBackend } from './lib/core/backend';
  import { desk, flushNow, initDesk, markDirty, touchAll } from './lib/core/desk.svelte';
  import { ServerSync } from './lib/core/sync';
  import { seedWidgets } from './lib/core/seed';
  import { boot, canStore, client, refreshAccount, resendVerification, session } from './lib/core/session.svelte';
  import Login from './lib/auth/Login.svelte';
  import Dialogs from './lib/auth/Dialogs.svelte';
  import Desk from './lib/desk/Desk.svelte';
  import TopBar from './lib/desk/TopBar.svelte';
  import AskHost from './lib/ui/AskHost.svelte';
  import { toast } from './lib/ui/dialogs.svelte';
  import { uid } from './lib/core/util';
  import ExtManager from './lib/ext/ExtManager.svelte';
  import { loadExts, recoverFromCrash } from './lib/ext/exts.svelte';
  import { Probe } from './lib/ext/sandbox';
  import { ask } from './lib/ui/dialogs.svelte';
  import { adoptAccountLook, applyLook } from './lib/core/appearance.svelte';
  import { adoptAccountKeys } from './lib/core/shortcuts.svelte';
  import { adoptLocalFiles, cleanupLocal, setFileScope } from './lib/core/files.svelte';
  import StorageBar from './lib/desk/StorageBar.svelte';
  import MentionPicker from './lib/desk/MentionPicker.svelte';
  import { desks, onDeskSwitch, openDesks } from './lib/core/desks.svelte';
  import { adoptLocalAccount, flushAccount, openAccount } from './lib/core/account.svelte';
  import { mapView } from './lib/desk/mapview.svelte';
  import GlobalMap from './lib/desk/GlobalMap.svelte';
  import SharedDesk from './lib/desk/SharedDesk.svelte';
  import SocialDialogs from './lib/desk/SocialDialogs.svelte';
  import { closeShared, dropShare, shared, socialUi, startSocial, stopSocial } from './lib/core/social.svelte';
  import { localStore } from './lib/core/localstore';
  import type { DeskRec } from './lib/core/types';

  let scroller = $state<HTMLElement>();
  let dialog = $state<'' | 'backup' | 'users' | 'server'>('');
  let extsOpen = $state(false);

  onMount(() => {
    applyLook();
    void boot();
    const leave = () => {
      Probe.live(false);
      flushNow();
      desks.flushNow();
      flushAccount();
    };
    onDeskSwitch((key) => void sync?.switchDesk(key));
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  });

  // Abre a mesa certa sempre que a sessão muda (sem conta, conta comum, leitor).
  let opened = '';
  $effect(() => {
    const mode = session.mode;
    const user = session.user;
    const key = mode === 'server' && user ? `server:${user.id}:${user.role}:${canStore()}` : mode;
    if (key === opened || (mode !== 'local' && mode !== 'server')) return;
    opened = key;
    if (mode === 'server' && user) {
      adoptAccountLook();
      adoptAccountKeys();
    }
    void loadExts()
      .then(() => openDesk(mode, user))
      .then(() => {
        // Imagens que nenhum widget cita há mais de 7 dias saem do dispositivo.
        setTimeout(() => void cleanupLocal(), 5000);
        const note = recoverFromCrash();
        if (note) void ask('Widgets fechados por segurança', note, [['', 'Entendi', 'pri']]);
      });
  });

  let sync: ServerSync | null = null;

  async function openDesk(mode: 'local' | 'server', user: typeof session.user) {
    sync?.close();
    sync = null;
    const local = new LocalBackend();
    const pb = client();
    // Amigos e mesas compartilhadas: com conta e servidor no ar (mesmo para contas de leitura).
    if (mode === 'server' && user && pb && !session.offline) void startSocial(pb);
    else stopSocial();
    const openLocal = async () => {
      await setFileScope('local');
      await openDesks(null, null);
      await openAccount(null, null);
      const first = await LocalBackend.isFirstRun();
      await initDesk(local);
      if (first) {
        await initDesk(local, seedWidgets());
        touchAll();
        await LocalBackend.markStarted();
      }
    };
    // Leitor, ou e-mail ainda não confirmado: o servidor não aceita gravações.
    if (mode === 'local' || !user || !pb || !canStore()) return openLocal();

    const remote = new PocketBackend(pb, user.id);
    const s = new ServerSync(pb, user.id, remote, (online) => { if (online) toast('Conexão restabelecida. A mesa foi sincronizada.'); });
    const got = await s.open();
    if (!got) {
      await openLocal();
      toast('Sem conexão e sem cópia local da mesa da conta. Mostrando a deste dispositivo.');
      return;
    }
    sync = s;
    await setFileScope('server', user.id);
    await openDesks(pb, user.id);
    await openAccount(pb, user.id);
    if (!got.offline && !got.rows.length && !got.dirty.length) {
      // Conta nova: adota a mesa que já existe neste dispositivo, ou começa pelos exemplos.
      const mine = (await LocalBackend.isFirstRun()) ? [] : (await local.load()).map((w) => ({ ...w, id: uid() }));
      // As mesas vão junto, com as mesmas chaves (que só precisam ser únicas dentro da conta).
      if (mine.length) {
        const localDesks = (await (await localStore()).widgets('local#desks')) as unknown as DeskRec[];
        for (const d of localDesks) desks.put({ ...d, updatedAt: Date.now() });
        await adoptLocalAccount();
      }
      // As imagens vão antes dos widgets, para que já estejam no lugar quando eles abrirem.
      if (mine.length) await adoptLocalFiles();
      await initDesk(remote, mine.length ? mine : seedWidgets());
      touchAll();
      if (mine.length) toast('A mesa deste dispositivo foi levada para a sua conta.');
    } else {
      await initDesk(remote, got.rows);
      markDirty(got.dirty);
      if (got.offline) toast('Sem conexão: a mesa abriu da cópia local e será sincronizada quando a rede voltar.');
    }
    s.start(got.offline);
  }

  async function leaveShared() {
    const s = shared.open;
    if (!s) return;
    const r = await ask(`Sair da mesa “${s.deskName}”?`, `Ela deixa de aparecer para você. Para voltar, ${s.ownerName} precisa compartilhá-la de novo.`, [['y', 'Sair', 'danger'], ['', 'Cancelar']]);
    if (r !== 'y') return;
    closeShared();
    await dropShare(s.id).catch(() => {});
  }

  let verifyNote = $state('');
  async function resend() {
    verifyNote = (await resendVerification()) ? 'E-mail de confirmação reenviado.' : 'Não foi possível enviar agora. O servidor pode estar sem envio de e-mails configurado.';
  }
</script>

{#if session.mode === 'boot'}
  <div class="boot">Abrindo…</div>
{:else if session.mode === 'login'}
  <Login onserver={() => (dialog = 'server')} />
{:else}
  <TopBar {scroller} onbackup={() => (dialog = 'backup')} onusers={() => (dialog = 'users')} onserver={() => (dialog = 'server')} onexts={() => (extsOpen = true)} />
  {#if session.user && session.user.role !== 'reader' && !canStore()}
    <div class="notice" role="status">
      <span>Confirme seu e-mail ({session.user.email}) para guardar a mesa na conta. Até lá, ela fica só neste dispositivo.</span>
      <button class="btn" type="button" onclick={resend}>Reenviar e-mail</button>
      <button class="btn" type="button" onclick={refreshAccount}>Já confirmei</button>
      <span>{verifyNote}</span>
    </div>
  {/if}
  {#if shared.open}
    <div class="notice shared-bar" role="status">
      <span>Mesa <b>“{shared.open.deskName}”</b>, de {shared.open.ownerName} · somente leitura{shared.open.expires ? ` · até ${new Date(shared.open.expires.replace(' ', 'T')).toLocaleDateString('pt-BR')}` : ''}</span>
      <button class="btn" type="button" onclick={closeShared}>Voltar às minhas mesas</button>
      <button class="btn" type="button" onclick={leaveShared}>Sair do compartilhamento</button>
    </div>
    <SharedDesk />
    <StorageBar />
  {:else if desk.loaded && mapView.open}
    <GlobalMap />
    <StorageBar />
  {:else if desk.loaded}
    <Desk bind:scroller />
    <StorageBar />
  {:else}
    <div class="boot">Abrindo a mesa…</div>
  {/if}
{/if}
<Dialogs bind:which={dialog} />
<ExtManager bind:open={extsOpen} />
<AskHost />
<MentionPicker />
<SocialDialogs bind:which={socialUi.which} />
