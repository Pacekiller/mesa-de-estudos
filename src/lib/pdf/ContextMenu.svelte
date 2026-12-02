<script lang="ts">
  import { tick } from 'svelte';

  /**
   * Menu de contexto do leitor de PDF (0.7.0, M3). Abre no botão direito, em Shift+F10 e na
   * tecla Menu; setas, Enter e Esc. Fica preso à janela.
   */
  export interface Item {
    label: string;
    run?: () => void;
    hint?: string;
    sep?: boolean;
    disabled?: boolean;
  }
  let { x, y, items, onclose }: { x: number; y: number; items: Item[]; onclose: () => void } = $props();

  let box = $state<HTMLDivElement>();
  let w = $state(240);
  let h = $state(200);
  const left = $derived(Math.max(4, Math.min(x, innerWidth - w - 4)));
  const top = $derived(Math.max(4, Math.min(y, innerHeight - h - 4)));
  const buttons = () => [...(box?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];

  $effect(() => {
    void tick().then(() => buttons()[0]?.focus());
    const off = (e: PointerEvent) => {
      if (!box?.contains(e.target as Node)) onclose();
    };
    const blur = () => onclose();
    document.addEventListener('pointerdown', off, true);
    window.addEventListener('blur', blur);
    window.addEventListener('resize', blur);
    return () => {
      document.removeEventListener('pointerdown', off, true);
      window.removeEventListener('blur', blur);
      window.removeEventListener('resize', blur);
    };
  });

  function keys(e: KeyboardEvent) {
    const list = buttons();
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      list[e.key === 'Home' ? 0 : list.length - 1]?.focus();
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      onclose();
    }
  }
</script>

<!-- svelte-ignore a11y_interactive_supports_focus -->
<div class="menu pdf-ctx" role="menu" aria-label="Ações do PDF" bind:this={box} bind:clientWidth={w} bind:clientHeight={h} style="left:{left}px;top:{top}px" onkeydown={keys} oncontextmenu={(e) => e.preventDefault()}>
  {#each items as it, i (i)}
    {#if it.sep}<div class="sep" role="separator"></div>{/if}
    <button type="button" role="menuitem" disabled={it.disabled} onclick={() => { onclose(); it.run?.(); }}>
      <span>{it.label}</span>{#if it.hint}<small>{it.hint}</small>{/if}
    </button>
  {/each}
</div>

<style>
  .pdf-ctx { min-width: 230px; }
  .pdf-ctx button { display: flex; justify-content: space-between; gap: 12px; }
  .pdf-ctx small { color: var(--muted); }
  .sep { height: 1px; background: var(--line); margin: 4px 2px; }
</style>
