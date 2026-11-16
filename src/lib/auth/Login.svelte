<script lang="ts">
  import { login, session, signup, useLocal } from '../core/session.svelte';

  let { onserver }: { onserver: () => void } = $props();
  let creating = $state(false);
  let name = $state('');
  let email = $state('');
  let password = $state('');
  let error = $state('');
  let busy = $state(false);

  async function submit(ev: SubmitEvent) {
    ev.preventDefault();
    busy = true;
    error = creating ? await signup(name.trim(), email.trim(), password) : await login(email.trim(), password);
    busy = false;
  }
</script>

<div class="login">
  <div class="login-card">
    <h1>Mesa de Estudos</h1>
    <p>{creating ? 'Crie sua conta para guardar a mesa no servidor.' : 'Entre para abrir a sua mesa em qualquer dispositivo.'}</p>
    <form class="form" onsubmit={submit}>
      {#if creating}
        <label for="lg-name">Nome<input class="inp" id="lg-name" type="text" autocomplete="name" bind:value={name} required maxlength="80" /></label>
      {/if}
      <label for="lg-email">E-mail<input class="inp" id="lg-email" type="email" autocomplete="email" bind:value={email} required /></label>
      <label for="lg-pass">Senha{creating ? ' (mínimo de 8 caracteres)' : ''}<input class="inp" id="lg-pass" type="password" autocomplete={creating ? 'new-password' : 'current-password'} bind:value={password} required minlength="8" /></label>
      <div class="err" role="alert">{error}</div>
      <button class="btn pri" type="submit" disabled={busy}>{busy ? 'Aguarde…' : creating ? 'Criar conta' : 'Entrar'}</button>
    </form>
    <div class="row" style="justify-content:space-between">
      <button class="linkbtn" type="button" onclick={() => { creating = !creating; error = ''; }}>{creating ? 'Já tenho conta' : 'Criar conta'}</button>
      <button class="linkbtn" type="button" onclick={useLocal}>Usar sem conta, só neste dispositivo</button>
    </div>
    <p>Servidor: {session.serverUrl} · <button class="linkbtn" type="button" onclick={onserver}>trocar</button></p>
  </div>
</div>
