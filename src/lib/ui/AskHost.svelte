<script lang="ts">
  import { askState, answer, toastState, dismissToast } from './dialogs.svelte';

  let dlg: HTMLDialogElement;
  $effect(() => {
    if (askState.open && !dlg.open) dlg.showModal();
    if (!askState.open && dlg.open) dlg.close();
  });
</script>

<dialog bind:this={dlg} oncancel={(e) => { e.preventDefault(); answer(''); }}>
  <h2>{askState.title}</h2>
  <p>{askState.text}</p>
  <div class="row" style="justify-content:flex-end">
    {#each askState.buttons as [value, label, kind]}
      <button type="button" class="btn {kind ?? ''}" onclick={() => answer(value)}>{label}</button>
    {/each}
  </div>
</dialog>

{#if toastState.msg}
  <div class="toast" role="status">
    <span>{toastState.msg}</span>
    {#if toastState.undo}
      <button type="button" onclick={() => { const u = toastState.undo; dismissToast(); u?.(); }}>{toastState.label}</button>
    {/if}
  </div>
{/if}
