<script lang="ts">
  import Icon from '../ui/Icon.svelte';
  import { openBib } from '../global/global.svelte';

  /**
   * Widget Bibliografia de antes da 0.7.0: a bibliografia virou um painel global da conta, e o
   * widget ficou como atalho para ele (as menções a ele continuam abrindo a bibliografia).
   */
  let { readonly = false }: { data: unknown; widget?: unknown; readonly?: boolean } = $props();
</script>

<div class="bib-sc">
  <Icon name="book" />
  {#if readonly}
    <p>A bibliografia é pessoal de quem compartilhou esta mesa.</p>
  {:else}
    <p>A Bibliografia agora é um painel único da conta, aberto em qualquer mesa pelo botão <b>Bibliografia</b> da barra superior.</p>
    <button class="btn pri" type="button" onclick={() => openBib()}>Abrir a Bibliografia</button>
  {/if}
</div>

<style>
  .bib-sc { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 16px; text-align: center; color: var(--muted); }
  .bib-sc p { margin: 0; max-width: 340px; font-size: 13px; }
  .bib-sc :global(svg) { width: 28px; height: 28px; }
</style>
