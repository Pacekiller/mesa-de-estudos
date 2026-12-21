<script lang="ts">
  import { login, session, signup, useLocal } from '../core/session.svelte';
  import { legalUi } from '../legal/legal.svelte';
  import { isTauri } from '../core/util';

  let { onserver }: { onserver: () => void } = $props();
  let creating = $state(false);
  let name = $state('');
  let email = $state('');
  let password = $state('');
  let invite = $state('');
  let accepted = $state(false);
  const mode = $derived(session.config.signup);
  let error = $state('');
  let busy = $state(false);

  async function submit(ev: SubmitEvent) {
    ev.preventDefault();
    busy = true;
    error = creating ? await signup(name.trim(), email.trim(), password, invite.trim()) : await login(email.trim(), password);
    busy = false;
  }
</script>

<div class="login">
  <div class="login-card">
    <h1>Mesa de Estudos</h1>
    <p>{creating ? 'Crie sua conta para guardar a mesa no servidor.' : 'Entre para abrir a sua mesa em qualquer dispositivo.'}</p>
    {#if session.config.firstRun}
      <p class="sub" style="font-size:13px;color:var(--muted)">Este servidor ainda não tem Administrador. Quem opera o servidor cria o primeiro com o comando <code>pocketbase mesa-admin</code> (veja o README).</p>
    {/if}
    <form class="form" onsubmit={submit}>
      {#if creating && mode === 'invite'}
        <label for="lg-invite">Código de convite<input class="inp" id="lg-invite" type="text" autocomplete="off" bind:value={invite} required maxlength="40" /></label>
      {/if}
      {#if creating}
        <label for="lg-name">Nome<input class="inp" id="lg-name" type="text" autocomplete="name" bind:value={name} required maxlength="80" /></label>
      {/if}
      <label for="lg-email">E-mail<input class="inp" id="lg-email" type="email" autocomplete="email" bind:value={email} required /></label>
      <label for="lg-pass">Senha{creating ? ' (mínimo de 8 caracteres)' : ''}<input class="inp" id="lg-pass" type="password" autocomplete={creating ? 'new-password' : 'current-password'} bind:value={password} required minlength="8" /></label>
      {#if creating}
        <label class="lg-terms"><input type="checkbox" bind:checked={accepted} required /> <span>Declaro ter 18 anos ou mais, li e aceito a <button class="linkbtn" type="button" onclick={() => (legalUi.doc = 'privacidade')}>Política de Privacidade</button> e os <button class="linkbtn" type="button" onclick={() => (legalUi.doc = 'termos')}>Termos de Uso</button>.</span></label>
      {/if}
      <div class="err" role="alert">{error}</div>
      <button class="btn pri" type="submit" disabled={busy || (creating && !accepted)}>{busy ? 'Aguarde…' : creating ? 'Criar conta' : 'Entrar'}</button>
    </form>
    <div class="row" style="justify-content:space-between">
      {#if mode !== 'closed' || creating}
        <button class="linkbtn" type="button" onclick={() => { creating = !creating; error = ''; }}>{creating ? 'Já tenho conta' : mode === 'invite' ? 'Criar conta com convite' : 'Criar conta'}</button>
      {:else}
        <span class="sub" style="font-size:13px;color:var(--muted)">Cadastro fechado neste servidor</span>
      {/if}
      <button class="linkbtn" type="button" onclick={useLocal}>Usar sem conta, só neste dispositivo</button>
    </div>
    <p>Servidor: {session.serverUrl} · <button class="linkbtn" type="button" onclick={onserver}>trocar</button></p>
    <p class="sub" style="font-size:12px;color:var(--muted)"><button class="linkbtn" type="button" onclick={() => (legalUi.doc = 'privacidade')}>Política de Privacidade</button> · <button class="linkbtn" type="button" onclick={() => (legalUi.doc = 'termos')}>Termos de Uso</button>{#if !isTauri()} · <a href="/sobre/">Sobre a Mesa</a>{/if}</p>
  </div>
</div>

<style>
  .lg-terms { display: flex; gap: 8px; align-items: flex-start; font-size: 13px; }
  .lg-terms input { margin-top: 3px; }
</style>
