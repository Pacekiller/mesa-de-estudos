<script lang="ts">
  import { onMount } from 'svelte';
  import { LocalBackend, PocketBackend } from './lib/core/backend';
  import { desk, flushNow, initDesk, touchAll } from './lib/core/desk.svelte';
  import { seedWidgets } from './lib/core/seed';
  import { boot, client, session } from './lib/core/session.svelte';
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

  let scroller = $state<HTMLElement>();
  let dialog = $state<'' | 'backup' | 'users' | 'server'>('');
  let extsOpen = $state(false);

  onMount(() => {
    void boot();
    const leave = () => {
      Probe.live(false);
      flushNow();
    };
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  });

  // Abre a mesa certa sempre que a sessão muda (sem conta, conta comum, leitor).
  let opened = '';
  $effect(() => {
    const mode = session.mode;
    const user = session.user;
    const key = mode === 'server' && user ? `server:${user.id}:${user.role}` : mode;
    if (key === opened || (mode !== 'local' && mode !== 'server')) return;
    opened = key;
    void loadExts()
      .then(() => openDesk(mode, user))
      .then(() => {
        const note = recoverFromCrash();
        if (note) void ask('Widgets fechados por segurança', note, [['', 'Entendi', 'pri']]);
      });
  });

  async function openDesk(mode: 'local' | 'server', user: typeof session.user) {
    const local = new LocalBackend();
    const pb = client();
    // Leitor: o servidor não aceita gravações, então a mesa fica no dispositivo.
    if (mode === 'local' || !user || !pb || user.role === 'reader') {
      const first = LocalBackend.isFirstRun();
      await initDesk(local);
      if (first) { await initDesk(local, seedWidgets()); touchAll(); }
      return;
    }
    const remote = new PocketBackend(pb, user.id);
    try {
      const rows = await remote.load();
      if (rows.length) { await initDesk(remote, rows); return; }
      // Conta nova: adota a mesa que já existe neste dispositivo, ou começa pelos exemplos.
      const mine = LocalBackend.isFirstRun() ? [] : (await local.load()).map((w) => ({ ...w, id: uid() }));
      await initDesk(remote, mine.length ? mine : seedWidgets());
      touchAll();
      if (mine.length) toast('A mesa deste dispositivo foi levada para a sua conta.');
    } catch {
      await initDesk(local);
      toast('Não foi possível abrir a mesa da conta. Mostrando a deste dispositivo.');
    }
  }
</script>

{#if session.mode === 'boot'}
  <div class="boot">Abrindo…</div>
{:else if session.mode === 'login'}
  <Login onserver={() => (dialog = 'server')} />
{:else}
  <TopBar {scroller} onbackup={() => (dialog = 'backup')} onusers={() => (dialog = 'users')} onserver={() => (dialog = 'server')} onexts={() => (extsOpen = true)} />
  {#if desk.loaded}
    <Desk bind:scroller />
  {:else}
    <div class="boot">Abrindo a mesa…</div>
  {/if}
{/if}
<Dialogs bind:which={dialog} />
<ExtManager bind:open={extsOpen} />
<AskHost />
