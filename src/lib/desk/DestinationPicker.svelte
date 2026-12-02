<script lang="ts">
  import { destUi, pickDest } from './sendTo.svelte';
  import Icon from '../ui/Icon.svelte';
  import { getDef } from '../core/registry.svelte';

  /** Escolha do widget de destino (vários abertos): setas, Enter, Esc. */
  let box = $state<HTMLDivElement>();
  $effect(() => {
    if (destUi.open) queueMicrotask(() => box?.querySelector<HTMLElement>('button.on')?.focus());
  });
  function keys(e: KeyboardEvent) {
    const n = destUi.items.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      destUi.i = (destUi.i + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
      queueMicrotask(() => box?.querySelector<HTMLElement>('button.on')?.focus());
    } else if (e.key === 'Escape') {
      e.preventDefault();
      pickDest(null);
    }
  }
</script>

{#if destUi.open}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="dest-back" onclick={() => pickDest(null)}></div>
  <div class="dest" role="dialog" aria-modal="true" aria-label={destUi.title} bind:this={box} tabindex="-1" onkeydown={keys}>
    <div class="dest-h">{destUi.title}</div>
    <div role="listbox" aria-label="Destino">
      {#each destUi.items as it, i (it.id)}
        <button type="button" role="option" aria-selected={i === destUi.i} class:on={i === destUi.i} class:new={it.id === 'new'} onmouseenter={() => (destUi.i = i)} onclick={() => pickDest(it.id)}>
          <Icon name={it.id === 'new' ? 'dup' : (getDef(destUi.type)?.icon ?? 'plug')} />
          <span class="t">{it.title}</span>
          <span class="d">{it.sub}</span>
        </button>
      {/each}
    </div>
    <div class="dest-f"><button class="btn" type="button" onclick={() => pickDest(null)}>Cancelar</button></div>
  </div>
{/if}

<style>
  .dest-back { position: fixed; inset: 0; z-index: 99990; background: rgba(0, 0, 0, 0.15); }
  .dest { position: fixed; z-index: 99991; left: 50%; top: 22vh; transform: translateX(-50%); width: min(380px, calc(100vw - 24px)); background: var(--panel); border: 1px solid var(--line); border-radius: 12px; box-shadow: var(--shadow); padding: 8px; display: flex; flex-direction: column; gap: 6px; outline: none; }
  .dest-h { font-weight: 600; padding: 4px 6px; }
  .dest [role='listbox'] { display: flex; flex-direction: column; gap: 2px; max-height: 50vh; overflow: auto; }
  .dest button[role='option'] { display: grid; grid-template-columns: 18px 1fr; column-gap: 8px; align-items: center; text-align: left; border: 0; background: transparent; border-radius: 8px; padding: 6px 8px; cursor: pointer; color: var(--ink); font: inherit; }
  .dest button.on { background: var(--panel-2); outline: 2px solid color-mix(in srgb, var(--accent) 40%, transparent); }
  .dest button.new .t { color: var(--accent); }
  .t { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .d { grid-column: 2; font-size: 11.5px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .dest-f { display: flex; justify-content: flex-end; }
</style>
