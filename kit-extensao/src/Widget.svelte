<script>
  // ctx.data    dados salvos deste widget (objeto JSON)
  // ctx.save(d) grava d como o novo estado do widget
  // ctx.limited true enquanto a extensão está em avaliação (limites menores)
  let { ctx } = $props();

  let termos = $state(ctx.data.termos ?? []);
  let termo = $state('');
  let significado = $state('');
  let busca = $state('');

  let visiveis = $derived(
    termos.filter((x) => (x.t + ' ' + x.s).toLowerCase().includes(busca.toLowerCase()))
  );

  function salvar() {
    ctx.save({ termos: $state.snapshot(termos) });
  }
  function adicionar() {
    if (!termo.trim()) return;
    termos.push({ t: termo.trim(), s: significado.trim() });
    termo = '';
    significado = '';
    salvar();
  }
  function remover(item) {
    termos.splice(termos.indexOf(item), 1);
    salvar();
  }
</script>

<!-- Sem <form>: o envio de formulários é bloqueado no ambiente isolado. Use botões e teclas. -->
<div class="linha">
  <input bind:value={termo} placeholder="Termo" aria-label="Termo" />
  <input
    bind:value={significado}
    placeholder="Significado"
    aria-label="Significado"
    onkeydown={(e) => e.key === 'Enter' && adicionar()}
  />
  <button onclick={adicionar} aria-label="Adicionar termo">+</button>
</div>
<input class="busca" bind:value={busca} placeholder="Buscar…" aria-label="Buscar termo" />

{#if ctx.limited}
  <p class="aviso">Em avaliação: até 16 KB de dados neste widget.</p>
{/if}

<dl>
  {#each visiveis as item}
    <dt>{item.t} <button class="x" onclick={() => remover(item)} aria-label="Remover {item.t}">×</button></dt>
    <dd>{item.s}</dd>
  {:else}
    <dd class="vazio">Nenhum termo.</dd>
  {/each}
</dl>

<style>
  /* As cores vêm da mesa como variáveis CSS e acompanham o tema claro ou escuro. */
  .linha { display: flex; gap: 6px; }
  .linha input:first-child { flex: 1; min-width: 0; }
  .linha input:nth-child(2) { flex: 2; min-width: 0; }
  input, button {
    border: 1px solid var(--line); border-radius: 6px; padding: 5px 8px;
    background: var(--panel); color: var(--ink);
  }
  button { cursor: pointer; background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }
  .busca { width: 100%; box-sizing: border-box; margin-top: 6px; }
  .aviso { font-size: 12px; color: var(--warn); margin: 6px 0 0; }
  dl { margin: 10px 0 0; }
  dt { font-weight: 600; display: flex; justify-content: space-between; align-items: center; }
  dd { margin: 0 0 8px; color: var(--muted); }
  .x { background: transparent; color: var(--muted); border: 0; padding: 0 4px; }
  .vazio { font-style: italic; }
</style>
