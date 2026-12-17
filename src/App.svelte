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
  import WidgetSidebar from './lib/desk/WidgetSidebar.svelte';
  import ThemeManager from './lib/desk/ThemeManager.svelte';
  import { sideUi } from './lib/desk/sidebar.svelte';
  import AskHost from './lib/ui/AskHost.svelte';
  import LegalDialog from './lib/legal/LegalDialog.svelte';
  import TermsGate from './lib/legal/TermsGate.svelte';
  import AccountDialog from './lib/auth/AccountDialog.svelte';
  import { toast } from './lib/ui/dialogs.svelte';
  import { applyImport, localBackup, localSignature, planHasWork, planImport, type Plan } from './lib/core/importer';
  import ExtManager from './lib/ext/ExtManager.svelte';
  import { loadExts, recoverFromCrash } from './lib/ext/exts.svelte';
  import { Probe } from './lib/ext/sandbox';
  import { ask } from './lib/ui/dialogs.svelte';
  import { adoptAccountLook } from './lib/core/appearance.svelte';
  import { startThemes, themeCtx } from './lib/core/theme.svelte';
  import { adoptAccountKeys } from './lib/core/shortcuts.svelte';
  import { adoptLocalFiles, cleanupLocal, setFileScope } from './lib/core/files.svelte';
  import StorageBar from './lib/desk/StorageBar.svelte';
  import MentionPicker from './lib/desk/MentionPicker.svelte';
  import DestinationPicker from './lib/desk/DestinationPicker.svelte';
  import { desks, onDeskSwitch, openDesks } from './lib/core/desks.svelte';
  import { adoptLocalAccount, flushAccount, openAccount } from './lib/core/account.svelte';
  import { mapView } from './lib/desk/mapview.svelte';
  import GlobalMap from './lib/desk/GlobalMap.svelte';
  import SharedDesk from './lib/desk/SharedDesk.svelte';
  import SocialDialogs from './lib/desk/SocialDialogs.svelte';
  import GoogleDialog from './lib/desk/GoogleDialog.svelte';
  import Calculator, { calcUi } from './lib/calc/Calculator.svelte';
  import BibPanel from './lib/global/BibPanel.svelte';
  import { globalUi } from './lib/global/global.svelte';
  import { google, googleUi, initGoogle, resetGoogle } from './lib/core/google.svelte';
  import { closeShared, dropShare, shared, socialUi, startSocial, stopSocial } from './lib/core/social.svelte';
  import { localStore } from './lib/core/localstore';
  import type { DeskRec } from './lib/core/types';
  import FloatApp from './lib/float/FloatApp.svelte';
  import { floatKey, startFloat, startMain } from './lib/float/float.svelte';
  import { deskOf } from './lib/core/desk.svelte';

  let scroller = $state<HTMLElement>();

  // Tema (0.8.0, M4): o da mesa aberta; numa janela destacada, o da mesa do widget; no mapa
  // global e na mesa compartilhada (de outra pessoa), o da conta.
  $effect(() => {
    if (floatKey) {
      const w = desk.widgets[floatKey];
      themeCtx.desk = w ? deskOf(w) : null;
    } else themeCtx.desk = desk.loaded && !mapView.open && !shared.open ? desk.current : null;
  });
  let dialog = $state<'' | 'backup' | 'users' | 'server'>('');
  let extsOpen = $state(false);

  onMount(() => {
    startThemes();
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
        // Janela de um widget (0.7.0): só ele; a mesa aberta é a dele (o tempo real o acompanha).
        if (floatKey) {
          const w = desk.widgets[floatKey];
          if (w && !w.global && deskOf(w) !== desk.current) {
            desk.current = deskOf(w);
            void sync?.switchDesk(desk.current);
          }
          void startFloat();
          return;
        }
        void startMain();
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
    resetGoogle();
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
      // As chaves dos widgets ficam as mesmas (só precisam ser únicas dentro da conta): assim as
      // menções, os herdeiros e os itens do mapa global continuam apontando para eles.
      const mine = (await LocalBackend.isFirstRun()) ? [] : await local.load();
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
    if (!got.offline) void initGoogle();
    // Conta que já tinha mesa: o que foi feito sem conta neste dispositivo não sobe sozinho.
    if (!got.offline && (got.rows.length || got.dirty.length) && !floatKey) void offerLocalMerge(user.id);
  }

  /* ---- mesas feitas sem conta neste dispositivo → conta que já tinha mesa ---- */
  let incoming = $state<Plan | null>(null);
  let pendingSig: { key: string; sig: string } | null = null;

  /**
   * Oferece levar para a conta tudo o que está guardado sem conta neste dispositivo (todas as
   * mesas, não só a aberta), com o mesmo merge da importação de backup: entra o que falta, o
   * que já está igual é ignorado e os conflitos vão para a revisão. Pergunta uma vez por
   * conteúdo: se nada mudou sem conta desde a última resposta, não pergunta de novo.
   */
  async function offerLocalMerge(userId: string) {
    try {
      const b = await localBackup();
      if (!b) return;
      const store = await localStore();
      const key = `adopted:${userId}`;
      const sig = localSignature(b);
      if ((await store.get<string>(key)) === sig) return;
      const plan = planImport(b);
      if (!planHasWork(plan)) {
        await store.set(key, sig);
        return;
      }
      const n = (k: number, um: string, varios: string) => `${k} ${k === 1 ? um : varios}`;
      const parts = [
        plan.newDesks.length ? n(plan.newDesks.length, 'mesa', 'mesas') : '',
        plan.add.length ? n(plan.add.length, 'widget', 'widgets') : '',
        plan.conflicts.length ? n(plan.conflicts.length, 'widget diferente do que está na conta (você revisa um a um)', 'widgets diferentes dos que estão na conta (você revisa um a um)') : ''
      ].filter(Boolean);
      const r = await ask(
        'Levar a mesa deste dispositivo para a conta?',
        `Neste dispositivo há conteúdo feito sem conta que não está na sua conta: ${parts.join(', ')}. Levar não apaga nada do que já está na conta.`,
        [['y', 'Levar para a conta', 'pri'], ['later', 'Agora não'], ['no', 'Não levar']]
      );
      if (r === 'no') await store.set(key, sig);
      if (r !== 'y') return;
      await adoptLocalFiles();
      if (plan.conflicts.length) {
        pendingSig = { key, sig };
        incoming = plan;
        return;
      }
      const sum = await applyImport(plan);
      await store.set(key, sig);
      toast(`A mesa deste dispositivo foi levada para a conta: ${[sum.desks ? n(sum.desks, 'mesa nova', 'mesas novas') : '', n(sum.added, 'widget', 'widgets')].filter(Boolean).join(', ')}.`);
    } catch (e) {
      console.warn('não foi possível comparar a mesa deste dispositivo com a conta', e);
    }
  }

  async function localMergeDone() {
    if (!pendingSig) return;
    const { key, sig } = pendingSig;
    pendingSig = null;
    await (await localStore()).set(key, sig);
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

{#if floatKey && session.mode !== 'boot' && session.mode !== 'login'}
  <FloatApp />
{:else if session.mode === 'boot'}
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
  {#if google.status === 'expired'}
    <div class="notice" role="status">
      <span>A conexão com o Google venceu. Os PDFs do Drive não abrem até você conectar de novo.</span>
      <button class="btn" type="button" onclick={() => (googleUi.open = true)}>Conectar de novo</button>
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
    <div class="work">
      {#if sideUi.open}<WidgetSidebar {scroller} />{/if}
      <Desk bind:scroller />
    </div>
    <StorageBar />
  {:else}
    <div class="boot">Abrindo a mesa…</div>
  {/if}
{/if}
<AskHost />
<TermsGate />
<LegalDialog />
<MentionPicker />
<DestinationPicker />
{#if !floatKey}
  <Dialogs bind:which={dialog} bind:incoming onimported={localMergeDone} />
  <ExtManager bind:open={extsOpen} />
  <SocialDialogs bind:which={socialUi.which} />
  <GoogleDialog />
  <AccountDialog />
  <ThemeManager />
  {#if calcUi.open}<Calculator />{/if}
  {#if globalUi.bib}<BibPanel />{/if}
{/if}
