<script lang="ts">
  import { ACTIONS, FIXED, comboFor, comboOf, keys, keysUi, problems, resetCombo, setCombo, type Action } from '../core/shortcuts.svelte';

  let dlg: HTMLDialogElement;
  /** Ação cujo atalho está sendo gravado. */
  let capturing = $state<string | null>(null);
  /** Combinação pressionada que precisa de confirmação (conflito ou atalho do sistema). */
  let proposal = $state<{ id: string; combo: string; taken?: Action; system?: string } | null>(null);
  let error = $state('');

  $effect(() => {
    if (keysUi.open && !dlg.open) dlg.showModal();
    if (!keysUi.open && dlg.open) dlg.close();
  });

  const groups = [
    { title: 'Edição de texto (Caderno, notas e cards)', list: ACTIONS.filter((a) => a.scope === 'editor') },
    { title: 'Mesa', list: ACTIONS.filter((a) => a.scope === 'mesa') },
    { title: 'Leitor de PDF', list: ACTIONS.filter((a) => a.scope === 'leitor') }
  ];
  const custom = $derived(Object.keys(keys.custom).length);

  function start(id: string) {
    capturing = id;
    proposal = null;
    error = '';
  }

  function onkey(ev: KeyboardEvent) {
    if (!capturing) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (ev.key === 'Escape') {
      capturing = null;
      error = '';
      return;
    }
    if ((ev.key === 'Backspace' || ev.key === 'Delete') && !ev.ctrlKey && !ev.altKey && !ev.shiftKey) {
      setCombo(capturing, '');
      capturing = null;
      error = '';
      return;
    }
    const combo = comboOf(ev);
    if (!combo) return;
    const p = problems(capturing, combo);
    if (p.bad) {
      error = p.bad;
      return;
    }
    if (comboFor(capturing) === combo) {
      capturing = null;
      return;
    }
    if (p.taken || p.system) {
      proposal = { id: capturing, combo, ...p };
      capturing = null;
      error = '';
      return;
    }
    setCombo(capturing, combo);
    capturing = null;
    error = '';
  }

  function confirm() {
    if (!proposal) return;
    setCombo(proposal.id, proposal.combo, proposal.taken?.id);
    proposal = null;
  }

  function close() {
    capturing = null;
    proposal = null;
    keysUi.open = false;
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<dialog class="wide keys" bind:this={dlg} aria-labelledby="keys-h" onkeydowncapture={onkey} oncancel={(e) => { e.preventDefault(); if (!capturing) close(); }}>
  <h2 id="keys-h">Atalhos de teclado</h2>
  <p>Para trocar um atalho, clique em “Alterar” e pressione a nova combinação. Backspace deixa a ação sem atalho; Esc cancela. Os atalhos ficam neste dispositivo e, com conta, valem em todos.</p>

  {#each groups as g (g.title)}
    <h3>{g.title}</h3>
    <table class="keys-t">
      <tbody>
        {#each g.list as a (a.id)}
          {@const k = comboFor(a.id)}
          <tr data-id={a.id} class:on={capturing === a.id}>
            <th scope="row">{a.label}</th>
            <td>
              {#if capturing === a.id}
                <span class="kbd wait" role="status">Pressione o atalho…</span>
              {:else if k}
                <kbd>{k}</kbd>
              {:else}
                <span class="muted">sem atalho</span>
              {/if}
              {#if keys.custom[a.id] !== undefined}<span class="chip" title="Padrão: {a.def}">alterado</span>{/if}
            </td>
            <td class="act">
              <button class="btn" type="button" onclick={() => start(a.id)}>{capturing === a.id ? 'Aguardando…' : 'Alterar'}</button>
              <button class="btn" type="button" disabled={keys.custom[a.id] === undefined} title="Voltar para {a.def}" onclick={() => resetCombo(a.id)}>Padrão</button>
            </td>
          </tr>
          {#if capturing === a.id && error}
            <tr><td colspan="3" class="err"><span role="alert">{error}</span></td></tr>
          {/if}
          {#if proposal?.id === a.id}
            <tr class="keys-warn">
              <td colspan="3">
                <span role="alert"><b>{proposal.combo}</b>
                {#if proposal.taken}já é o atalho de “{proposal.taken.label}”. Trocando, “{proposal.taken.label}” fica com {comboFor(a.id) || 'nenhum atalho'}.{/if}
                {#if proposal.system}{proposal.taken ? ' Além disso, costuma' : 'costuma'} ser usado pelo sistema ou pelo navegador ({proposal.system}) e pode não chegar à mesa.{/if}</span>
                <span class="row" style="margin-top:6px">
                  <button class="btn pri" type="button" onclick={confirm}>{proposal.taken ? 'Trocar' : 'Usar mesmo assim'}</button>
                  <button class="btn" type="button" onclick={() => (proposal = null)}>Cancelar</button>
                </span>
              </td>
            </tr>
          {/if}
        {/each}
      </tbody>
    </table>
  {/each}

  <h3>Fixos</h3>
  <table class="keys-t">
    <tbody>
      {#each FIXED as [k, what] (k)}
        <tr><th scope="row"><kbd>{k}</kbd></th><td colspan="2">{what}</td></tr>
      {/each}
    </tbody>
  </table>

  <div class="row" style="justify-content:flex-end;margin-top:12px">
    <button class="btn" type="button" disabled={!custom} onclick={() => resetCombo()}>Restaurar todos</button>
    <button class="btn pri" type="button" onclick={close}>Fechar</button>
  </div>
</dialog>
