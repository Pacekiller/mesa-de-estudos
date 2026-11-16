<script lang="ts">
  let { colors, value, onpick }: { colors: string[]; value: string; onpick: (c: string) => void } = $props();
</script>

{#each colors as c, i}
  <button
    type="button"
    class="sw"
    class:on={c === value}
    style="background:{c === 'ink' ? 'var(--ink)' : c}"
    aria-label="Cor {i + 1}"
    aria-pressed={c === value}
    onclick={() => onpick(c)}
  ></button>
{/each}
