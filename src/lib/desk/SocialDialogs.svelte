<script lang="ts">
  import { deskName } from '../core/desks.svelte';
  import {
    acceptFriend, dropFriend, dropShare, requestFriend, shareDesk, shareHistory, social, type AuditRow, type Validity
  } from '../core/social.svelte';
  import { ask, toast } from '../ui/dialogs.svelte';

  /** Amigos (pedidos e amizades) e o compartilhamento de uma mesa. */
  let { which = $bindable('') }: { which: '' | 'friends' | `share:${string}` } = $props();

  let dlg: HTMLDialogElement;
  let email = $state('');
  let msg = $state('');
  let busy = $state(false);
  let friend = $state('');
  let validity = $state('7');
  let until = $state('');
  let history = $state<AuditRow[]>([]);

  const desk = $derived(which.startsWith('share:') ? which.slice(6) : '');
  const accepted = $derived(social.friends.filter((f) => f.status === 'accepted'));
  const incoming = $derived(social.friends.filter((f) => f.status === 'pending' && !f.outgoing));
  const outgoing = $derived(social.friends.filter((f) => f.status === 'pending' && f.outgoing));
  const deskShares = $derived(social.mine.filter((s) => s.desk === desk));

  $effect(() => {
    if (which && !dlg.open) {
      msg = '';
      email = '';
      friend = accepted[0]?.user ?? '';
      dlg.showModal();
      if (desk) void shareHistory(desk).then((h) => (history = h));
    } else if (!which && dlg.open) dlg.close();
  });

  const when = (s: string) => (s ? new Date(s.replace(' ', 'T')).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');
  const validLabel = (s: string) => (s ? `até ${when(s)}` : 'permanente');
  const EVENT: Record<string, string> = {
    created: 'compartilhou', extended: 'mudou a validade', revoked: 'revogou', left: 'o amigo saiu', unfriended: 'amizade desfeita', expired: 'venceu'
  };

  async function sendRequest(ev: SubmitEvent) {
    ev.preventDefault();
    busy = true;
    try {
      msg = (await requestFriend(email.trim())) || 'Pedido enviado. Ele aparece para a outra pessoa na tela de amigos.';
      email = '';
    } catch (e) {
      msg = e instanceof Error ? e.message : 'Não foi possível enviar o pedido.';
    }
    busy = false;
  }

  async function unfriend(id: string, name: string) {
    const r = await ask(`Desfazer a amizade com ${name}?`, 'As mesas compartilhadas entre vocês, nos dois sentidos, deixam de ser compartilhadas.', [['y', 'Desfazer', 'danger'], ['', 'Cancelar']]);
    if (r === 'y') await dropFriend(id);
  }

  async function share(ev: SubmitEvent) {
    ev.preventDefault();
    if (!friend) return;
    let v: Validity;
    if (validity === 'perm') v = { permanent: true };
    else if (validity === 'date') {
      if (!until) {
        msg = 'Escolha a data.';
        return;
      }
      v = { until: new Date(until + 'T23:59:59').toISOString() };
    } else v = { days: +validity };
    busy = true;
    try {
      await shareDesk(desk, friend, v);
      msg = '';
      toast(`Mesa “${deskName(desk)}” compartilhada.`);
      history = await shareHistory(desk);
    } catch (e) {
      msg = e instanceof Error ? e.message : 'Não foi possível compartilhar.';
    }
    busy = false;
  }

  async function revoke(id: string) {
    await dropShare(id);
    history = await shareHistory(desk);
  }
</script>

<dialog bind:this={dlg} class="social" onclose={() => (which = '')}>
  {#if which === 'friends'}
    <h2>Amigos</h2>
    <p>Com um amigo você compartilha mesas em somente leitura. O pedido vai pelo e-mail da conta da outra pessoa neste servidor.</p>
    <form class="row" onsubmit={sendRequest}>
      <input class="inp" type="email" required placeholder="e-mail da conta do amigo" aria-label="E-mail do amigo" bind:value={email} style="flex:1;min-width:0" />
      <button class="btn pri" type="submit" disabled={busy}>Pedir amizade</button>
    </form>
    {#if msg}<p class="err" role="status">{msg}</p>{/if}
    {#if incoming.length}
      <h3>Pedidos recebidos</h3>
      {#each incoming as f (f.id)}
        <div class="so-row"><span><b>{f.name}</b> <small>{f.email}</small></span>
          <button class="btn pri" type="button" onclick={() => acceptFriend(f.id)}>Aceitar</button>
          <button class="btn" type="button" onclick={() => dropFriend(f.id)}>Recusar</button></div>
      {/each}
    {/if}
    <h3>Amizades</h3>
    {#each accepted as f (f.id)}
      <div class="so-row"><span><b>{f.name}</b> <small>{f.email}</small></span>
        <button class="btn" type="button" onclick={() => unfriend(f.id, f.name)}>Desfazer</button></div>
    {:else}
      <p class="empty">Nenhuma amizade ainda.</p>
    {/each}
    {#if outgoing.length}
      <h3>Esperando resposta</h3>
      {#each outgoing as f (f.id)}
        <div class="so-row"><span><b>{f.name}</b> <small>{f.email}</small></span>
          <button class="btn" type="button" onclick={() => dropFriend(f.id)}>Cancelar pedido</button></div>
      {/each}
    {/if}
  {:else if desk}
    <h2>Compartilhar “{deskName(desk)}”</h2>
    <p>O amigo vê a mesa ao vivo, sem poder mover, editar, fechar ou exportar nada. Widgets permanentes de outras mesas e extensões em avaliação ficam de fora; menções a widgets de outras mesas aparecem como “não compartilhado”.</p>
    {#if accepted.length}
      <form class="so-share" onsubmit={share}>
        <label>Amigo
          <select class="btn" bind:value={friend}>{#each accepted as f (f.id)}<option value={f.user}>{f.name}</option>{/each}</select>
        </label>
        <label>Validade
          <select class="btn" bind:value={validity}>
            <option value="1">1 dia</option><option value="7">7 dias</option><option value="30">30 dias</option>
            <option value="date">Até uma data</option><option value="perm">Permanente</option>
          </select>
        </label>
        {#if validity === 'date'}<label>Data<input class="inp" type="date" bind:value={until} min={new Date().toISOString().slice(0, 10)} /></label>{/if}
        <button class="btn pri" type="submit" disabled={busy || !friend}>Compartilhar</button>
      </form>
    {:else}
      <p class="empty">Você ainda não tem amigos aceitos. Peça amizade em Conta → Amigos.</p>
    {/if}
    {#if msg}<p class="err" role="status">{msg}</p>{/if}
    <h3>Compartilhada com</h3>
    {#each deskShares as s (s.id)}
      <div class="so-row"><span><b>{s.friendName}</b> <small>{validLabel(s.expires)}</small></span>
        <button class="btn" type="button" onclick={() => revoke(s.id)}>Revogar</button></div>
    {:else}
      <p class="empty">Com ninguém.</p>
    {/each}
    {#if history.length}
      <h3>Histórico</h3>
      <ul class="so-hist">
        {#each history as h (h.id)}<li>{when(h.created)} · {h.friendName}: {EVENT[h.event] ?? h.event}</li>{/each}
      </ul>
    {/if}
  {/if}
  <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" type="button" onclick={() => (which = '')}>Fechar</button></div>
</dialog>
