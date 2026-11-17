<script lang="ts">
  import { choose, pick } from '../core/mentions.svelte';
  import { deskOf } from '../core/desk.svelte';
  import { deskName } from '../core/desks.svelte';
  import { getDef } from '../core/registry.svelte';
  import Icon from '../ui/Icon.svelte';

  /** Lista do @: aparece junto ao campo onde se digita; setas, Enter ou Tab escolhem. */
  const left = $derived(Math.max(8, Math.min(pick.x, window.innerWidth - 340)));
  const top = $derived(pick.y + 260 > window.innerHeight ? Math.max(8, pick.y - 290) : pick.y);
</script>

{#if pick.open}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div class="mention-pick" role="listbox" tabindex="-1" aria-label="Citar um widget" style="left:{left}px;top:{top}px" onmousedown={(e) => e.preventDefault()}>
    {#each pick.items as w, i (w.id)}
      {@const def = getDef(w.type)}
      <button type="button" role="option" aria-selected={i === pick.i} class:on={i === pick.i} onmouseenter={() => (pick.i = i)} onclick={() => choose(i)}>
        <Icon name={def?.icon ?? 'plug'} />
        <span class="mp-t">{w.title}</span>
        <span class="mp-d">{deskName(deskOf(w))} · {def?.name ?? 'Extensão'}</span>
      </button>
    {:else}
      <div class="mp-none">Nenhum widget com “{pick.q}”.</div>
    {/each}
    <div class="mp-hint">{pick.line ? `Aponta a linha ${pick.line}. ` : 'Acrescente :número para apontar uma linha. '}Enter escolhe, Esc fecha.</div>
  </div>
{/if}
