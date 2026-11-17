<script lang="ts">
  import type { WidgetRec } from '../core/types';
  import { getDef } from '../core/registry.svelte';
  import { clone } from '../core/util';
  import Icon from '../ui/Icon.svelte';

  /**
   * Widget de uma mesa compartilhada comigo: sem mover, editar, fechar ou exportar. O componente
   * do tipo recebe uma cópia dos dados, que nunca é gravada; os controles ficam desativados.
   */
  let { widget }: { widget: WidgetRec } = $props();
  const def = $derived(getDef(widget.type));
  let data = $state<any>({});
  $effect(() => {
    data = clone($state.snapshot(widget.data));
  });
</script>

<section
  class="w w-{widget.type} ro"
  data-id={widget.id}
  style="left:{widget.x}px;top:{widget.y}px;width:{widget.w}px;height:{widget.h}px;z-index:{widget.z || 1};{def?.frameStyle?.(widget.data) ?? ''}"
  role="group"
  aria-label="{widget.title} (somente leitura)"
>
  <header class="w-head">
    <span class="w-ico"><Icon name={def?.icon ?? 'plug'} /></span>
    <span class="w-title">{widget.title}</span>
  </header>
  <fieldset class="w-body" disabled>
    {#if def}
      {#key widget.id}<def.component {data} {widget} />{/key}
    {:else}
      <p class="empty">{widget.type.startsWith('ext:') ? 'Widget de uma extensão que você não tem instalada.' : `Tipo de widget que este app não conhece: ${widget.type}.`}</p>
    {/if}
  </fieldset>
</section>
