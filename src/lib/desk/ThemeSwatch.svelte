<script lang="ts">
  import type { Theme } from '../core/themes';

  /** Miniatura de um tema: fundo da mesa, um painel com texto e o destaque. */
  let { theme, size = 'm' }: { theme: Theme; size?: 's' | 'm' } = $props();
</script>

<span class="tsw {size}" style="--d:{theme.c.desk};--p:{theme.c.panel};--i:{theme.c.ink};--a:{theme.c.accent};--l:{theme.c.line}" aria-hidden="true">
  <span class="tsw-p"><i></i><i></i></span><span class="tsw-a"></span>
</span>

<style>
  .tsw { display: inline-block; position: relative; flex: none; width: 44px; height: 30px; border-radius: 6px; background: var(--d); border: 1px solid var(--l); overflow: hidden; }
  .tsw.s { width: 30px; height: 20px; border-radius: 4px; }
  .tsw-p { position: absolute; left: 5px; top: 5px; right: 12px; bottom: 5px; background: var(--p); border-radius: 3px; display: flex; flex-direction: column; justify-content: center; gap: 3px; padding: 0 4px; }
  .tsw.s .tsw-p { left: 3px; top: 3px; right: 8px; bottom: 3px; gap: 2px; padding: 0 2px; }
  .tsw-p i { display: block; height: 2px; background: var(--i); border-radius: 1px; opacity: .85; }
  .tsw-p i + i { width: 60%; }
  .tsw-a { position: absolute; right: 3px; top: 50%; width: 6px; height: 6px; margin-top: -3px; border-radius: 50%; background: var(--a); }
  .tsw.s .tsw-a { width: 4px; height: 4px; margin-top: -2px; right: 2px; }
</style>
