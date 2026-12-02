<script lang="ts">
  import { choose, pick } from '../core/mentions.svelte';
  import Icon from '../ui/Icon.svelte';

  /** Lista do @ (widgets) e do ref@ (referências): junto ao campo; setas, Enter ou Tab escolhem. */
  const left = $derived(Math.max(8, Math.min(pick.x, window.innerWidth - 340)));
  const top = $derived(pick.y + 260 > window.innerHeight ? Math.max(8, pick.y - 290) : pick.y);
  const refMode = $derived(pick.mode === 'r');
</script>

{#if pick.open}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div class="mention-pick" role="listbox" tabindex="-1" aria-label={refMode ? 'Citar uma referência' : 'Citar um widget'} style="left:{left}px;top:{top}px" onmousedown={(e) => e.preventDefault()}>
    {#each pick.items as it, i (it.id)}
      <button type="button" role="option" aria-selected={i === pick.i} class:on={i === pick.i} onmouseenter={() => (pick.i = i)} onclick={() => choose(i)}>
        <Icon name={it.icon} />
        <span class="mp-t">{it.title}</span>
        <span class="mp-d">{it.sub}</span>
      </button>
    {:else}
      <div class="mp-none">{refMode ? (pick.q ? `Nenhuma referência com “${pick.q}”.` : 'A Bibliografia está vazia.') : `Nenhum widget com “${pick.q}”.`}</div>
    {/each}
    <div class="mp-hint">
      {#if refMode}Autor, título, ano ou chave, sem espaço (ex.: ref@silva2021). Enter escolhe, Esc fecha.{:else}{pick.line ? `Aponta a linha ${pick.line}. ` : 'Acrescente :número para apontar uma linha. '}Enter escolhe, Esc fecha.{/if}
    </div>
  </div>
{/if}
