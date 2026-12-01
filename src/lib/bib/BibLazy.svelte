<script lang="ts">
  /**
   * Carrega a bibliografia só quando um widget dela aparece na mesa: o código fica num pedaço
   * à parte e não pesa na abertura do app.
   */
  let props: { data: any; widget: any; readonly?: boolean } = $props();
  const mod = import('./Bibliography.svelte');
</script>

{#await mod}
  <p class="muted" style="padding:12px">Abrindo a bibliografia…</p>
{:then m}
  <m.default {...props} />
{:catch}
  <p style="padding:12px">Não foi possível carregar a bibliografia. Recarregue a página.</p>
{/await}
